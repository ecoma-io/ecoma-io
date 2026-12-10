import { Config, Output, getStack } from '@pulumi/pulumi';

import {
  envRole,
  isPersistentEnv,
  type PersistentEnv,
} from '@workspace/deployment-id';

export interface HyperdriveOrigin {
  host: string;
  port: number;
  database: string;
  user: string;
  password: Output<string>;
}

export interface PlatformImages {
  pg: string;
  pgbouncer: string;
  o2: string;
  traefik: string;
}

export interface PlatformConfig {
  env: PersistentEnv;
  domain: string;
  cfAccountId: string;
  cfApiToken: Output<string>;
  vpsHost: string;
  vpsIp: string;
  cfIpRanges: string[];
  managedTransformHeaders: string[];
  hyperdriveOrigin: HyperdriveOrigin;
  images: PlatformImages;
  pgCertDir: string;
  o2RootUserEmail: string;
  o2RootUserPassword: Output<string>;
  pgSuperuserPassword: Output<string>;
}

const PG_DEFAULT_PORT = 5432;

export const readPlatformConfig = (
  stack: string = getStack(),
): PlatformConfig => {
  if (!isPersistentEnv(stack)) {
    throw new Error(`stack must be staging or prod, got ${stack}`);
  }
  const config = new Config();
  const domain = config.require('domain');
  return {
    env: stack,
    domain,
    cfAccountId: config.require('cfAccountId'),
    cfApiToken: config.requireSecret('cfApiToken'),
    vpsHost: config.require('vpsHost'),
    vpsIp: config.require('vpsIp'),
    cfIpRanges: config.require('cfIpRanges').split(','),
    managedTransformHeaders:
      config.get('managedTransformHeaders')?.split(',') ?? [],
    hyperdriveOrigin: {
      host: `pg.${domain}`,
      port: config.getNumber('hyperdrivePort') ?? PG_DEFAULT_PORT,
      database: config.require('pgDatabase'),
      user: envRole(stack),
      password: config.requireSecret('hyperdrivePassword'),
    },
    images: {
      pg:
        config.get('pgImage') ?? 'ghcr.io/ecoma-io/postgresql:pg18.7-ts2.32.2',
      pgbouncer: config.require('pgbouncerImage'),
      o2: config.get('o2Image') ?? 'openobserve/openobserve:latest',
      traefik: config.get('traefikImage') ?? 'traefik:v3.5',
    },
    pgCertDir: config.require('pgCertDir'),
    o2RootUserEmail: config.get('o2RootUserEmail') ?? 'root@example.com',
    o2RootUserPassword: config.requireSecret('o2RootUserPassword'),
    pgSuperuserPassword: config.requireSecret('pgSuperuserPassword'),
  };
};
