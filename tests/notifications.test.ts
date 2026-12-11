import assert from 'node:assert/strict';
import { after, beforeEach, test } from 'node:test';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import type SMTPConnection from 'nodemailer/lib/smtp-connection/index.js';
import { handler } from '../server/http.ts';
import { notificationProvider, type EmailNotice } from '../server/notifications.ts';
import { renderNotification, type NotificationJob } from '../server/notification-templates.ts';
import { processNotifications } from '../server/notification-worker.ts';
import { smtpProvider } from '../server/notification-smtp.ts';
import { supabase } from '../server/providers.ts';
import { testDatabase, testEnv } from './fixture.ts';

const fixture = await testDatabase();
const { db, tokens, transport } = fixture;
const store = supabase({ ...testEnv, SEPTA_CV_BUCKET: 'septa-cv-quarantine' }, transport);
const secret = 'synthetic-fingerprint-key';
const routes = {
  SEPTA_CONTACT_RECIPIENT: 'contact@septa-fixture.dev',
  SEPTA_SERVICE_RECIPIENT: 'services@septa-fixture.dev',
  SEPTA_RECRUITMENT_RECIPIENT: 'careers@septa-fixture.dev'
};
const development = { ...routes, SEPTA_EMAIL_PROVIDER: 'development', NODE_ENV: 'test', VERCEL_ENV: 'preview' };
const resend = { ...routes, SEPTA_EMAIL_PROVIDER: 'resend', SEPTA_EMAIL_DELIVERY_APPROVED: 'true',
  RESEND_API_KEY: 're_fixture_only', SEPTA_NOTIFICATION_FROM: 'sender@septa-fixture.dev' };
const emailjs = { ...resend, SEPTA_EMAIL_PROVIDER: 'emailjs', EMAILJS_SERVICE_ID: 'service_fixture',
  EMAILJS_TEMPLATE_ID: 'template_fixture', EMAILJS_PUBLIC_KEY: 'fixture-public', EMAILJS_PRIVATE_KEY: 'fixture-private' };

beforeEach(async () => {
  await db.exec('truncate public.notification_outbox, public.notification_provider_pacing, public.contact_enquiries, public.idempotency_keys, public.rate_limit_buckets, public.challenge_redemptions');
});
after(() => db.close());

async function submit() {
  const token = randomUUID();
  tokens.set(token, 'contact');
  const response = await handler('contact', testEnv, transport)(new Request('http://localhost/api/v1/contact', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'Idempotency-Key': randomUUID() },
    body: JSON.stringify({ name: '<img src=x>', email: 'visitor@example.invalid', service: 'AI product development',
      message: 'One & two\n<script>alert(1)</script>', consent: true, turnstileToken: token })
  }));
  assert.equal(response.status, 201);
  const { data } = await response.json();
  assert.equal(data.status, 'received');
  return data.reference as string;
}

async function state() {
  const result = await db.query<{ id: string; status: string; attempts: number; failure_code: string; available_at: Date }>(
    "select id,status,attempts,failure_code,available_at from public.notification_outbox where event_type like '%.received'");
  assert.equal(result.rows.length, 1);
  return result.rows[0];
}

const due = () => db.exec("update public.notification_outbox set available_at=now()");
const claim = (provider: string) => store.rpc<NotificationJob | null>('septa_notification_claim', {
  p_provider: provider, p_ack: false
});
const deletion = (reference: string) => store.rpc<boolean>('septa_delete_submission', {
  p_workflow: 'contact', p_reference: reference
});

test('disabled and invalid configuration preserve pending events and never invoke a provider', async () => {
  await submit();
  const noNetwork = async () => { assert.fail('Unexpected provider call'); };
  assert.equal((await processNotifications(store, {}, secret, { transport: noNetwork })).provider, 'disabled');
  await assert.rejects(processNotifications(store, { ...resend, RESEND_API_KEY: undefined }, secret), /RESEND_API_KEY/);
  assert.throws(() => notificationProvider({ ...development, NODE_ENV: 'production' }), /unavailable in production/);
  assert.throws(() => notificationProvider({ ...resend, RESEND_API_KEY: 're_test_fixture', NODE_ENV: 'production' }), /RESEND_API_KEY/);
  assert.throws(() => notificationProvider({ ...resend, SEPTA_CONTACT_RECIPIENT: 'ok@septa-fixture.dev\r\nBcc: x@y.io' }), /SEPTA_CONTACT_RECIPIENT/);
  assert.throws(() => notificationProvider({ ...resend, SEPTA_EMAIL_DELIVERY_APPROVED: 'false' }), /APPROVED/);
  assert.equal((await state()).attempts, 0);
});

test('development adapter processes the real outbox with competing workers and escaped templates', async () => {
  const reference = await submit();
  const captured: EmailNotice[] = [];
  const summaries = await Promise.all(Array.from({ length: 4 }, () =>
    processNotifications(store, development, secret, { captured })));
  assert.equal(summaries.reduce((sum, entry) => sum + entry.accepted, 0), 1);
  assert.equal(captured.length, 1);
  assert.equal(captured[0].to, routes.SEPTA_CONTACT_RECIPIENT);
  assert.match(captured[0].subject, new RegExp(reference));
  assert.match(captured[0].html, /&lt;script&gt;.*&lt;\/script&gt;/);
  assert.doesNotMatch(captured[0].html, /<img|<script/);
  assert.equal((await state()).status, 'accepted');
  assert.equal((await db.query('select * from public.notification_outbox')).rows.length, 1);
});

test('optional acknowledgements have distinct events and delete with the submission', async () => {
  const reference = await submit();
  const captured: EmailNotice[] = [];
  await processNotifications(store, { ...development, SEPTA_EMAIL_ACKNOWLEDGEMENTS_APPROVED: 'true' }, secret, { captured });
  assert.equal(captured.length, 2);
  assert.notEqual(captured[0].eventId, captured[1].eventId);
  assert.equal(captured[1].to, 'visitor@example.invalid');
  assert.doesNotMatch(captured[1].text, /One & two|<img/);
  assert.equal(await deletion(reference), true);
  assert.equal((await db.query('select * from public.notification_outbox')).rows.length, 0);
});

test('service and recruitment templates route separately and only indicate CV presence', () => {
  const job = { id: randomUUID(), attempts: 1, claim_token: randomUUID(), acceptance_uncertain: false,
    event_type: 'service-requests.received', reference: 'SEP-REQ-' + 'A'.repeat(24),
    details: { name: 'Example Person', budget: 'Example budget', timeline: 'Example timeline', problem: 'Example project' } };
  const recipients = { contact: routes.SEPTA_CONTACT_RECIPIENT, 'service-requests': routes.SEPTA_SERVICE_RECIPIENT,
    'careers/applications': routes.SEPTA_RECRUITMENT_RECIPIENT };
  const service = renderNotification(job, recipients)!;
  assert.equal(service.to, routes.SEPTA_SERVICE_RECIPIENT);
  assert.match(service.text, /Budget: Example budget/);
  const career = renderNotification({ ...job, event_type: 'careers/applications.received',
    reference: 'SEP-APP-' + 'A'.repeat(24), details: { name: 'Candidate', role: 'Engineer', cv: true, note: 'Private' } }, recipients)!;
  assert.equal(career.to, routes.SEPTA_RECRUITMENT_RECIPIENT);
  assert.match(career.text, /CV attached: Yes/);
  assert.doesNotMatch(career.text, /Private|https:/);
});

test('Resend honours Retry-After, caps attempts, and preserves the exact idempotency key', async () => {
  await submit();
  const keys = new Set<string>();
  const transport: typeof fetch = async (_, init) => {
    keys.add(new Headers(init?.headers).get('Idempotency-Key')!);
    return Response.json({}, { status: 429, headers: { 'Retry-After': '150' } });
  };
  const start = Date.now();
  for (let index = 0; index < 5; index++) {
    await processNotifications(store, resend, secret, { transport, jitter: () => 0 });
    const row = await state();
    assert.equal(row.attempts, index + 1);
    assert.equal(row.status, index === 4 ? 'failed' : 'retry_scheduled');
    if (index === 0) assert.ok(row.available_at.getTime() >= start + 149000);
    await due();
  }
  assert.equal(keys.size, 1);
  assert.equal((await state()).failure_code, 'retry_exhausted');
});

test('permanent provider errors leave the saved submission and allow restricted requeue', async () => {
  const reference = await submit();
  await processNotifications(store, resend, secret, { transport: async () =>
    Response.json({ name: 'invalid_api_key', message: 'Synthetic private error details' }, { status: 401 }) });
  const row = await state();
  assert.equal(row.status, 'failed');
  assert.equal(row.failure_code, 'credentials');
  assert.equal((await db.query<{ reference: string }>('select reference from public.contact_enquiries')).rows[0].reference, reference);
  const inspect = await store.rpc('septa_notification_inspect', {});
  assert.doesNotMatch(JSON.stringify(inspect), /private error|visitor@|<img/);
  assert.equal(await store.rpc('septa_notification_manage', { p_id: row.id, p_action: 'requeue' }), true);
  assert.equal((await state()).attempts, 0);
  assert.equal(await store.rpc('septa_notification_manage', { p_id: row.id, p_action: 'cancel' }), true);
  assert.equal((await state()).status, 'cancelled');
});

test('abandoned unsent claims are recovered and stale claim tokens cannot complete or delete in flight', async () => {
  const reference = await submit();
  const job = (await claim('development'))!;
  assert.equal(await claim('development'), null);
  assert.equal(await deletion(reference), false);
  await db.exec("update public.notification_outbox set lease_until=now()-interval '1 second'");
  const resumed = (await claim('development'))!;
  assert.equal(resumed.id, job.id);
  assert.notEqual(resumed.claim_token, job.claim_token);
  assert.equal(await store.rpc('septa_notification_finish', { p_id: job.id, p_claim: job.claim_token,
    p_status: 'accepted', p_code: null, p_delay: 0, p_message_id: null, p_uncertain: false, p_ack: false }), false);
});

test('a crash after the durable send marker holds an EmailJS event for manual reconciliation', async () => {
  await submit();
  const job = (await claim('emailjs'))!;
  assert.equal(await store.rpc('septa_notification_start', { p_id: job.id, p_claim: job.claim_token, p_fingerprint: 'fixture' }), 'started');
  await db.exec("update public.notification_outbox set lease_until=now()-interval '1 second'");
  assert.equal(await claim('emailjs'), null);
  assert.equal((await state()).failure_code, 'ambiguous_acceptance');
  assert.equal(await store.rpc('septa_notification_manage', { p_id: job.id, p_action: 'requeue' }), false);
});

test('ambiguous Resend response can recover using the same request, but provider or content changes cannot send', async () => {
  await submit();
  let notice: RequestInit | undefined;
  await processNotifications(store, resend, secret, { transport: async (_, init) => {
    notice = init;
    throw new TypeError('Synthetic disconnect');
  } });
  await due();
  assert.equal(await claim('emailjs'), null);
  await processNotifications(store, resend, secret, { transport: async (_, init) => {
    assert.equal(init?.body, notice?.body);
    assert.deepEqual(init?.headers, notice?.headers);
    return Response.json({ id: 'fixture-provider-id' });
  } });
  assert.equal((await state()).status, 'accepted');
  assert.equal((await db.query<{ provider_message_id: string }>('select provider_message_id from public.notification_outbox')).rows[0].provider_message_id, 'fixture-provider-id');

  await db.exec('truncate public.notification_outbox');
  await submit();
  await processNotifications(store, resend, secret, { transport: async () => { throw new TypeError('Synthetic disconnect'); } });
  await due();
  let calls = 0;
  await processNotifications(store, { ...resend, SEPTA_CONTACT_RECIPIENT: 'new@septa-fixture.dev' }, secret,
    { transport: async () => { calls++; return Response.json({ id: 'unexpected' }); } });
  assert.equal(calls, 0);
  assert.equal((await state()).failure_code, 'ambiguous_acceptance');
});

test('EmailJS mapping uses an authorised private key and holds ambiguous send failures', async () => {
  await submit();
  let calls = 0;
  await processNotifications(store, emailjs, secret, { transport: async (url, init) => {
    calls++;
    assert.equal(String(url), 'https://api.emailjs.com/api/v1.0/email/send');
    const payload = JSON.parse(String(init?.body));
    assert.equal(payload.accessToken, 'fixture-private');
    assert.equal(payload.template_params.to_email, routes.SEPTA_CONTACT_RECIPIENT);
    assert.match(payload.template_params.message_html, /&lt;script&gt;/);
    return new Response(null, { status: 503 });
  } });
  assert.equal(calls, 1);
  assert.equal((await state()).failure_code, 'ambiguous_acceptance');
});

test('competing EmailJS invocations respect database pacing without consuming the deferred attempt', async () => {
  await submit();
  await submit();
  let calls = 0;
  const send: typeof fetch = async () => { calls++; return new Response('OK'); };
  await Promise.all([
    processNotifications(store, emailjs, secret, { transport: send }),
    processNotifications(store, emailjs, secret, { transport: send })
  ]);
  assert.equal(calls, 1);
  const queued = await db.query<{ attempts: number }>("select attempts from public.notification_outbox where status='retry_scheduled'");
  assert.equal(queued.rows[0].attempts, 0);
});

test('an ambiguous Resend event outside its idempotency window is held without contacting the provider', async () => {
  await submit();
  await processNotifications(store, resend, secret, { transport: async () => { throw new TypeError('Synthetic disconnect'); } });
  await due();
  await db.exec("update public.notification_outbox set first_send_at=now()-interval '24 hours'");
  let calls = 0;
  await processNotifications(store, resend, secret, { transport: async () => { calls++; return new Response(null); } });
  assert.equal(calls, 0);
  assert.equal((await state()).failure_code, 'ambiguous_acceptance');
});

test('SMTP composes multipart mail over required TLS and distinguishes rejection from an uncertain disconnect', async () => {
  const notice = { eventId: randomUUID(), to: 'contact@septa-fixture.dev', subject: 'Received', text: 'Plain text',
    html: '<p>HTML</p>' };
  for (const outcome of ['accept', 'throttle', 'reject', 'disconnect']) {
    const adapter = smtpProvider({ host: 'smtp.example.invalid', port: 587, user: 'fixture', password: 'fixture' },
      { from: 'sender@septa-fixture.dev' }, options => {
        assert.equal(options.requireTLS, true);
        assert.equal(options.secure, false);
        const connection = Object.assign(new EventEmitter(), {
          connect(done: (error?: Error) => void) { done(); },
          login(_auth: unknown, done: (error?: Error) => void) { done(); },
          send(_envelope: unknown, message: Buffer, done: (error: Error | null, info?: object) => void) {
            assert.match(message.toString(), /multipart\/alternative/);
            assert.match(message.toString(), /Plain text/);
            if (outcome === 'accept') return done(null, { accepted: [notice.to] });
            if (outcome === 'throttle') return done(Object.assign(new Error(), { responseCode: 451, response: 'sending quota' }));
            if (outcome === 'reject') return done(Object.assign(new Error(), { responseCode: 550, command: 'RCPT TO' }));
            done(Object.assign(new Error(), { code: 'ECONNRESET' }));
          },
          close() {}
        });
        return connection as unknown as SMTPConnection;
      });
    const result = await adapter.send(notice);
    if (outcome === 'accept') assert.ok('accepted' in result && result.messageId?.includes(notice.eventId));
    else if (outcome === 'throttle') assert.deepEqual(result, { code: 'rate_limit', retry: true, retryAfter: 3600 });
    else if (outcome === 'reject') assert.deepEqual(result, { code: 'recipient', retry: false });
    else assert.deepEqual(result, { code: 'ambiguous_acceptance', retry: false, uncertain: true });
  }
});

test('anonymous and authenticated DB roles cannot claim, inspect, or read the queue', async () => {
  for (const role of ['anon', 'authenticated']) {
    await db.exec('set role ' + role);
    try {
      for (const command of ["select public.septa_notification_claim('development',false)",
        'select public.septa_notification_inspect()', 'select * from public.notification_outbox'])
        await assert.rejects(db.query(command), /permission denied/);
    } finally {
      await db.exec('reset role');
    }
  }
});

test('trusted CLI declines development against a remote database before opening a connection', () => {
  const result = spawnSync(process.execPath, ['server/notification-cli.ts', 'run'], { encoding: 'utf8',
    env: { ...development, SUPABASE_URL: 'https://database.invalid', SUPABASE_SERVER_KEY: 'fixture' } });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /loopback database/);
});
