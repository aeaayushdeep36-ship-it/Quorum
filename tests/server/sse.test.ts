import { describe, expect, it } from 'vitest';
import { RunAbortedError } from '../../server/errors';
import { createSseResponse, formatSse } from '../../server/sse';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function start(
  run: Parameters<typeof createSseResponse>[0]['run'],
  request = new Request('https://x.test/'),
) {
  const pending: Promise<unknown>[] = [];
  const response = createSseResponse({
    request,
    waitUntil: (p) => void pending.push(p),
    heartbeatMs: 10,
    run,
  });
  return { response, done: () => Promise.all(pending) };
}

describe('createSseResponse', () => {
  it('formats events per the SSE protocol', () => {
    expect(formatSse({ event: 'error', data: { code: 'X', message: 'm', retryable: false } })).toBe(
      'event: error\ndata: {"code":"X","message":"m","retryable":false}\n\n',
    );
  });

  it('sends headers immediately, heartbeats while idle, and closes after the run', async () => {
    const { response, done } = start(async (s) => {
      s.send({ event: 'agent_start', data: { agent: 'mastermind', round: 0, label: 'go' } });
      await sleep(60);
    });
    expect(response.headers.get('Content-Type')).toContain('text/event-stream');
    expect(response.headers.get('Cache-Control')).toBe('no-store, no-transform');
    const text = await response.text();
    await done();
    expect(text).toContain('event: agent_start');
    expect(text).toContain(': ping');
    expect(text.indexOf('event: agent_start')).toBeLessThan(text.indexOf(': ping'));
  });

  it('turns a thrown domain error into an error event', async () => {
    const { response, done } = start(async () => {
      throw Object.assign(new Error('x'), {});
    });
    const text = await response.text();
    await done();
    expect(text).toContain('event: error');
    expect(text).toContain('INTERNAL_ERROR');
    expect(text).not.toContain('"x"');
  });

  it('stays silent when the run was aborted', async () => {
    const { response, done } = start(async () => {
      throw new RunAbortedError();
    });
    expect(await response.text()).not.toContain('event: error');
    await done();
  });

  it('aborts the run signal when the client disconnects and stops writing', async () => {
    const controller = new AbortController();
    let sawAbort = false;
    const { response, done } = start(
      async (s) => {
        s.signal.addEventListener('abort', () => {
          sawAbort = true;
        });
        await sleep(30);
        s.send({ event: 'agent_start', data: { agent: 'workhorse', round: 1, label: 'late' } });
        await sleep(30);
      },
      new Request('https://x.test/', { signal: controller.signal }),
    );
    controller.abort();
    await response.body?.cancel().catch(() => undefined);
    await done();
    expect(sawAbort).toBe(true);
  });
});
