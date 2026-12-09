import { describe, expect, it } from 'vitest';

import { ensurePersistentRoleSql } from '../src/db-admin-sql';
import {
  cfOnlyMiddlewareLabels,
  o2RouterLabels,
  traefikCommandArgs,
} from '../src/traefik';

describe('traefik configuration', () => {
  it('enables the docker provider restricted to the data plane network', () => {
    expect(
      traefikCommandArgs({ dockerNetwork: 'ecoma-staging-data-plane' }),
    ).toEqual([
      '--providers.docker=true',
      '--providers.docker.exposedByDefault=false',
      '--providers.docker.network=ecoma-staging-data-plane',
      '--entrypoints.web.address=:80',
    ]);
  });

  it('restricts ingress to the Cloudflare IP ranges through one shared middleware', () => {
    expect(cfOnlyMiddlewareLabels(['1.2.3.4/24', '5.6.7.8/32'])).toEqual({
      'traefik.http.middlewares.cf-only.ipallowlist.sourcerange':
        '1.2.3.4/24,5.6.7.8/32',
    });
  });

  it('routes the O2 dashboard host through the cf-only middleware', () => {
    expect(o2RouterLabels('o2.staging.example.com')).toEqual({
      'traefik.enable': 'true',
      'traefik.http.routers.o2.rule': 'Host(`o2.staging.example.com`)',
      'traefik.http.routers.o2.entrypoints': 'web',
      'traefik.http.routers.o2.middlewares': 'cf-only@docker',
      'traefik.http.services.o2.loadbalancer.server.port': '5080',
    });
  });
});

describe('persistent role sql', () => {
  it('creates the role idempotently, rotates the password and pins the search path', () => {
    const sql = ensurePersistentRoleSql({
      role: 'staging_rw',
      schema: 'staging',
      passwordLiteral: "'s3cret'",
    });

    expect(sql).toContain(
      "IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'staging_rw')",
    );
    expect(sql).toContain('CREATE ROLE "staging_rw" LOGIN;');
    expect(sql).toContain(
      `ALTER ROLE "staging_rw" WITH LOGIN PASSWORD 's3cret';`,
    );
    expect(sql).toContain(
      'ALTER ROLE "staging_rw" SET search_path TO "staging", public;',
    );
    expect(sql).toContain('GRANT USAGE ON SCHEMA public TO "staging_rw";');
    expect(sql.startsWith('DO $do$')).toBe(true);
  });
});
