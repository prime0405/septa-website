import type { EmailNotice } from './notifications.ts';

export type NotificationDetails = Record<string, string | boolean | null>;
export type NotificationJob = {
  id: string;
  event_type: string;
  reference: string;
  attempts: number;
  claim_token: string;
  acceptance_uncertain: boolean;
  details: NotificationDetails | null;
};
export type Route = 'contact' | 'service-requests' | 'careers/applications';
export type Routes = Record<Route, string>;
type Field = [string, string | boolean | null | undefined];

const labels: Record<Route, string> = {
  contact: 'Contact enquiry',
  'service-requests': 'Service request',
  'careers/applications': 'Career application'
};

function escape(value: string) {
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[character]!);
}

function timestamp(value: unknown) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString().replace('T', ' ').slice(0, 16) + ' UTC'
    : undefined;
}

export function renderNotification(job: NotificationJob, routes: Routes): EmailNotice | null {
  const [workflow, kind] = job.event_type.split('.');
  const route = workflow as Route;
  const details = job.details;
  if (!Object.hasOwn(labels, route) || !details || !['received', 'ack'].includes(kind) ||
      !/^SEP-(CON|REQ|APP)-[0-9A-F]{24}$/.test(job.reference)) return null;
  const acknowledgement = kind === 'ack';
  const to = acknowledgement ? details.email : routes[route];
  if (typeof to !== 'string') return null;
  const title = labels[route];
  let fields: Field[] = [['Reference', job.reference]];
  let note = '';
  if (acknowledgement) {
    note = 'Thank you for contacting Septa. We received your ' + title.toLowerCase() +
      '. Please keep this reference for any follow-up.';
  } else if (route === 'contact') {
    fields.push(['Received', timestamp(details.date)], ['Name', details.name], ['Email', details.email],
      ['Phone', details.phone], ['Service', details.service], ['Enquiry', details.message]);
  } else if (route === 'service-requests') {
    const problem = typeof details.problem === 'string' ? details.problem : '';
    fields.push(['Service', details.service], ['Project', details.project], ['Project summary', problem.length > 800
      ? problem.slice(0, 800) + '…' : problem], ['Budget', details.budget], ['Timing', details.timeline],
      ['Name', details.name], ['Organisation', details.organisation], ['Email', details.email], ['Phone', details.phone]);
    note = 'The full submission is available through authorised internal tools.';
  } else {
    fields.push(['Applicant', details.name], ['Position', details.role], ['Received', timestamp(details.date)],
      ['CV attached', details.cv === true ? 'Yes — in private quarantine' : 'No']);
    note = 'Use authorised recruitment tools to review the application. Any attached CV must clear scanning before access.';
  }
  fields = fields.filter(([, value]) => typeof value === 'string' && value.length > 0);
  const heading = acknowledgement ? title + ' received' : 'New ' + title.toLowerCase();
  const rows = fields.map(([label, value]) =>
    '<p style="margin:0 0 16px;overflow-wrap:anywhere"><strong>' + label +
    '</strong><br>' + escape(String(value)).replace(/\r\n?|\n/g, '<br>') + '</p>').join('');
  const html = '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
    '<meta name="viewport" content="width=device-width, initial-scale=1"></head>' +
    '<body style="margin:0;background:#f3f7f7;color:#163131;font:16px/1.55 Arial,sans-serif">' +
    '<main style="max-width:600px;margin:0 auto;padding:28px 20px;background:#fff;border-top:4px solid #117d76">' +
    '<p style="color:#11736c;font-weight:bold;margin:0">Septa</p><h1 style="font-size:24px">' +
    heading + '</h1>' + rows + (note ? '<p>' + escape(note) + '</p>' : '') + '</main></body></html>';
  const text = [heading, ...fields.map(([label, value]) => label + ': ' + value), note].filter(Boolean).join('\n\n');
  return { eventId: job.id, to, subject: heading + ' [' + job.reference + ']', html, text };
}
