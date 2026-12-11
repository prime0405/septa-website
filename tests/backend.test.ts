import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { handler } from '../server/http.ts';
import { configuration } from '../server/config.ts';
import { submissionSchemas } from '../server/schemas.ts';
import { digest, parseGrant, reference, signGrant, validDocument } from '../server/security.ts';
import { localEmailProvider, type EmailNotice } from '../server/notifications.ts';
import { testDatabase, testEnv } from './fixture.ts';

const { db, transport, objects, tokens } = await testDatabase();
after(() => db.close());
const request = (route: Parameters<typeof handler>[0], body?: object | string, options: {
  key?: string; token?: string; mime?: string; env?: typeof testEnv & Record<string,string>; extra?: Record<string,string>
} = {}) => handler(route, options.env ?? testEnv, transport)(new Request('http://127.0.0.1:19359/api/v1/' + route, {
  method: body === undefined ? 'GET' : 'POST',
  headers: { 'Idempotency-Key': options.key ?? randomUUID(), 'Content-Type': options.mime || 'application/json',
    ...(options.token ? { 'X-Upload-Authorization': options.token } : {}), ...options.extra },
  body: body === undefined || typeof body === 'string' ? body : JSON.stringify(body)
}));
const contact = { name: ' Test Person ', email: 'synthetic@EXAMPLE.COM', service: 'AI product development', message: 'Test enquiry', consent: true, turnstileToken: 'contact-one' };
const career = { name: 'Applicant Example', email: 'test@example.com', role: 'Sales Manager', note: 'Synthetic note', consent: true };
const submission = { fullName: 'Example Person', email: 'test@example.com', service: 'Traditional Product Development', problem: 'Need a test', description: 'Synthetic project', consent: true };
const count = async (table: string) => (await db.query<{ n:number }>('select count(*)::int as n from public.' + table)).rows[0].n;

test('schema normalizes contact and rejects invalid consent and message length', () => {
  const parsed = submissionSchemas.contact.parse(contact);
  assert.equal(parsed.email, 'synthetic@example.com');
  assert.equal(parsed.name, 'Test Person');
  for (const patch of [{ consent: false }, { message: 'x'.repeat(4001) }, { service: 'Unsupported' }])
    assert.equal(submissionSchemas.contact.safeParse({ ...contact, ...patch }).success, false);
});

test('validates conditional details, enum values, career URLs and optional CV', () => {
  assert(submissionSchemas['service-requests'].safeParse({ ...submission, turnstileToken: 'one' }).success);
  assert(!submissionSchemas['service-requests'].safeParse({ ...submission, service: 'Other', turnstileToken: 'one' }).success);
  assert(!submissionSchemas['service-requests'].safeParse({ ...submission, budget: 'Invented', turnstileToken: 'one' }).success);
  assert(submissionSchemas['careers/applications'].safeParse({ ...career, turnstileToken: 'one' }).success);
  assert(!submissionSchemas['careers/applications'].safeParse({ ...career, portfolio: 'javascript:alert(1)', turnstileToken: 'one' }).success);
});

test('references are opaque and upload grants enforce expiry, owner, and signature', () => {
  const values = new Set(Array.from({ length: 1000 }, () => reference('contact')));
  assert.equal(values.size, 1000);
  assert.match([...values][0], /^SEP-CON-[0-9A-F]{24}$/);
  const secret = testEnv.SEPTA_SECURITY_SECRET;
  const owner = digest(secret, 'idempotency', randomUUID());
  const grant = { id: randomUUID(), owner, extension: 'txt' as const, size: 10, expires: Date.now() + 1000 };
  const signed = signGrant(secret, grant);
  assert.deepEqual(parseGrant(secret, signed, owner), grant);
  assert.throws(() => parseGrant(secret, signed, 'wrong'));
  assert.throws(() => parseGrant(secret, signed + 'x', owner));
  assert.throws(() => parseGrant(secret, signGrant(secret, { ...grant, expires: 10 }), owner));
});

test('checks file signatures without treating them as malware scanning', () => {
  assert(validDocument(Buffer.from('%PDF-1.7\n'), 'pdf', 'application/pdf'));
  assert(validDocument(Buffer.from('{\\rtf1 test}'), 'rtf', 'application/rtf'));
  assert(validDocument(Buffer.from('Sample CV'), 'txt', 'text/plain'));
  assert(!validDocument(Buffer.from('Sample CV'), 'docx', 'application/octet-stream'));
  assert(!validDocument(Buffer.from('MZ\x00'), 'txt', 'text/plain'));
  assert(!validDocument(Buffer.from('%PDF-1.7\n'), 'pdf', 'application/x-msdownload'));
});

test('health, catalogs and readiness are safe, with production gated by default', async () => {
  assert.equal((await request('health')).status, 200);
  assert.equal((await request('services')).status, 200);
  assert.equal((await request('careers/roles')).status, 200);
  assert.equal((await request('readiness')).status, 200);
  assert.equal(configuration({ ...testEnv, VERCEL_ENV: 'production' }), null);
  assert.equal((await request('config', undefined, { env: { ...testEnv, SEPTA_SUBMISSIONS_ENABLED: 'false' } })).status, 503);
  const offline = handler('readiness', testEnv, async () => { throw new Error('provider detail'); });
  const reply = await offline(new Request('http://127.0.0.1:19359/api/v1/readiness'));
  assert.equal(reply.status, 503);
  assert(!((await reply.text()).includes('provider detail')));
});

test('checks malformed requests, body limits, origins, honeypots, and field errors', async () => {
  assert.equal((await request('contact', '{')).status, 400);
  assert.equal((await request('contact', 'x', { mime: 'text/plain' })).status, 415);
  assert.equal((await request('contact', 'x'.repeat(131073))).status, 413);
  assert.equal((await request('contact', contact, { extra: { Origin: 'https://other.invalid' } })).status, 403);
  assert.equal((await request('contact', { ...contact, website: 'spam' })).status, 403);
  const invalid = await request('contact', { ...contact, email: 'invalid' });
  assert.equal(invalid.status, 422);
  assert((await invalid.json()).error.fields.email);
  assert.match(invalid.headers.get('x-request-id')!, /^[0-9a-f-]+$/);
  assert.equal((await request('contact', contact, { key: 'bad' })).status, 400);
});

test('concurrent repeated contact submissions persist once, with an outbox row and replay', async () => {
  tokens.set('contact-one', 'contact');
  const key = randomUUID();
  const replies = await Promise.all([request('contact', contact, { key }), request('contact', contact, { key })]);
  assert.deepEqual(replies.map(r => r.status).sort(), [200, 201]);
  assert.equal((await replies[0].json()).data.reference, (await replies[1].json()).data.reference);
  assert.equal(await count('contact_enquiries'), 1);
  assert.equal(await count('notification_outbox'), 1);
  assert.equal((await request('contact', { ...contact, message: 'Changed' }, { key })).status, 409);
  assert.equal((await request('contact', contact)).status, 403);
  assert.equal(await count('contact_enquiries'), 1);
});

test('stores service requests and rolls back token redemption on an insert constraint failure', async () => {
  tokens.set('project-one', 'service_request');
  const reply = await request('service-requests', { ...submission, turnstileToken: 'project-one' });
  assert.equal(reply.status, 201);
  assert.equal(await count('service_requests'), 1);
  const before = await count('challenge_redemptions');
  const stored = db.query("select public.septa_submit('contact','rollback','payload','unique', '{}'::jsonb,'test','rollback-token',null)");
  await assert.rejects(stored);
  assert.equal(await count('challenge_redemptions'), before);
  assert.equal(await count('notification_outbox'), 2);
});

test('rejects unauthorized SQL and storage operations even with a pre-existing permissive bucket policy', async () => {
  for (const role of ['anon', 'authenticated']) {
    await db.exec('set role ' + role);
    try {
      await assert.rejects(db.query('select * from public.contact_enquiries'));
      await assert.rejects(db.query("select public.septa_rate('bucket',3,10)"));
      await assert.rejects(db.query("insert into storage.objects values ('test','septa-cv-quarantine')"));
    } finally { await db.exec('reset role'); }
  }
  await db.exec('set role service_role');
  try { assert.equal(await count('contact_enquiries'), 1); }
  finally { await db.exec('reset role'); }
});

test('associates a private, quarantined CV only with the original submission key', async () => {
  const key = randomUUID();
  tokens.set('upload-one', 'career_upload');
  tokens.set('career-one', 'career_application');
  const content = 'Synthetic CV';
  const auth = await request('careers/uploads', { extension: 'txt', size: content.length, turnstileToken: 'upload-one' }, { key });
  assert.equal(auth.status, 201);
  const token = (await auth.json()).data.uploadAuthorization;
  assert.equal((await request('careers/uploads', content, { token, mime: 'text/plain' })).status, 403);
  assert.equal((await request('careers/uploads', 'wrong', { key, token, mime: 'text/plain' })).status, 422);
  const put = await request('careers/uploads', content, { key, token, mime: 'text/plain' });
  assert.equal(put.status, 201);
  const { uploadId } = (await put.json()).data;
  assert.equal(objects.size, 1);
  assert.equal((await request('careers/uploads', content, { key, token, mime: 'text/plain' })).status, 200);
  const payload = { ...career, uploadId, turnstileToken: 'career-one' };
  assert.equal((await request('careers/applications', payload)).status, 422);
  const submitted = await request('careers/applications', payload, { key });
  assert.equal(submitted.status, 201);
  const { reference } = (await submitted.json()).data;
  assert.equal((await db.query<{ scan_status:string }>('select scan_status from public.uploaded_files where id=$1', [uploadId])).rows[0].scan_status, 'quarantined');
  assert.equal((await db.query<{ deleted:boolean }>("select public.septa_delete_submission('careers/applications',$1) as deleted", [reference])).rows[0].deleted, true);
  assert.equal(await count('career_applications'), 0);
  await db.query("update public.uploaded_files set expires_at=now()-interval '3 minutes' where id=$1", [uploadId]);
  assert.equal((await db.query('select * from public.septa_expired_uploads()')).rows.length, 1);
});

test('accepts a career application without CV and rate limits atomically', async () => {
  tokens.set('career-two', 'career_application');
  assert.equal((await request('careers/applications', { ...career, turnstileToken: 'career-two' })).status, 201);
  const results = await Promise.all(Array.from({ length: 5 }, () =>
    db.query<{ allowed:boolean }>("select public.septa_rate('rate-test',3,30) as allowed")
  ));
  assert.equal(results.filter(r => r.rows[0].allowed).length, 3);
});

test('returns a rate limit response and Retry-After when the persistent bucket is full', async () => {
  const response = await request('careers/uploads', {}, { env: { ...testEnv, SEPTA_RATE_LIMIT: '1' } });
  assert.equal(response.status, 429);
  assert.equal(response.headers.get('retry-after'), '600');
});

test('development email adapter captures a notice without network delivery', async () => {
  const captured: EmailNotice[] = [];
  const adapter = localEmailProvider(captured);
  await adapter.send({ eventId: randomUUID(), to: 'example@example.invalid', subject: 'Synthetic', text: 'Test', html: '<p>Test</p>' });
  assert.equal(captured.length, 1);
});
