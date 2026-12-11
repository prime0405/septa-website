import { DependencyError } from './providers.ts';

export type EmailNotice = { eventId: string; to: string; subject: string; text: string };
export interface EmailProvider {
  send(notice: EmailNotice): Promise<void>;
}

export function resendProvider(options: { key: string; from: string; replyTo?: string }): EmailProvider {
  return {
    async send(notice) {
      try {
        const response = await fetch('https://api.resend.com/emails', {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(8000),
          headers: {
            Authorization: 'Bearer ' + options.key,
            'Content-Type': 'application/json',
            'Idempotency-Key': 'septa-outbox/' + notice.eventId
          },
          body: JSON.stringify({
            from: options.from, reply_to: options.replyTo, to: [notice.to], subject: notice.subject, text: notice.text
          })
        });
        await response.body?.cancel();
        if (!response.ok) throw new Error();
      } catch { throw new DependencyError('resend'); }
    }
  };
}

export function localEmailProvider(outbox: EmailNotice[]): EmailProvider {
  return { async send(notice) { outbox.push(notice); } };
}
