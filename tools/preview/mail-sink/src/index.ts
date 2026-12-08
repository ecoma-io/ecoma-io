interface Observability {
  url: string;
  org: string;
  stream: string;
  email: string;
  password: string;
}

interface Env {
  OBS?: Observability;
  HANDLER?: {
    fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>;
  };
}

interface MailRecord {
  from?: string;
  to?: string;
  subject?: string;
  text?: string;
}

interface HandlerAction {
  action: 'accept' | 'forward' | 'reject';
  rcptTo?: string;
  reason?: string;
}

const HANDLER_ACTIONS = ['accept', 'forward', 'reject'] as const;

const invalidBody = (): Response =>
  Response.json({ error: 'request body must be valid JSON' }, { status: 400 });

async function readJson<T>(req: Request): Promise<T | null> {
  try {
    return await req.json<T>();
  } catch {
    return null;
  }
}

async function ingest(env: Env, row: Record<string, unknown>): Promise<void> {
  const obs = env.OBS;
  if (!obs?.url) return;
  const auth = 'Basic ' + btoa(`${obs.email}:${obs.password}`);
  await fetch(`${obs.url}/api/${obs.org}/${obs.stream}/_json`, {
    method: 'POST',
    headers: { authorization: auth, 'content-type': 'application/json' },
    body: JSON.stringify([row]),
  }).catch(() => undefined);
}

async function send(req: Request, env: Env): Promise<Response> {
  const mail = await readJson<MailRecord>(req);
  if (!mail) return invalidBody();
  if (!mail.to || !mail.subject) {
    return Response.json(
      { error: 'to and subject are required' },
      { status: 400 },
    );
  }
  const id = crypto.randomUUID();
  const receivedAt = new Date().toISOString();
  console.log(
    JSON.stringify({
      msg: 'mail-received',
      direction: 'outbound',
      to: mail.to,
      subject: mail.subject,
    }),
  );
  await ingest(env, {
    id,
    received_at: receivedAt,
    direction: 'outbound',
    from: mail.from ?? null,
    to: mail.to,
    subject: mail.subject,
    text: mail.text ?? null,
  });
  return Response.json({ id, receivedAt });
}

async function deliver(req: Request, env: Env): Promise<Response> {
  const mail = await readJson<MailRecord>(req);
  if (!mail) return invalidBody();
  if (!mail.from || !mail.to || !mail.subject) {
    return Response.json(
      { error: 'from, to and subject are required' },
      { status: 400 },
    );
  }
  const handler = env.HANDLER;
  if (!handler)
    return Response.json({ error: 'no HANDLER binding' }, { status: 500 });
  let action: HandlerAction;
  try {
    const res = await handler.fetch('https://backend-x-new/inbound-email', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(mail),
    });
    if (!res.ok)
      return Response.json({ error: 'email handler failed' }, { status: 502 });
    action = await res.json<HandlerAction>();
  } catch {
    return Response.json({ error: 'email handler failed' }, { status: 502 });
  }
  if (!HANDLER_ACTIONS.includes(action.action)) {
    return Response.json(
      { error: `unsupported handler action: ${action.action}` },
      { status: 502 },
    );
  }
  const status =
    action.action === 'reject'
      ? 'rejected'
      : action.action === 'forward'
        ? 'forwarded'
        : 'delivered';
  const id = crypto.randomUUID();
  await ingest(env, {
    id,
    received_at: new Date().toISOString(),
    direction: 'inbound',
    status,
    reject_reason: action.reason ?? null,
    forwarded_to: action.rcptTo ?? null,
    from: mail.from,
    to: mail.to,
    subject: mail.subject,
    text: mail.text ?? null,
  });
  return Response.json({ id, action: action.action });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method !== 'POST') {
      return new Response('mail gateway accepts POST /send and POST /deliver', {
        status: 404,
      });
    }
    if (url.pathname === '/send') return await send(req, env);
    if (url.pathname === '/deliver') return await deliver(req, env);
    return new Response('mail gateway accepts POST /send and POST /deliver', {
      status: 404,
    });
  },
};
