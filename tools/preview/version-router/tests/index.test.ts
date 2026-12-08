import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import worker from '../src/index';

const OBS = {
  url: 'https://oo.test',
  org: 'default',
  stream: 'router',
  email: 'root@example.com',
  password: 'Poc-Pass-123',
};

const makeEnv = (overrides: Record<string, unknown> = {}) => ({
  X_OLD: {
    fetch: vi.fn(
      async (_req: Request): Promise<Response> => new Response('x-old'),
    ),
  },
  X_NEW: {
    fetch: vi.fn(
      async (_req: Request): Promise<Response> => new Response('x-new'),
    ),
  },
  Y_OLD: {
    fetch: vi.fn(
      async (_req: Request): Promise<Response> => new Response('y-old'),
    ),
  },
  Y_NEW: {
    fetch: vi.fn(
      async (_req: Request): Promise<Response> => new Response('y-new'),
    ),
  },
  OBS,
  ...overrides,
});

type WorkerEnv = ReturnType<typeof makeEnv>;

const runRequest = async (
  path: string,
  init: RequestInit = {},
  overrides: Record<string, unknown> = {},
): Promise<{ res: Response; env: WorkerEnv }> => {
  const env = makeEnv(overrides);
  const waits: Promise<unknown>[] = [];
  const res = await worker.fetch(
    new Request(`https://edge.test${path}`, init),
    env,
    {
      waitUntil: (promise: Promise<unknown>) => {
        waits.push(promise);
      },
    },
  );
  await Promise.all(waits);
  return { res, env };
};

const ingestedRow = (): Record<string, unknown> => {
  const call = vi.mocked(globalThis.fetch).mock.calls.at(0);
  const rows = JSON.parse(call?.[1]?.body as string) as Record<
    string,
    unknown
  >[];
  return rows[0] as Record<string, unknown>;
};

describe('version-router dependency selection', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('[]', { status: 200 })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns 404 for paths outside /x and /y', async () => {
    const { res } = await runRequest('/z/notes');

    expect(res.status).toBe(404);
    expect(await res.text()).toContain('use /x/... or /y/...');
  });

  it('routes /x to the X_NEW binding by default and leaves the others untouched', async () => {
    const { res, env } = await runRequest('/x/notes');

    expect(await res.text()).toBe('x-new');
    expect(env.X_NEW.fetch).toHaveBeenCalledTimes(1);
    expect(env.X_OLD.fetch).not.toHaveBeenCalled();
    expect(env.Y_OLD.fetch).not.toHaveBeenCalled();
    expect(env.Y_NEW.fetch).not.toHaveBeenCalled();
  });

  it('routes /y to the Y_NEW binding by default', async () => {
    const { res, env } = await runRequest('/y/profiles');

    expect(await res.text()).toBe('y-new');
    expect(env.Y_NEW.fetch).toHaveBeenCalledTimes(1);
  });

  it('honors the x-be-version old header for /x', async () => {
    const { res, env } = await runRequest('/x/notes', {
      headers: { 'x-be-version': 'old' },
    });

    expect(await res.text()).toBe('x-old');
    expect(env.X_OLD.fetch).toHaveBeenCalledTimes(1);
    expect(env.X_NEW.fetch).not.toHaveBeenCalled();
  });

  it('honors the x-be-version new header for /y', async () => {
    const { res, env } = await runRequest('/y/profiles', {
      headers: { 'x-be-version': 'new' },
    });

    expect(await res.text()).toBe('y-new');
    expect(env.Y_NEW.fetch).toHaveBeenCalledTimes(1);
  });
});

describe('version-router request forwarding', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('[]', { status: 200 })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('forwards method, body, path suffix and query string to the upstream', async () => {
    const { res, env } = await runRequest('/x/notes/3?full=1', {
      method: 'POST',
      headers: { 'content-type': 'text/plain' },
      body: 'hello',
    });
    const upstreamRequest = env.X_NEW.fetch.mock.calls[0]?.[0];

    expect(await res.text()).toBe('x-new');
    expect(upstreamRequest?.url).toBe('http://be/notes/3?full=1');
    expect(upstreamRequest?.method).toBe('POST');
    expect(upstreamRequest?.headers.get('content-type')).toBe('text/plain');
    expect(upstreamRequest ? await upstreamRequest.text() : undefined).toBe(
      'hello',
    );
  });
});

describe('version-router response decoration', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('[]', { status: 200 })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it.each([
    ['/x/notes', {}, 'x-new', 'new'],
    ['/x/notes', { headers: { 'x-be-version': 'old' } }, 'x-old', 'old'],
    ['/x/notes', { headers: { 'x-be-version': 'OLD' } }, 'x-old', 'old'],
    ['/y/profiles', {}, 'y-new', 'new'],
    ['/y/profiles', { headers: { 'x-be-version': 'old' } }, 'y-old', 'old'],
    ['/y/profiles', { headers: { 'x-be-version': 'NEW' } }, 'y-new', 'new'],
  ] as const)(
    'marks %s %o as served by %s with version %s',
    async (path, init, servedBy, version) => {
      const { res } = await runRequest(path, init);

      expect(res.status).toBe(200);
      expect(res.headers.get('x-served-by')).toBe(servedBy);
      expect(res.headers.get('x-be-version')).toBe(version);
    },
  );
});

describe('version-router observability events', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('[]', { status: 200 })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('emits one event per request with the routing facts', async () => {
    await runRequest('/x/notes', {
      headers: { 'x-fe-version': 'v2' },
    });
    const row = ingestedRow();

    expect(row).toMatchObject({
      dep: 'x',
      served_by: 'x-new',
      fe_version: 'v2',
      forced: false,
      path: '/x/notes',
      status: 200,
    });
    expect(typeof row.ms).toBe('number');
  });

  it('reports forced true and unknown fe_version when headers are absent', async () => {
    await runRequest('/y/profiles', {
      headers: { 'x-be-version': 'old' },
    });

    expect(ingestedRow()).toMatchObject({
      dep: 'y',
      served_by: 'y-old',
      fe_version: 'unknown',
      forced: true,
    });
  });

  it('treats a mixed-case forced version header as forced', async () => {
    await runRequest('/x/notes', {
      headers: { 'x-be-version': 'Old' },
    });

    expect(ingestedRow()).toMatchObject({
      dep: 'x',
      served_by: 'x-old',
      forced: true,
    });
  });

  it('still serves the response when observability ingestion fails', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (): Promise<Response> => {
        throw new Error('oo down');
      }),
    );

    const { res } = await runRequest('/x/notes');

    expect(res.status).toBe(200);
    expect(await res.text()).toBe('x-new');
  });

  it('skips observability when OBS has no url and still serves', async () => {
    const { res } = await runRequest(
      '/x/notes',
      {},
      {
        OBS: { ...OBS, url: '' },
      },
    );

    expect(await res.text()).toBe('x-new');
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });

  it('serves requests when the OBS binding is absent', async () => {
    const { res } = await runRequest('/x/notes', {}, { OBS: undefined });

    expect(await res.text()).toBe('x-new');
    expect(globalThis.fetch).not.toHaveBeenCalled();
  });
});
