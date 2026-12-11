import { type Configuration } from './config.ts';

export class DependencyError extends Error {
  readonly provider: string;

  constructor(provider: string) {
    super('Dependency unavailable');
    this.provider = provider;
  }
}

export function supabase(config: Pick<Configuration, 'SUPABASE_URL' | 'SUPABASE_SERVER_KEY' | 'SEPTA_CV_BUCKET'>, transport = fetch) {
  const headers = new Headers({ apikey: config.SUPABASE_SERVER_KEY });
  if (config.SUPABASE_SERVER_KEY.startsWith('eyJ')) headers.set('Authorization', 'Bearer ' + config.SUPABASE_SERVER_KEY);
  const base = config.SUPABASE_URL.replace(/\/$/, '');
  async function call(path: string, init: RequestInit = {}, accepted: number[] = []) {
    const merged = new Headers(headers);
    new Headers(init.headers).forEach((value, key) => merged.set(key, value));
    try {
      const response = await transport(base + path, { ...init, headers: merged, redirect: 'error', signal: AbortSignal.timeout(8000) });
      if (response.ok || accepted.includes(response.status)) return response;
      await response.body?.cancel();
    } catch { /* Keep provider details out of errors. */ }
    throw new DependencyError('supabase');
  }
  const json = { 'Content-Type': 'application/json' };
  const objectPath = (id: string, extension: string) => config.SEPTA_CV_BUCKET + '/' + id + '.' + extension;
  return {
    async rpc<T>(name: string, args: object): Promise<T> {
      return (await call('/rest/v1/rpc/' + name, { method: 'POST', headers: json, body: JSON.stringify(args) })).json();
    },
    async rows<T>(table: string, query: Record<string, string>): Promise<T[]> {
      return (await call('/rest/v1/' + table + '?' + new URLSearchParams(query))).json();
    },
    async markUploaded(id: string, fingerprint: string) {
      await call('/rest/v1/uploaded_files?id=eq.' + id, {
        method: 'PATCH', headers: json, body: JSON.stringify({ fingerprint })
      });
    },
    async putCv(id: string, extension: string, bytes: Uint8Array<ArrayBuffer>, mime: string) {
      const response = await call('/storage/v1/object/' + objectPath(id, extension), {
        method: 'POST', headers: { 'Content-Type': mime, 'x-upsert': 'false' }, body: bytes
      }, [400, 409]);
      await response.body?.cancel();
      return response.ok;
    },
    async getCv(id: string, extension: string) {
      const response = await call('/storage/v1/object/authenticated/' + objectPath(id, extension));
      return Buffer.from(await response.arrayBuffer());
    },
    async deleteExpiredCv(id: string, extension: string) {
      await call('/storage/v1/object/' + config.SEPTA_CV_BUCKET, {
        method: 'DELETE', headers: json, body: JSON.stringify({ prefixes: [id + '.' + extension] })
      }).then(response => response.body?.cancel());
      await call('/rest/v1/uploaded_files?id=eq.' + id, { method: 'DELETE' }).then(response => response.body?.cancel());
    },
    async bucketReady() {
      const res = await call('/storage/v1/bucket/' + config.SEPTA_CV_BUCKET);
      const bucket = await res.json();
      return bucket.public === false && bucket.file_size_limit === 4194304;
    }
  };
}

export async function verifyChallenge(config: Configuration, token: string, action: string, transport = fetch) {
  const allowedHosts = config.SEPTA_ALLOWED_ORIGINS.map(origin => new URL(origin).hostname);
  try {
    const res = await transport('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ secret: config.TURNSTILE_SECRET, response: token }),
      signal: AbortSignal.timeout(5000), redirect: 'error'
    });
    if (!res.ok) throw new Error();
    const result = await res.json();
    if (!result.success && result['error-codes']?.some((code: string) =>
      ['internal-error', 'missing-input-secret', 'invalid-input-secret'].includes(code))) throw new Error();
    const officialTest = config.TURNSTILE_SITE_KEY === '1x00000000000000000000AA' &&
      config.TURNSTILE_SECRET === '1x0000000000000000000000000000000AA';
    return result.success === true && (
      officialTest || (result.action === action && allowedHosts.includes(result.hostname))
    );
  } catch { throw new DependencyError('turnstile'); }
}
