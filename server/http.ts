import { createHash, randomUUID } from 'node:crypto';
import { z } from 'zod';
import { configuration } from './config.ts';
import { DependencyError, supabase, verifyChallenge } from './providers.ts';
import { cvLimit, roles, services, submissionSchemas, uploadSchema, type Workflow } from './schemas.ts';
import { digest, HttpError, mimeTypes, parseGrant, reference, signGrant, validDocument } from './security.ts';

type Route = Workflow | 'health' | 'readiness' | 'config' | 'services' | 'careers/roles' | 'careers/uploads';
const reads: Route[] = ['health', 'readiness', 'config', 'services', 'careers/roles'];
const actions = { contact: 'contact', 'service-requests': 'service_request', 'careers/applications': 'career_application' };
type Receipt = { outcome: string; reference?: string };
const unavailable = () => new HttpError(503, 'UNAVAILABLE', 'Submissions are temporarily unavailable. Please try again later.');
const challengeError = () => new HttpError(403, 'CHALLENGE_FAILED', 'Please complete a new security check and try again.');

function reply(requestId: string, status: number, body: object, headers: HeadersInit = {}) {
  return Response.json(body, { status, headers: {
    'Cache-Control': 'no-store', 'X-Request-Id': requestId, 'X-Content-Type-Options': 'nosniff', ...headers
  } });
}

async function boundedBody(request: Request, max: number) {
  if (Number(request.headers.get('content-length')) > max) throw new HttpError(413, 'TOO_LARGE', 'The submission exceeds the allowed size.');
  const reader = request.body?.getReader();
  if (!reader) return Buffer.alloc(0);
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const next = await reader.read();
      if (next.done) break;
      size += next.value.length;
      if (size > max) {
        await reader.cancel();
        throw new HttpError(413, 'TOO_LARGE', 'The submission exceeds the allowed size.');
      }
      chunks.push(next.value);
    }
  } finally { reader.releaseLock(); }
  return Buffer.concat(chunks, size);
}

async function jsonBody(request: Request, mime: string) {
  if (mime !== 'application/json') throw new HttpError(415, 'UNSUPPORTED_MEDIA', 'Send JSON for this request.');
  const bytes = await boundedBody(request, 128 * 1024);
  try { return JSON.parse(bytes.toString('utf8')) as unknown; }
  catch { throw new HttpError(400, 'MALFORMED_REQUEST', 'The request contains invalid JSON.'); }
}

function validate<T extends z.ZodType>(schema: T, input: unknown): z.output<T> {
  const result = schema.safeParse(input);
  if (result.success) return result.data;
  const fields: Record<string, string> = {};
  for (const issue of result.error.issues) {
    const field = issue.path[0];
    if (typeof field === 'string' && field !== 'turnstileToken' && field !== 'website' && !Object.hasOwn(fields, field)) {
      fields[field] = field === 'relatedService' ? issue.message : 'Check the value in this field.';
    }
  }
  throw new HttpError(422, 'VALIDATION_ERROR', 'Please check the highlighted fields.', fields);
}

export function handler(route: Route, env = process.env, transport = fetch) {
  return async (request: Request) => {
    const requestId = randomUUID();
    const ok = (data: object, status = 200) => reply(requestId, status, { success: true, data });
    const method = reads.includes(route) ? 'GET' : 'POST';
    if (request.method !== method) return reply(requestId, 405, {
      success: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'This method is not supported.' }
    }, { Allow: method });

    try {
      if (route === 'health') return ok({ status: 'ok', version: 'v1', timestamp: new Date().toISOString() });
      if (route === 'services') return ok({ services });
      if (route === 'careers/roles') return ok({ roles });
      const config = configuration(env);
      if (!config) throw unavailable();
      const db = supabase(config, transport);
      if (route === 'config') return ok({ turnstileSiteKey: config.TURNSTILE_SITE_KEY });
      if (route === 'readiness') {
        const [, bucket] = await Promise.all([
          db.rows('idempotency_keys', { select: 'workflow', limit: '1' }), db.bucketReady()
        ]);
        if (!bucket) throw unavailable();
        return ok({ status: 'ready' });
      }
      const origin = request.headers.get('origin');
      if (origin && !config.SEPTA_ALLOWED_ORIGINS.includes(origin)) {
        throw new HttpError(403, 'ORIGIN_DENIED', 'This origin is not permitted.');
      }
      const idempotencyKey = request.headers.get('idempotency-key');
      if (!z.uuidv4().safeParse(idempotencyKey).success || !idempotencyKey) {
        throw new HttpError(400, 'IDEMPOTENCY_KEY_REQUIRED', 'A valid submission key is required.');
      }

      const secret = config.SEPTA_SECURITY_SECRET;
      const key = digest(secret, 'idempotency', idempotencyKey);
      // Vercel overwrites x-vercel-forwarded-for. Local direct requests share a bucket.
      const address = (env.VERCEL === '1' ? request.headers.get('x-vercel-forwarded-for') : null) || 'unknown';
      const bucket = digest(secret, 'rate', route + ':' + address);
      const limit = await db.rpc<boolean>('septa_rate', {
        p_bucket: bucket, p_limit: config.SEPTA_RATE_LIMIT, p_seconds: config.SEPTA_RATE_WINDOW_SECONDS
      });
      if (!limit) throw new HttpError(429, 'RATE_LIMITED', 'Too many attempts. Please wait and try again.');

      const mime = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      const challenge = (token: string, action: string) => verifyChallenge(config, token, action, transport);
      const challengeHash = (token: string) => digest(secret, 'challenge', token);
      if (route === 'careers/uploads') {
        const authorization = request.headers.get('x-upload-authorization');
        if (authorization) {
          const grant = parseGrant(secret, authorization, key);
          const bytes = await boundedBody(request, cvLimit);
          if (bytes.length !== grant.size || !validDocument(bytes, grant.extension, mime)) {
            throw new HttpError(422, 'INVALID_CV', 'Select a valid PDF, DOC, DOCX, RTF or TXT file up to 4 MB.', { cv: 'The file did not pass type or size validation.' });
          }
          const fingerprint = createHash('sha256').update(bytes).digest('hex');
          const written = await db.putCv(grant.id, grant.extension, Uint8Array.from(bytes), mimeTypes[grant.extension]);
          if (!written && createHash('sha256').update(await db.getCv(grant.id, grant.extension)).digest('hex') !== fingerprint) {
            throw new HttpError(409, 'UPLOAD_CONFLICT', 'The upload was already used for a different file.');
          }
          await db.markUploaded(grant.id, fingerprint);
          return ok({ uploadId: grant.id, status: 'quarantined' }, written ? 201 : 200);
        }
        const data = validate(uploadSchema, await jsonBody(request, mime));
        if (!await challenge(data.turnstileToken, 'career_upload')) throw challengeError();
        const grant = {
          id: randomUUID(), owner: key, extension: data.extension, size: data.size,
          expires: Date.now() + config.SEPTA_UPLOAD_TTL_SECONDS * 1000
        };
        const outcome = await db.rpc<string>('septa_reserve_upload', {
          p_id: grant.id, p_owner: key, p_extension: grant.extension, p_size: grant.size,
          p_expires: new Date(grant.expires).toISOString(), p_token: challengeHash(data.turnstileToken)
        });
        if (outcome !== 'reserved') throw challengeError();
        return ok({ uploadAuthorization: signGrant(secret, grant), expiresAt: new Date(grant.expires).toISOString() }, 201);
      }

      const input = await jsonBody(request, mime);
      if (input && typeof input === 'object' && 'website' in input && input.website) throw challengeError();
      const { turnstileToken, website: _trap, ...data } = validate(submissionSchemas[route], input);
      const upload = 'uploadId' in data ? data.uploadId : undefined;
      const payload = Object.fromEntries(Object.entries(data).filter(([name, value]) =>
        value !== '' && name !== 'uploadId' && (name !== 'relatedService' || 'service' in data && data.service === 'Other')));
      const ordered = Object.entries(payload).sort(([a], [b]) => a.localeCompare(b));
      const fingerprint = digest(secret, 'submission', JSON.stringify([ordered, upload ?? null]));
      const lookup = async () => {
        const [previous] = await db.rows<{ reference: string; payload_hash: string }>('idempotency_keys', {
          workflow: 'eq.' + route, key_hash: 'eq.' + key, select: 'reference,payload_hash', limit: '1'
        });
        if (!previous) return null;
        if (previous.payload_hash !== fingerprint) throw conflict();
        return ok({ reference: previous.reference, status: 'received' });
      };
      const prior = await lookup();
      if (prior) return prior;
      if (!await challenge(turnstileToken, actions[route])) {
        const confirmed = await lookup();
        if (confirmed) return confirmed;
        throw challengeError();
      }
      const result = await db.rpc<Receipt>('septa_submit', {
        p_workflow: route, p_key: key, p_payload_hash: fingerprint, p_reference: reference(route),
        p_data: payload, p_consent: config.SEPTA_CONSENT_VERSION, p_token: challengeHash(turnstileToken), p_upload: upload ?? null
      });
      if (result.outcome === 'conflict') throw conflict();
      if (result.outcome === 'challenge_reused') throw challengeError();
      if (result.outcome === 'invalid_upload') throw new HttpError(422, 'INVALID_CV', 'Please attach the CV again.', { cv: 'The upload is missing or expired.' });
      if (!result.reference) throw unavailable();
      return ok({ reference: result.reference, status: 'received' }, result.outcome === 'created' ? 201 : 200);
    } catch (error) {
      const safe = error instanceof HttpError ? error : error instanceof DependencyError ? unavailable() :
        new HttpError(500, 'INTERNAL_ERROR', 'The submission could not be processed. Please try again.');
      if (!(error instanceof HttpError) && env.SEPTA_LOG_LEVEL !== 'silent') {
        console.error(JSON.stringify({ requestId, route, dependency: error instanceof DependencyError ? error.provider : 'unexpected' }));
      }
      return reply(requestId, safe.status, { success: false, error: {
        code: safe.code, message: safe.message, ...(safe.fields ? { fields: safe.fields } : {})
      } }, safe.status === 429 ? { 'Retry-After': String(configuration(env)?.SEPTA_RATE_WINDOW_SECONDS ?? 600) } : {});
    }
  };
}

function conflict() {
  return new HttpError(409, 'IDEMPOTENCY_CONFLICT', 'This submission key was already used for different information.');
}
