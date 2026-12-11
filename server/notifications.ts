import { smtpProvider, type SmtpSettings } from './notification-smtp.ts';
import { z } from 'zod';
import type { Routes } from './notification-templates.ts';

export type EmailNotice = { eventId: string; to: string; subject: string; text: string; html: string };
export type Sender = { from: string; replyTo?: string };
export type FailureCode = 'temporary' | 'rate_limit' | 'credentials' | 'sender' | 'recipient' | 'template' |
  'rejected' | 'ambiguous_acceptance' | 'configuration_changed' | 'retry_exhausted';
export type DeliveryResult = { accepted: true; messageId?: string } |
  { code: FailureCode; retry: boolean; retryAfter?: number; uncertain?: boolean };
export interface EmailProvider {
  send(notice: EmailNotice): Promise<DeliveryResult>;
}
export type ProviderName = 'development' | 'emailjs' | 'smtp' | 'resend';

const mailbox = z.email().max(254).refine(value => !/[\r\n]/.test(value));
export const validRecipient = (value: string) => mailbox.safeParse(value).success;

function retryAfter(value: string | null) {
  if (!value) return undefined;
  const seconds = /^\d+$/.test(value) ? Number(value) : (Date.parse(value) - Date.now()) / 1000;
  return Number.isFinite(seconds) ? Math.max(0, Math.ceil(seconds)) : undefined;
}

function rateLimit(response: Response): DeliveryResult {
  return { code: 'rate_limit', retry: true, retryAfter: retryAfter(response.headers.get('retry-after')) };
}

async function post(transport: typeof fetch, url: string, body: object, headers: Record<string, string>) {
  return transport(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
    headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
}

export function resendProvider(options: Sender & { key: string }, transport = fetch): EmailProvider {
  return {
    async send(notice) {
      try {
        const response = await post(transport, 'https://api.resend.com/emails', {
          from: options.from, reply_to: options.replyTo, to: [notice.to],
          subject: notice.subject, text: notice.text, html: notice.html
        }, { Authorization: 'Bearer ' + options.key, 'Idempotency-Key': 'septa-outbox/' + notice.eventId });
        if (response.ok) {
          const data = await response.json();
          if (typeof data.id === 'string' && /^[\w-]{1,100}$/.test(data.id)) return { accepted: true, messageId: data.id };
          return { code: 'ambiguous_acceptance', retry: true, uncertain: true };
        }
        const name = (await response.json().catch(() => null))?.name;
        if (response.status === 429) return name === 'daily_quota_exceeded'
          ? { code: 'rate_limit', retry: true, retryAfter: 3600 } : rateLimit(response);
        if (response.status >= 500 || response.status === 408 || name === 'concurrent_idempotent_requests')
          return { code: 'ambiguous_acceptance', retry: true, uncertain: true, retryAfter: retryAfter(response.headers.get('retry-after')) };
        if (response.status === 401 || ['invalid_api_key', 'missing_api_key', 'restricted_api_key'].includes(name))
          return { code: 'credentials', retry: false };
        if (name === 'invalid_from_address' || response.status === 403) return { code: 'sender', retry: false };
        if (name === 'invalid_to_address') return { code: 'recipient', retry: false };
        return { code: 'rejected', retry: false };
      } catch {
        return { code: 'ambiguous_acceptance', retry: true, uncertain: true };
      }
    }
  };
}

type EmailJsSettings = { service: string; template: string; publicKey: string; privateKey: string };

export function emailJsProvider(options: Sender & EmailJsSettings, transport = fetch): EmailProvider {
  return {
    async send(notice) {
      try {
        const response = await post(transport, 'https://api.emailjs.com/api/v1.0/email/send', {
          service_id: options.service, template_id: options.template, user_id: options.publicKey,
          accessToken: options.privateKey, template_params: {
            from_email: options.from, reply_to: options.replyTo ?? options.from, to_email: notice.to,
            subject: notice.subject, message_html: notice.html, message_text: notice.text
          }
        }, {});
        if (response.ok) {
          await response.body?.cancel().catch(() => {});
          return { accepted: true };
        }
        if (response.status === 429) {
          await response.body?.cancel().catch(() => {});
          return rateLimit(response);
        }
        if (response.status >= 500 || response.status === 408) {
          await response.body?.cancel().catch(() => {});
          return { code: 'ambiguous_acceptance', retry: false, uncertain: true };
        }
        const reason = (await response.text()).slice(0, 400);
        if (response.status === 401 || response.status === 403 || /private key|public key|access token/i.test(reason))
          return { code: 'credentials', retry: false };
        if (/template|service id/i.test(reason)) return { code: 'template', retry: false };
        if (/recipient|to address/i.test(reason)) return { code: 'recipient', retry: false };
        if (/sender|from address/i.test(reason)) return { code: 'sender', retry: false };
        return { code: 'rejected', retry: false };
      } catch {
        return { code: 'ambiguous_acceptance', retry: false, uncertain: true };
      }
    }
  };
}

export function localEmailProvider(outbox: EmailNotice[]): EmailProvider {
  return { async send(notice) {
    if (!outbox.some(previous => previous.eventId === notice.eventId)) outbox.push(notice);
    return { accepted: true };
  } };
}

type ProviderChoice =
  | { name: 'disabled' }
  | { name: ProviderName; adapter: EmailProvider; routes: Routes; acknowledgements: boolean; identity: object };

export class NotificationConfigurationError extends Error {}

function required<T>(env: NodeJS.ProcessEnv, name: string, schema: z.ZodType<T>): T {
  const parsed = schema.safeParse(env[name]);
  if (!parsed.success) throw new NotificationConfigurationError('Missing or invalid configuration: ' + name);
  return parsed.data;
}

const configured = z.string().min(1).max(512)
  .refine(value => !/[\x00-\x1f\x7f]/.test(value) &&
    !/^(?:test(?:$|[-_])|synthetic|dummy|example|placeholder|your[-_]|replace[-_]|changeme|re_(?:test|xxx))/i.test(value));
const realMailbox = mailbox.refine(value => !/@(?:[^@]+\.)?(?:example\.(?:com|net|org)|invalid|test|localhost)$/i.test(value));

export function notificationProvider(env: NodeJS.ProcessEnv, captured: EmailNotice[] = [], transport = fetch): ProviderChoice {
  const name = required({ ...env, SEPTA_EMAIL_PROVIDER: env.SEPTA_EMAIL_PROVIDER ?? 'disabled' },
    'SEPTA_EMAIL_PROVIDER', z.enum(['disabled', 'development', 'emailjs', 'smtp', 'resend']));
  if (name === 'disabled') return { name };
  const production = env.VERCEL_ENV === 'production' || env.NODE_ENV === 'production';
  if (name === 'development' && production)
    throw new NotificationConfigurationError('Development delivery is unavailable in production.');
  if (name !== 'development' && env.SEPTA_EMAIL_DELIVERY_APPROVED !== 'true')
    throw new NotificationConfigurationError('Real delivery requires SEPTA_EMAIL_DELIVERY_APPROVED=true.');
  const acknowledgements = env.SEPTA_EMAIL_ACKNOWLEDGEMENTS_APPROVED === 'true';
  const address = name === 'development' ? mailbox : realMailbox;
  const routes = {
    contact: required(env, 'SEPTA_CONTACT_RECIPIENT', address),
    'service-requests': required(env, 'SEPTA_SERVICE_RECIPIENT', address),
    'careers/applications': required(env, 'SEPTA_RECRUITMENT_RECIPIENT', address)
  };
  if (name === 'development') return { name, adapter: localEmailProvider(captured), routes, acknowledgements, identity: {} };

  const from = required(env, 'SEPTA_NOTIFICATION_FROM', address.refine(value => !/@resend\.dev$/i.test(value)));
  const replyTo = env.SEPTA_NOTIFICATION_REPLY_TO ? required(env, 'SEPTA_NOTIFICATION_REPLY_TO', address) : undefined;
  const sender = { from, replyTo };
  if (name === 'resend') {
    const key = required(env, 'RESEND_API_KEY', configured.refine(value => /^re_[\w-]+$/.test(value)));
    return { name, adapter: resendProvider({ ...sender, key }, transport), routes, acknowledgements, identity: sender };
  }
  if (name === 'emailjs') {
    const service = required(env, 'EMAILJS_SERVICE_ID', configured);
    const template = required(env, 'EMAILJS_TEMPLATE_ID', configured);
    const publicKey = required(env, 'EMAILJS_PUBLIC_KEY', configured);
    const privateKey = required(env, 'EMAILJS_PRIVATE_KEY', configured);
    return { name, adapter: emailJsProvider({ ...sender, service, template, publicKey, privateKey }, transport),
      routes, acknowledgements, identity: { ...sender, service, template, publicKey } };
  }
  const host = required(env, 'SMTP_HOST', z.hostname());
  const port = Number(required(env, 'SMTP_PORT', z.enum(['465', '587']))) as SmtpSettings['port'];
  const user = required(env, 'SMTP_USER', configured);
  const password = required(env, 'SMTP_PASSWORD', configured);
  return { name, adapter: smtpProvider({ host, port, user, password }, sender), routes, acknowledgements,
    identity: { ...sender, host, port, user } };
}
