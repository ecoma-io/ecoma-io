import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import worker from '../src/index';

const OBS = {
  url: 'https://oo.test',
  org: 'default',
  stream: 'mail',
  email: 'root@example.com',
  password: 'Poc-Pass-123',
};

const handlerOk = (
  action: unknown,
): {
  fetch: (input: RequestInfo, init?: RequestInit) => Promise<Response>;
} => ({
  fetch: vi.fn(
    async (_input: RequestInfo, _init?: RequestInit): Promise<Response> =>
      Response.json(action),
  ),
});

const jsonBody = (call: unknown[] | undefined): Record<string, unknown> => {
  const rows = JSON.parse(
    (call?.[1] as RequestInit | undefined)?.body as string,
  ) as Record<string, unknown>[];
  return rows[0] as Record<string, unknown>;
};

describe('mail-sink routing', () => {
  it.each([
    ['GET /send', () => new Request('https://mail.test/send')],
    [
      'POST /inbox',
      () => new Request('https://mail.test/inbox', { method: 'POST' }),
    ],
  ])('returns 404 with guidance for %s', async (_name, makeRequest) => {
    const res = await worker.fetch(makeRequest(), {});

    expect(res.status).toBe(404);
    expect(await res.text()).toContain('POST /send and POST /deliver');
  });
});

describe('mail-sink outbound send double', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('[]', { status: 200 })),
    );
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([[{ subject: 'hello' }], [{ to: 'a@b.c' }]])(
    'returns 400 when required fields are missing: %o',
    async (mail) => {
      const res = await worker.fetch(
        new Request('https://mail.test/send', {
          method: 'POST',
          body: JSON.stringify(mail),
        }),
        { OBS },
      );

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: 'to and subject are required',
      });
    },
  );

  it('returns an id and receivedAt and logs the outbound event', async () => {
    const res = await worker.fetch(
      new Request('https://mail.test/send', {
        method: 'POST',
        body: JSON.stringify({ to: 'a@b.c', subject: 'hello', text: 'body' }),
      }),
      { OBS },
    );
    const body = await res.json<{ id: string; receivedAt: string }>();

    expect(res.status).toBe(200);
    expect(body.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(new Date(body.receivedAt).toISOString()).toBe(body.receivedAt);
    expect(console.log).toHaveBeenCalledWith(
      JSON.stringify({
        msg: 'mail-received',
        direction: 'outbound',
        to: 'a@b.c',
        subject: 'hello',
      }),
    );
  });

  it('posts one outbound row to the observability stream with basic auth', async () => {
    const res = await worker.fetch(
      new Request('https://mail.test/send', {
        method: 'POST',
        body: JSON.stringify({ to: 'a@b.c', subject: 'hello' }),
      }),
      { OBS },
    );
    const body = await res.json<{ id: string; receivedAt: string }>();
    const call = vi.mocked(globalThis.fetch).mock.calls.at(0);
    const row = jsonBody(call);

    expect(call?.[0]).toBe('https://oo.test/api/default/mail/_json');
    expect(call?.[1]?.headers).toEqual({
      authorization: `Basic ${btoa('root@example.com:Poc-Pass-123')}`,
      'content-type': 'application/json',
    });
    expect(row).toEqual({
      id: body.id,
      received_at: body.receivedAt,
      direction: 'outbound',
      from: null,
      to: 'a@b.c',
      subject: 'hello',
      text: null,
    });
  });

  it('returns 400 when the send body is not valid JSON', async () => {
    const res = await worker.fetch(
      new Request('https://mail.test/send', {
        method: 'POST',
        body: 'not json',
      }),
      { OBS },
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'request body must be valid JSON',
    });
  });

  it('drops unknown body fields from the ingested outbound row', async () => {
    const res = await worker.fetch(
      new Request('https://mail.test/send', {
        method: 'POST',
        body: JSON.stringify({
          to: 'a@b.c',
          subject: 'hello',
          text: 'body',
          injected: 'metadata',
        }),
      }),
      { OBS },
    );
    const body = await res.json<{ id: string; receivedAt: string }>();
    const row = jsonBody(vi.mocked(globalThis.fetch).mock.calls.at(0));

    expect(row).toEqual({
      id: body.id,
      received_at: body.receivedAt,
      direction: 'outbound',
      from: null,
      to: 'a@b.c',
      subject: 'hello',
      text: 'body',
    });
  });

  it('skips observability when OBS has no url and still accepts the mail', async () => {
    const res = await worker.fetch(
      new Request('https://mail.test/send', {
        method: 'POST',
        body: JSON.stringify({ to: 'a@b.c', subject: 'hello' }),
      }),
      {},
    );

    expect(res.status).toBe(200);
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});

describe('mail-sink inbound deliver double', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('[]', { status: 200 })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const deliver = (mail: unknown, env: Parameters<typeof worker.fetch>[1]) =>
    worker.fetch(
      new Request('https://mail.test/deliver', {
        method: 'POST',
        body: JSON.stringify(mail),
      }),
      env,
    );

  it.each([
    [{ to: 'a@b.c', subject: 'hi' }],
    [{ from: 'x@y.z', subject: 'hi' }],
  ])('returns 400 when required fields are missing: %o', async (mail) => {
    const res = await deliver(mail, {
      OBS,
      HANDLER: handlerOk({ action: 'accept' }),
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'from, to and subject are required',
    });
  });

  it('returns 500 when the HANDLER binding is absent', async () => {
    const res = await deliver(
      { from: 'x@y.z', to: 'a@b.c', subject: 'hi' },
      { OBS },
    );

    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'no HANDLER binding' });
  });

  it('returns 502 when the handler responds non-ok', async () => {
    const handler = {
      fetch: vi.fn(async () => new Response('boom', { status: 500 })),
    };
    const res = await deliver(
      { from: 'x@y.z', to: 'a@b.c', subject: 'hi' },
      { OBS, HANDLER: handler },
    );

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'email handler failed' });
  });

  it('returns 400 when the deliver body is not valid JSON', async () => {
    const res = await worker.fetch(
      new Request('https://mail.test/deliver', {
        method: 'POST',
        body: 'not json',
      }),
      { OBS, HANDLER: handlerOk({ action: 'accept' }) },
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: 'request body must be valid JSON',
    });
  });

  it('returns 502 when the handler fetch rejects', async () => {
    const handler = {
      fetch: vi.fn(async (): Promise<Response> => {
        throw new Error('binding down');
      }),
    };
    const res = await deliver(
      { from: 'x@y.z', to: 'a@b.c', subject: 'hi' },
      { OBS, HANDLER: handler },
    );

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'email handler failed' });
  });

  it('returns 502 when the handler responds with a non-JSON body', async () => {
    const handler = {
      fetch: vi.fn(async () => new Response('ok', { status: 200 })),
    };
    const res = await deliver(
      { from: 'x@y.z', to: 'a@b.c', subject: 'hi' },
      { OBS, HANDLER: handler },
    );

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'email handler failed' });
  });

  it('returns 502 and ingests nothing for unknown handler actions', async () => {
    const res = await deliver(
      { from: 'x@y.z', to: 'a@b.c', subject: 'hi' },
      { OBS, HANDLER: handlerOk({ action: 'bounce' }) },
    );

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      error: 'unsupported handler action: bounce',
    });
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('ingests handler actions as dispositions and echoes the action', async () => {
    const cases = [
      {
        action: { action: 'accept' },
        expected: {
          status: 'delivered',
          reject_reason: null,
          forwarded_to: null,
        },
      },
      {
        action: { action: 'reject', reason: 'bad sender' },
        expected: {
          status: 'rejected',
          reject_reason: 'bad sender',
          forwarded_to: null,
        },
      },
      {
        action: { action: 'forward', rcptTo: 'fwd@b.c' },
        expected: {
          status: 'forwarded',
          reject_reason: null,
          forwarded_to: 'fwd@b.c',
        },
      },
    ];

    for (const { action, expected } of cases) {
      const res = await deliver(
        { from: 'x@y.z', to: 'a@b.c', subject: 'hi' },
        { OBS, HANDLER: handlerOk(action) },
      );
      const body = await res.json<{ id: string; action: string }>();
      const row = jsonBody(vi.mocked(globalThis.fetch).mock.calls.at(-1));

      expect(body.action).toBe(action.action);
      expect(row).toEqual({
        id: body.id,
        received_at: row.received_at,
        direction: 'inbound',
        status: expected.status,
        reject_reason: expected.reject_reason,
        forwarded_to: expected.forwarded_to,
        from: 'x@y.z',
        to: 'a@b.c',
        subject: 'hi',
        text: null,
      });
    }
  });

  it('keeps the mail text in the ingested row when present', async () => {
    const res = await deliver(
      { from: 'x@y.z', to: 'a@b.c', subject: 'hi', text: 'content' },
      { OBS, HANDLER: handlerOk({ action: 'accept' }) },
    );
    const row = jsonBody(vi.mocked(globalThis.fetch).mock.calls[0]);

    expect(res.status).toBe(200);
    expect(row.text).toBe('content');
  });
});
