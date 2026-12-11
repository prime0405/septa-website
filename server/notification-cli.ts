import { z } from 'zod';
import { NotificationConfigurationError } from './notifications.ts';
import { processNotifications } from './notification-worker.ts';
import { supabase } from './providers.ts';

async function run() {
  const [command = 'inspect', value, ...extra] = process.argv.slice(2);
  if (!['run', 'inspect', 'cancel', 'requeue'].includes(command) || extra.length ||
      (['cancel', 'requeue'].includes(command) ? !z.uuid().safeParse(value).success : value !== undefined))
    throw new NotificationConfigurationError('Use run, inspect, cancel <event UUID>, or requeue <event UUID>.');
  if (command === 'run' && [undefined, 'disabled'].includes(process.env.SEPTA_EMAIL_PROVIDER)) {
    console.log('Notification delivery disabled. Pending events preserved.');
    return;
  }
  const settings = z.object({
    SUPABASE_URL: z.url({ protocol: /^https?$/ }), SUPABASE_SERVER_KEY: z.string().min(1)
  }).safeParse(process.env);
  if (!settings.success) throw new NotificationConfigurationError('Set SUPABASE_URL and SUPABASE_SERVER_KEY.');
  const url = new URL(settings.data.SUPABASE_URL);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((!local && url.protocol !== 'https:') || url.username || url.password || url.search || url.hash || url.pathname !== '/')
    throw new NotificationConfigurationError('Use an HTTPS Supabase origin or a local loopback origin.');
  if (command === 'run' && process.env.SEPTA_EMAIL_PROVIDER === 'development' && !local)
    throw new NotificationConfigurationError('Development delivery requires a loopback database.');
  const db = supabase({ ...settings.data, SEPTA_CV_BUCKET: 'septa-cv-quarantine' });
  if (command === 'run') {
    console.log(JSON.stringify(await processNotifications(db, process.env, settings.data.SUPABASE_SERVER_KEY)));
  } else if (command === 'inspect') {
    console.log(JSON.stringify(await db.rpc('septa_notification_inspect', {}), null, 2));
  } else {
    const updated = await db.rpc<boolean>('septa_notification_manage', { p_id: value, p_action: command });
    console.log(updated ? 'Notification updated.' : 'No eligible notification. Inspect its state before retrying.');
    if (!updated) process.exitCode = 1;
  }
}

run().catch(error => {
  console.error(error instanceof NotificationConfigurationError ? error.message :
    'Notification command could not finish. Inspect outbox state before retrying.');
  process.exitCode = 1;
});
