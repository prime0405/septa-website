import { createHmac } from 'node:crypto';
import { type EmailNotice, notificationProvider, validRecipient } from './notifications.ts';
import { renderNotification, type NotificationJob } from './notification-templates.ts';

type Database = { rpc<T>(name: string, args: object): Promise<T> };
type State = 'accepted' | 'failed' | 'retry_scheduled' | 'cancelled';
const limit = 5;
const retryLimitSeconds = 21600;

export async function processNotifications(db: Database, env: NodeJS.ProcessEnv, fingerprintKey: string,
  options: { captured?: EmailNotice[]; transport?: typeof fetch; jitter?: () => number } = {}) {
  const provider = notificationProvider(env, options.captured, options.transport);
  const summary = { provider: provider.name, accepted: 0, failed: 0, retry_scheduled: 0, cancelled: 0, contested: 0 };
  if (provider.name === 'disabled') return summary;

  const deadline = performance.now() + 25000;
  const batch = provider.name === 'emailjs' ? 1 : 5;
  for (let index = 0; index < batch && performance.now() < deadline; index++) {
    const job = await db.rpc<NotificationJob | null>('septa_notification_claim', {
      p_provider: provider.name, p_ack: provider.acknowledgements
    });
    if (!job) break;
    const claim = { p_id: job.id, p_claim: job.claim_token };
    const finish = async (status: State, code: string | null, options: {
      delay?: number; messageId?: string; uncertain?: boolean;
    } = {}) => {
      const updated = await db.rpc<boolean>('septa_notification_finish', {
        ...claim, p_status: status, p_code: code, p_delay: options.delay ?? 0,
        p_message_id: options.messageId ?? null, p_uncertain: options.uncertain ?? false,
        p_ack: provider.acknowledgements
      });
      summary[updated ? status : 'contested']++;
    };

    const notice = renderNotification(job, provider.routes);
    if (!notice) {
      await finish('cancelled', 'submission_unavailable', { uncertain: job.acceptance_uncertain });
      continue;
    }
    if (!validRecipient(notice.to)) {
      await finish('failed', 'recipient', { uncertain: job.acceptance_uncertain });
      continue;
    }
    // Preserve an identical request across idempotent retries without storing its contents.
    const fingerprint = createHmac('sha256', fingerprintKey)
      .update(JSON.stringify([provider.identity, notice])).digest('hex');
    const started = await db.rpc<string>('septa_notification_start', { ...claim, p_fingerprint: fingerprint });
    if (started === 'paced') break;
    if (started !== 'started') {
      await finish('failed', job.acceptance_uncertain ? 'ambiguous_acceptance' : 'configuration_changed',
        { uncertain: job.acceptance_uncertain });
      continue;
    }

    // A process crash or unexpected exception leaves the durable uncertainty marker for lease recovery.
    const result = await provider.adapter.send(notice);
    if ('accepted' in result) {
      await finish('accepted', null, { messageId: result.messageId });
      continue;
    }
    const uncertain = job.acceptance_uncertain || result.uncertain === true;
    const delay = Math.max(60 * 2 ** (job.attempts - 1) + Math.floor(30 * (options.jitter ?? Math.random)()),
      result.retryAfter ?? 0);
    const canRetry = result.retry && job.attempts < limit && delay <= retryLimitSeconds &&
      (!uncertain || provider.name === 'resend');
    const code = canRetry ? result.code : uncertain ? 'ambiguous_acceptance' :
      result.retry ? 'retry_exhausted' : result.code;
    await finish(canRetry ? 'retry_scheduled' : 'failed', code, { delay: canRetry ? delay : 0, uncertain });
  }
  return summary;
}
