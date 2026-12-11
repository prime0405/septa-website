import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { bootstrapSql, migrations } from './fixture.ts';

const { SEPTA_TEST_PSQL: psql, SEPTA_TEST_PGPORT: port } = process.env;
if (!psql || !/^\d{4,5}$/.test(port ?? '')) throw new Error('Set the psql path and disposable PostgreSQL port.');
const args = ['-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', '127.0.0.1', '-p', port, '-U', 'septa_fixture', '-d', 'postgres'];
const env = { ...process.env, PGCONNECT_TIMEOUT: '5', PGOPTIONS: '-c statement_timeout=6000' };
delete env.PGSERVICE;

function sql(input) {
  const result = spawnSync(psql, args, { input, env, encoding: 'utf8', timeout: 10000 });
  assert.equal(result.status, 0, result.stderr || result.error?.message);
  return result.stdout.trim();
}

sql(bootstrapSql);
for (const name of migrations) {
  sql(await readFile(new URL('../supabase/migrations/' + name + '.sql', import.meta.url), 'utf8'));
}

const submission = (key, reference) => `select public.septa_submit('contact','${key}','${'a'.repeat(64)}','${reference}',
  '{"name":"Synthetic","email":"fixture@example.invalid","service":"AI product development","message":"Test"}',
  'fixture-v1','${key}',null);`;
const first = 'SEP-CON-' + 'A'.repeat(24);
const second = 'SEP-CON-' + 'B'.repeat(24);
assert.match(sql(submission('b'.repeat(64), first)), /created/);
assert.match(sql(submission('c'.repeat(64), second)), /created/);
sql(`update public.notification_outbox set available_at=now()-interval '1 minute' where reference='${first}';`);

const child = spawn(psql, args, { env, stdio: ['pipe', 'pipe', 'inherit'] });
const lines = createInterface({ input: child.stdout });
const iterator = lines[Symbol.asyncIterator]();
const deadline = setTimeout(() => child.kill(), 15000);
try {
  child.stdin.write("begin;\nselect public.septa_notification_claim('development',false)->>'reference';\n");
  assert.equal((await iterator.next()).value, first);
  assert.equal(sql("select public.septa_notification_claim('development',false)->>'reference';"), second);
  assert.equal(sql("select public.septa_notification_claim('development',false) is null;"), 't');
  child.stdin.write("commit;\nselect 'committed';\n");
  assert.equal((await iterator.next()).value, 'committed');
  assert.equal(sql(`select public.septa_delete_submission('contact','${first}');`), 'f');
  sql(`update public.notification_outbox set lease_until=now()-interval '1 second' where reference='${first}';`);
  assert.equal(sql("select public.septa_notification_claim('development',false)->>'reference';"), first);
  assert.equal(sql(`select attempts from public.notification_outbox where reference='${first}';`), '2');
  console.log('Native PostgreSQL: submission transactions, competing sessions, SKIP LOCKED, deletion fencing and lease recovery passed.');
} finally {
  clearTimeout(deadline);
  child.stdin.end('\\q\n');
  lines.close();
}
