import { describe, expect, it, vi } from 'vitest';

const configValues: Record<string, string> = vi.hoisted(() => ({
  domain: 'example.com',
  vpsHost: 'staging-vps',
  networkName: 'ecoma-staging-data-plane',
  pgContainerName: 'ecoma-staging-pg',
  pgDatabase: 'ecoma',
  appImage: 'ghcr.io/ecoma-io/app:pr-42',
}));

vi.mock('@pulumi/pulumi', () => ({
  getStack: () => 'pr-42',
  Config: class {
    require(key: string): string {
      const value = configValues[key];
      if (value === undefined) {
        throw new Error(`missing required config ${key}`);
      }
      return value;
    }
    get(key: string): string | undefined {
      return configValues[key];
    }
    getNumber(): number | undefined {
      return undefined;
    }
    requireSecret(key: string): string {
      return this.require(key);
    }
  },
}));

import { readPreviewConfig } from '../src/config';
import { previewRouterLabels } from '../src/traefik';

describe('preview router labels', () => {
  it('routes the pr host through the cf-only middleware on port 80', () => {
    expect(
      previewRouterLabels({
        routerName: 'pr-42',
        host: 'pr-42.preview.stg.example.com',
        port: 8080,
      }),
    ).toEqual({
      'traefik.enable': 'true',
      'traefik.http.routers.pr-42.rule':
        'Host(`pr-42.preview.stg.example.com`)',
      'traefik.http.routers.pr-42.entrypoints': 'web',
      'traefik.http.routers.pr-42.middlewares': 'cf-only@docker',
      'traefik.http.services.pr-42.loadbalancer.server.port': '8080',
    });
  });
});

describe('preview stack parsing', () => {
  it('derives schema, role and host from a pr-<number> stack with injected config', () => {
    const cfg = readPreviewConfig('pr-42');

    expect(cfg.pr).toBe(42);
    expect(cfg.schema).toBe('pr_42');
    expect(cfg.role).toBe('pr_42_rw');
    expect(cfg.host).toBe('pr-42.preview.example.com');
    expect(cfg.networkName).toBe('ecoma-staging-data-plane');
  });

  it('rejects stacks that are not pr-<number>', () => {
    expect(() => readPreviewConfig('staging')).toThrow(/pr-<number>/);
    expect(() => readPreviewConfig('pr-x')).toThrow(/pr-<number>/);
  });
});
