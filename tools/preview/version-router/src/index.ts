interface Fetcher {
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
}

interface Observability {
  url: string;
  org: string;
  stream: string;
  email: string;
  password: string;
}

interface Env {
  X_OLD: Fetcher;
  X_NEW: Fetcher;
  Y_OLD: Fetcher;
  Y_NEW: Fetcher;
  OBS?: Observability;
}

interface ExecutionCtx {
  waitUntil: (promise: Promise<unknown>) => void;
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionCtx): Promise<Response> {
    const started = Date.now();
    const url = new URL(req.url);
    const [, dep, ...rest] = url.pathname.split('/');
    const depKey = dep === 'x' ? 'X' : dep === 'y' ? 'Y' : null;
    if (!depKey)
      return new Response('unknown dependency: use /x/... or /y/...', {
        status: 404,
      });
    const forced = req.headers.get('x-be-version')?.toLowerCase();
    const version = forced === 'old' ? 'OLD' : 'NEW';
    const upstream = env[`${depKey}_${version}`];
    const upstreamPath = '/' + rest.join('/') + url.search;
    const res = await upstream.fetch(
      new Request(`http://be${upstreamPath}`, req),
    );
    const servedBy = `${depKey.toLowerCase()}-${version.toLowerCase()}`;
    const headers = new Headers(res.headers);
    headers.set('x-served-by', servedBy);
    headers.set('x-be-version', version.toLowerCase());
    ctx.waitUntil(
      observe(env, {
        dep: depKey.toLowerCase(),
        served_by: servedBy,
        fe_version: req.headers.get('x-fe-version') ?? 'unknown',
        forced: forced === 'old' || forced === 'new',
        path: url.pathname,
        status: res.status,
        ms: Date.now() - started,
      }),
    );
    return new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
  },
};

function observe(env: Env, event: Record<string, unknown>): Promise<unknown> {
  const obs = env.OBS;
  if (!obs?.url) return Promise.resolve();
  const auth = 'Basic ' + btoa(`${obs.email}:${obs.password}`);
  return fetch(`${obs.url}/api/${obs.org}/${obs.stream}/_json`, {
    method: 'POST',
    headers: { authorization: auth, 'content-type': 'application/json' },
    body: JSON.stringify([event]),
  }).catch(() => undefined);
}
