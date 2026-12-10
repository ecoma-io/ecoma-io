import { describe, expect, it } from 'vitest';

import { deploymentSlug } from '@workspace/deployment-id';

import { readLocalConfig } from '../src/config';
import { renderIngressConfig } from '../src/ingress';
import { worktreeRootFrom } from '../src/paths';
import { pickLocalPorts } from '../src/ports';
import { appSocketPort, renderWorkerdConfig } from '../src/workerd';

describe('worktree root resolution', () => {
  it('resolves the worktree root four levels above a program file directory', () => {
    expect(worktreeRootFrom('/wt/iac/programs/local/src')).toBe('/wt');
    expect(worktreeRootFrom('/wt/iac/programs/local/scripts')).toBe('/wt');
  });
});

describe('local port allocation', () => {
  it('derives a stable, distinct 3-port block per schema', () => {
    const a = pickLocalPorts('local_abc');
    const b = pickLocalPorts('local_def');

    expect(a).toEqual({
      o2: expect.any(Number),
      ingressHttp: expect.any(Number),
      ingressHttps: expect.any(Number),
    });
    expect(a.o2).toBe(a.ingressHttp - 1);
    expect(a.ingressHttp).toBe(a.ingressHttps - 1);
    expect(a).toEqual(pickLocalPorts('local_abc'));
    expect(a.o2).not.toBe(b.o2);
    expect(a.o2).toBeGreaterThanOrEqual(10_001);
    expect(a.ingressHttps).toBeLessThan(10_000 + 300 * 10);
  });
});

describe('app socket ports', () => {
  it('assigns sequential in-container ports clear of the ingress listeners', () => {
    expect(appSocketPort(0)).toBe(8100);
    expect(appSocketPort(4)).toBe(8104);
  });
});

describe('ingress config rendering', () => {
  it('renders TLS and plain listeners routing each app host to its workerd socket', () => {
    const yaml = renderIngressConfig({
      hosts: [
        { host: 'home-site-slug1.fbi.com', upstreamAddr: '127.0.0.1:8080' },
        { host: 'id-site-slug1.fbi.com', upstreamAddr: '127.0.0.1:8081' },
      ],
      certDir: '/etc/ecoma/ingress/tls',
      httpPort: 8080,
      httpsPort: 8443,
      upstreamTimeoutMs: 5000,
    });

    expect(yaml).toMatch(
      /- name: https\n {4}addr: 0\.0\.0\.0:8443\n {4}tls: true/u,
    );
    expect(yaml).toMatch(
      /- name: http\n {4}addr: 0\.0\.0\.0:8080\n {4}tls: false/u,
    );
    expect(yaml).toContain('cert: /etc/ecoma/ingress/tls/fbi.com.crt');
    expect(yaml).toContain('key: /etc/ecoma/ingress/tls/fbi.com.key');
    expect(yaml).toContain('host: "home-site-slug1.fbi.com"');
    expect(yaml).toContain('host: "id-site-slug1.fbi.com"');
    expect(yaml.indexOf('home-site-slug1')).toBeLessThan(
      yaml.indexOf('id-site-slug1'),
    );
    expect(yaml).toContain('addr: "127.0.0.1:8080"');
    expect(yaml).toContain('addr: "127.0.0.1:8081"');
  });
});

describe('workerd config rendering', () => {
  const baseInput = {
    dbUrl: 'postgres://local_x:pw@127.0.0.1:6432/ecoma',
    dbUser: 'local_x',
    dbPassword: 'pw',
    dbDatabase: 'ecoma',
    dbHost: '127.0.0.1',
    dbPort: 6432,
    o2Url: 'http://127.0.0.1:5080',
    o2Password: 'secret',
  };

  it('rejects an empty app list', () => {
    expect(() => renderWorkerdConfig({ apps: [], ...baseInput })).toThrow(
      /at least one web app/u,
    );
  });

  it('renders one assets-fronted socket and worker per app with db and obs bindings', () => {
    const capnp = renderWorkerdConfig({
      apps: [
        {
          name: 'home-site',
          embedPrefix: '../apps/webs/home-site/.output/server',
          modules: ['index.mjs', 'chunks/nitro/nitro.mjs'],
          assetsPath: '/opt/app/apps/webs/home-site/.output/public',
          obsStream: 'home-site',
        },
        {
          name: 'id-site',
          embedPrefix: '../apps/webs/id-site/.output/server',
          modules: ['index.mjs'],
          assetsPath: '/opt/app/apps/webs/id-site/.output/public',
          obsStream: 'id-site',
        },
      ],
      ...baseInput,
    });

    expect(capnp).toContain(
      '(name = "home-site", address = "0.0.0.0:8100", http = (), service = "home-site"),',
    );
    expect(capnp).toContain(
      '(name = "id-site", address = "0.0.0.0:8101", http = (), service = "id-site"),',
    );
    expect(capnp).toContain(
      'assets = (path = "/opt/app/apps/webs/home-site/.output/public", userWorker = (name = "web-home-site"))',
    );
    expect(capnp).toContain(
      'esModule = embed "../apps/webs/home-site/.output/server/index.mjs"',
    );
    expect(capnp).toContain(
      'esModule = embed "../apps/webs/home-site/.output/server/chunks/nitro/nitro.mjs"',
    );
    expect(capnp).toContain('compatibilityDate = "2026-11-01"');
    expect(capnp).not.toContain('compatibilityFlags');
    expect(capnp).toContain('postgres://local_x:pw@127.0.0.1:6432/ecoma');
    expect(capnp).toContain('pooling\\":\\"transaction');
    expect(capnp).toContain('http://127.0.0.1:5080');
    expect(capnp).toContain('\\"stream\\":\\"home-site\\"');
    expect(capnp).toContain('password\\":\\"secret');
    expect(capnp).toContain('globalOutbound = "localNetwork",');
    expect(capnp).toContain(
      '(name = "localNetwork", network = (allow = ["local", "private"]))',
    );
    expect(capnp).not.toContain('preview-infra');
  });

  it('escapes capnp text inside json bindings', () => {
    const capnp = renderWorkerdConfig({
      apps: [
        {
          name: 'app',
          embedPrefix: '../apps/app/.output/server',
          modules: ['index.mjs'],
          assetsPath: '/opt/app/apps/app/.output/public',
          obsStream: 'app',
        },
      ],
      ...baseInput,
      dbPassword: 'pw"with\\quotes',
      o2Password: 'o2"pass\\word',
    });

    expect(capnp).toContain('pw\\\\\\"with\\\\\\\\quotes');
    expect(capnp).toContain('o2\\\\\\"pass\\\\\\\\word');
    expect(capnp).not.toContain('pw"with');
    expect(capnp).not.toContain('o2"pass');
  });

  const capnpUnescape = (value: string): string =>
    value
      .replaceAll('\\x00', '\0')
      .replaceAll('\\n', '\n')
      .replaceAll('\\r', '\r')
      .replaceAll('\\t', '\t')
      .replaceAll('\\"', '"')
      .replaceAll('\\\\', '\\');

  const obsBindingJson = (capnp: string): string => {
    const [, json] =
      /\(name = "OBS", json = "((?:[^"\\]|\\.)*)"\)/u.exec(capnp) ?? [];
    if (json === undefined) throw new Error('OBS binding missing');
    return capnpUnescape(json);
  };

  it('escapes control characters in capnp text fields', () => {
    const capnp = renderWorkerdConfig({
      apps: [
        {
          name: 'app',
          embedPrefix: '../apps/app/.output/server',
          modules: ['index.mjs'],
          assetsPath: '/opt/app/new\nline\ttab\0nul',
          obsStream: 'app',
        },
      ],
      ...baseInput,
    });

    expect(capnp).toContain('/opt/app/new\\nline\\ttab\\x00nul');
    expect(capnp).not.toContain('/opt/app/new\nline');
  });

  it('writes the obs stream name once so it reaches the binding json unchanged', () => {
    const stream = 'app\\x"y';
    const capnp = renderWorkerdConfig({
      apps: [
        {
          name: 'app',
          embedPrefix: '../apps/app/.output/server',
          modules: ['index.mjs'],
          assetsPath: '/opt/app/apps/app/.output/public',
          obsStream: stream,
        },
      ],
      ...baseInput,
    });

    expect(obsBindingJson(capnp)).toContain(
      `"stream":${JSON.stringify(stream)}`,
    );
  });
});

describe('local config reading', () => {
  it('derives schema and role from the worktree path with dev defaults', () => {
    const cfg = readLocalConfig('/wt/a', {});

    expect(cfg.schema).toMatch(/^local_/);
    expect(cfg.role).toBe(cfg.schema);
    expect(cfg.pgDatabase).toBe('ecoma');
    expect(cfg.superuserPassword).toBe('Postgres#Local1');
    const slug = deploymentSlug(cfg.schema);
    expect(cfg.previewImage).toBe(`ecoma-preview:${slug}`);
  });

  it('overrides the preview image and secrets from env', () => {
    const cfg = readLocalConfig('/wt/a', {
      ECOMA_LOCAL_PREVIEW_IMAGE: 'ecoma-preview:pr-7',
      ECOMA_LOCAL_PG_DATABASE: 'mydb',
      ECOMA_LOCAL_ROLE_PASSWORD: 'pw',
    });

    expect(cfg.previewImage).toBe('ecoma-preview:pr-7');
    expect(cfg.pgDatabase).toBe('mydb');
    expect(cfg.rolePassword).toBe('pw');
  });
});
