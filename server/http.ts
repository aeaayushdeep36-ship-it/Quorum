import type { z } from 'zod';
import { MAX_BODY_BYTES } from '../shared/constants';
import { PayloadTooLargeError, UnsupportedMediaTypeError, ValidationError } from './errors';

export function jsonResponse(data: unknown, status = 200, headers?: HeadersInit): Response {
  const h = new Headers(headers);
  h.set('Content-Type', 'application/json; charset=utf-8');
  return new Response(JSON.stringify(data), { status, headers: h });
}

export function noContent(): Response {
  return new Response(null, { status: 204 });
}

const JSON_TYPE = /^application\/json\s*(;.*)?$/i;

export function isJsonContentType(request: Request): boolean {
  return JSON_TYPE.test(request.headers.get('Content-Type') ?? '');
}

/** True when the request declares or implies a body. */
export function hasBody(request: Request): boolean {
  const len = request.headers.get('Content-Length');
  if (len !== null) return Number(len) > 0;
  return request.headers.has('Transfer-Encoding');
}

/** Rejects oversized bodies from the declared length before anything is read. */
export function assertDeclaredSize(request: Request): void {
  const len = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(len) && len > MAX_BODY_BYTES) throw new PayloadTooLargeError();
}

/** Reads a JSON body with a hard byte cap (also covers chunked bodies with no length). */
export async function readJsonBody(request: Request): Promise<unknown> {
  if (!isJsonContentType(request)) throw new UnsupportedMediaTypeError();
  assertDeclaredSize(request);
  if (!request.body) throw new ValidationError('A JSON body is required.');

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new PayloadTooLargeError();
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new ValidationError('The request body is not valid JSON.');
  }
}

/** Parses with a Zod schema. Error messages list field paths only, never submitted values. */
export function parseWith<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const fields = [...new Set(result.error.issues.map((i) => i.path.join('.') || '(body)'))];
  throw new ValidationError(`Please check these fields: ${fields.join(', ')}.`, fields);
}
