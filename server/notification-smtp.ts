import nodemailer from 'nodemailer';
import SMTPConnection from 'nodemailer/lib/smtp-connection/index.js';
import type { EmailNotice, DeliveryResult, Sender } from './notifications.ts';

export type SmtpSettings = { host: string; port: 465 | 587; user: string; password: string };

export function smtpProvider(settings: SmtpSettings, sender: Sender,
  connect = (options: SMTPConnection.Options) => new SMTPConnection(options)) {
  const composer = nodemailer.createTransport({ streamTransport: true, buffer: true, newline: 'windows',
    disableFileAccess: true, disableUrlAccess: true });
  return {
    async send(notice: EmailNotice): Promise<DeliveryResult> {
      const messageId = '<septa-' + notice.eventId + '@' + sender.from.split('@')[1] + '>';
      const { message } = await composer.sendMail({
        from: sender.from, to: notice.to, replyTo: sender.replyTo, subject: notice.subject,
        text: notice.text, html: notice.html, messageId
      });
      const connection = connect({
        host: settings.host, port: settings.port, secure: settings.port === 465, requireTLS: settings.port === 587,
        connectionTimeout: 7000, greetingTimeout: 7000, socketTimeout: 8000
      });
      return new Promise(resolve => {
        let finished = false;
        let transmitting = false;
        const finish = (result: DeliveryResult) => {
          if (finished) return;
          finished = true;
          clearTimeout(timeout);
          connection.close();
          resolve(result);
        };
        const fail = (error: SMTPConnection.SMTPError) => {
          const status = error.responseCode ?? 0;
          if (status >= 400 && status < 500) {
            const throttled = /rate.limit|sending limit|quota|too many|throttl/i.test(error.response ?? '');
            return finish({ code: throttled ? 'rate_limit' : 'temporary', retry: true,
              retryAfter: throttled ? 3600 : undefined });
          }
          if (error.code === 'EAUTH' || status === 535) return finish({ code: 'credentials', retry: false });
          if (status >= 500) return finish({
            code: error.command === 'RCPT TO' ? 'recipient' : error.command === 'MAIL FROM' ? 'sender' : 'rejected',
            retry: false
          });
          finish(transmitting ? { code: 'ambiguous_acceptance', retry: false, uncertain: true }
            : { code: 'temporary', retry: true });
        };
        const timeout = setTimeout(() => fail(new Error('SMTP timeout')), 12000);
        connection.on('error', fail);
        connection.connect(error => {
          if (finished) return;
          if (error) return fail(error);
          connection.login({ user: settings.user, pass: settings.password }, authError => {
            if (finished) return;
            if (authError) return fail(authError);
            transmitting = true;
            connection.send({ from: sender.from, to: [notice.to] }, message, (sendError, info) => {
              if (sendError) return fail(sendError);
              if (!info?.accepted.includes(notice.to)) return finish({ code: 'recipient', retry: false });
              finish({ accepted: true, messageId });
            });
          });
        });
      });
    }
  };
}
