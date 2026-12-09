import { HEARTBEAT_MS } from '../shared/constants';
import type { SseEvent } from '../shared/schemas';
import { AppError, errorName, RunAbortedError } from './errors';

export interface SseSession {
  /** Queues an event. A no-op once the client has gone away. */
  send(event: SseEvent): void;
  /** Aborts when the client disconnects or a write fails. */
  readonly signal: AbortSignal;
}

export interface SseOptions {
  request: Request;
  waitUntil(promise: Promise<unknown>): void;
  run: (session: SseSession) => Promise<void>;
  heartbeatMs?: number;
}

export function formatSse(event: SseEvent): string {
  return `event: ${event.event}\ndata: ${JSON.stringify(event.data)}\n\n`;
}

/**
 * Returns the streaming Response immediately and runs `run` in the background. The heartbeat
 * timer is always cleared and the writer always closed, whatever happens.
 */
export function createSseResponse(options: SseOptions): Response {
  const { readable, writable } = new TransformStream<Uint8Array, Uint8Array>();
  const writer = writable.getWriter();
  const encoder = new TextEncoder();
  const clientGone = new AbortController();
  let closed = false;
  let chain: Promise<void> = Promise.resolve();

  const markGone = (): void => {
    closed = true;
    if (!clientGone.signal.aborted) clientGone.abort();
  };
  const enqueue = (chunk: string): void => {
    if (closed) return;
    chain = chain.then(async () => {
      if (closed) return;
      try {
        await writer.write(encoder.encode(chunk));
      } catch {
        markGone();
      }
    });
  };

  if (options.request.signal.aborted) markGone();
  else options.request.signal.addEventListener('abort', markGone, { once: true });

  const session: SseSession = {
    send: (event) => enqueue(formatSse(event)),
    signal: clientGone.signal,
  };

  const heartbeat = setInterval(() => enqueue(': ping\n\n'), options.heartbeatMs ?? HEARTBEAT_MS);

  const job = (async (): Promise<void> => {
    try {
      await options.run(session);
    } catch (err) {
      if (err instanceof RunAbortedError || clientGone.signal.aborted) {
        console.log(JSON.stringify({ event: 'run_aborted' }));
      } else {
        const app = err instanceof AppError ? err : null;
        if (!app) console.error(JSON.stringify({ event: 'run_failed', name: errorName(err) }));
        session.send({
          event: 'error',
          data: {
            code: app?.code ?? 'INTERNAL_ERROR',
            message: app?.message ?? 'Something went wrong on our side. Please retry.',
            retryable: app?.retryable ?? true,
          },
        });
      }
    } finally {
      clearInterval(heartbeat);
      try {
        await chain;
        closed = true;
        await writer.close();
      } catch {
        // The client is already gone; nothing left to flush.
      }
    }
  })();
  options.waitUntil(job);

  return new Response(readable, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
