import { PGlite } from '@electric-sql/pglite';
import { readFile } from 'node:fs/promises';

export const testEnv = {
  SEPTA_SUBMISSIONS_ENABLED: 'true',
  SEPTA_CONSENT_VERSION: 'synthetic-test-v1',
  SEPTA_ALLOWED_ORIGINS: 'http://127.0.0.1:19359',
  SEPTA_SECURITY_SECRET: 'synthetic-test-secret-longer-than-32-characters',
  SUPABASE_URL: 'https://supabase.invalid',
  SUPABASE_SERVER_KEY: 'synthetic-test-key',
  TURNSTILE_SITE_KEY: 'synthetic-site-key',
  TURNSTILE_SECRET: 'synthetic-secret',
  SEPTA_LOG_LEVEL: 'silent'
};

export const bootstrapSql = `
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema storage;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit integer);
    create table storage.objects(id text,bucket_id text);
    alter table storage.objects enable row level security;
    grant usage on schema storage to anon, authenticated;
    grant all on storage.objects to anon, authenticated;
    create policy existing_grant on storage.objects as permissive for all to anon,authenticated using(true) with check(true);
  `;

export const migrations = ['202612110001_phase_one', '202612110002_maintenance', '202612110003_notifications'];

export async function testDatabase() {
  const db = new PGlite();
  await db.exec(bootstrapSql);
  for (const version of migrations) {
    await db.exec(await readFile(new URL('../supabase/migrations/' + version + '.sql', import.meta.url), 'utf8'));
  }
  const objects = new Map<string, Uint8Array<ArrayBuffer>>();
  const tokens = new Map<string, string>();
  const transport: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    const path = url.pathname;
    if (url.hostname === 'challenges.cloudflare.com') {
      const token = JSON.parse(String(init?.body)).response;
      const action = tokens.get(token);
      return Response.json({ success: !!action, action, hostname: '127.0.0.1' });
    }
    if (path.startsWith('/storage/v1/bucket/')) return Response.json({ public: false, file_size_limit: 4194304 });
    if (path.startsWith('/storage/v1/object/')) {
      const key = path.replace('/storage/v1/object/', '').replace(/^authenticated\//, '');
      if (init?.method === 'POST') {
        if (objects.has(key)) return Response.json({ error: 'Duplicate' }, { status: 409 });
        objects.set(key, Uint8Array.from(init.body as Uint8Array));
        return Response.json({ stored: true });
      }
      if (init?.method === 'DELETE') {
        for (const prefix of JSON.parse(String(init.body)).prefixes) objects.delete(key + '/' + prefix);
        return Response.json([]);
      }
      return new Response(objects.get(key), { status: objects.has(key) ? 200 : 404 });
    }
    if (path.startsWith('/rest/v1/rpc/')) {
      const functionName = path.split('/').at(-1)!;
      const args = JSON.parse(String(init?.body));
      const params = Object.values(args);
      const parameters = Object.keys(args).map((name, index) => name + ' => $' + (index + 1));
      const result = await db.query<{ value: unknown }>(
        'select public.' + functionName + '(' + parameters.join(',') + ') as value', params
      );
      return Response.json(result.rows[0].value);
    }
    if (path === '/rest/v1/idempotency_keys') {
      const filters = ['workflow', 'key_hash'].map(name => url.searchParams.get(name)?.slice(3));
      if (!filters[0]) return Response.json([]);
      return Response.json((await db.query('select reference,payload_hash from public.idempotency_keys where workflow=$1 and key_hash=$2', filters)).rows);
    }
    if (path === '/rest/v1/uploaded_files') {
      const id = url.searchParams.get('id')?.slice(3);
      if (init?.method === 'PATCH') await db.query('update public.uploaded_files set fingerprint=$1 where id=$2', [JSON.parse(String(init.body)).fingerprint, id]);
      if (init?.method === 'DELETE') await db.query('delete from public.uploaded_files where id=$1', [id]);
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 503 });
  };
  return { db, objects, tokens, transport };
}
