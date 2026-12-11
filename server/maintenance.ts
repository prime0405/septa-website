import { configuration } from './config.ts';
import { supabase } from './providers.ts';
import { z } from 'zod';

async function run() {
  // Maintenance can run even while public intake is off.
  const config = configuration({ ...process.env, VERCEL_ENV: undefined, SEPTA_SUBMISSIONS_ENABLED: 'true' });
  if (!config) throw new Error('Maintenance configuration is incomplete.');
  const db = supabase(config);
  const [command, value, argument, flag] = process.argv.slice(2);
  const workflow = z.enum(['contact', 'service-requests', 'careers/applications']);
  const remove = (kind: string, reference: string) => db.rpc<boolean>('septa_delete_submission', {
    p_workflow: kind, p_reference: reference
  });
  if (command === 'delete') {
    const kind = workflow.parse(value);
    const reference = z.string().regex(/^SEP-(CON|REQ|APP)-[0-9A-F]{24}$/).parse(argument);
    const removed = await remove(kind, reference);
    console.log(removed ? 'Submission deleted. Any CV will be picked up by cleanup.' :
      'No deletion performed. The submission may be absent or a notification may still be processing.');
    if (!removed) process.exitCode = 1;
    return;
  }
  if (command === 'retention') {
    const kind = workflow.parse(value);
    const cutoff = z.iso.datetime().parse(argument);
    const rows = await db.rpc<{ reference: string }[]>('septa_retention_candidates', { p_workflow: kind, p_before: cutoff });
    if (flag === '--apply') {
      let deleted = 0;
      for (const row of rows) if (await remove(kind, row.reference)) deleted++;
      console.log('Retention batch deleted:', deleted, 'Skipped:', rows.length - deleted);
    } else {
      console.log('Dry run. Submissions eligible in this batch:', rows.length);
    }
    return;
  }
  if (command && command !== 'cleanup') throw new Error('Unknown command.');
  const expired = await db.rpc<{ id: string; extension: string }[]>('septa_expired_uploads', {});
  for (const file of expired) await db.deleteExpiredCv(file.id, file.extension);
  await db.rpc('septa_purge_security_state', {});
  console.log('Expired uploads processed:', expired.length);
}

run().catch(() => {
  console.error('Maintenance did not complete. Check the environment and retry.');
  process.exitCode = 1;
});
