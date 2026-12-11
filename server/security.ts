import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { extensions, type Extension, type Workflow } from './schemas.ts';

export class HttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly fields?: Record<string, string>;

  constructor(status: number, code: string, message: string, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

export function digest(secret: string, scope: string, value: string) {
  return createHmac('sha256', secret).update(scope).update('\\0').update(value).digest('hex');
}

export function reference(workflow: Workflow) {
  const prefix = { contact: 'CON', 'service-requests': 'REQ', 'careers/applications': 'APP' }[workflow];
  return 'SEP-' + prefix + '-' + randomBytes(12).toString('hex').toUpperCase();
}

const grantSchema = z.strictObject({
  id: z.uuid(), owner: z.string().regex(/^[a-f0-9]{64}$/), extension: z.enum(extensions),
  size: z.number().int(), expires: z.number().int()
});
export type Grant = z.infer<typeof grantSchema>;

export function signGrant(secret: string, grant: Grant) {
  const payload = Buffer.from(JSON.stringify(grant)).toString('base64url');
  return payload + '.' + digest(secret, 'cv-grant', payload);
}

export function parseGrant(secret: string, token: string, owner: string) {
  const [payload, signature, extra] = token.split('.');
  const invalid = new HttpError(403, 'UPLOAD_AUTHORIZATION', 'The upload authorization is invalid or expired.');
  if (extra || !payload || payload.length > 512 || !/^[a-f0-9]{64}$/.test(signature ?? '')) throw invalid;
  const expected = digest(secret, 'cv-grant', payload);
  if (!timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) throw invalid;
  const result = grantSchema.safeParse(JSON.parse(Buffer.from(payload, 'base64url').toString()));
  if (!result.success || result.data.owner !== owner || result.data.expires <= Date.now()) throw invalid;
  return result.data;
}

export const mimeTypes: Record<Extension, string> = {
  pdf: 'application/pdf', doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  rtf: 'application/rtf', txt: 'text/plain'
};

export function validDocument(bytes: Buffer, extension: Extension, mime: string) {
  const acceptable = [mimeTypes[extension], 'application/octet-stream'];
  if (extension === 'rtf') acceptable.push('text/rtf');
  if (!acceptable.includes(mime)) return false;
  if (extension === 'pdf') return /^%PDF-[12]\.[0-9]/.test(bytes.toString('ascii', 0, 8));
  if (extension === 'doc') return bytes.subarray(0, 8).toString('hex') === 'd0cf11e0a1b11ae1';
  if (extension === 'docx') {
    return bytes.subarray(0, 4).toString('hex') === '504b0304' &&
      bytes.includes('[Content_Types].xml') && bytes.includes('word/document.xml') &&
      !bytes.includes('vbaProject.bin');
  }
  if (extension === 'rtf') return bytes.subarray(0, 5).toString('ascii') === '{\\rtf';
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return text.trim().length > 0 && ![...text].some(char => {
      const code = char.charCodeAt(0);
      return code < 32 && ![9, 10, 13].includes(code);
    });
  } catch { return false; }
}
