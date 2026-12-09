import * as docker from '@pulumi/docker';
import * as pulumi from '@pulumi/pulumi';

import {
  renderPgbouncerIni,
  renderPgbouncerUserlist,
  type PersistentEnv,
} from '@workspace/deployment-id';

import type { PlatformImages } from './config';
import {
  cfOnlyMiddlewareLabels,
  o2RouterLabels,
  traefikCommandArgs,
} from './traefik';

export interface VpsInputs {
  provider: docker.Provider;
  env: PersistentEnv;
  domain: string;
  cfIpRanges: string[];
  images: PlatformImages;
  pgDatabase: string;
  pgSuperuserPassword: pulumi.Output<string>;
  pgCertDir: string;
  o2RootUserEmail: string;
  o2RootUserPassword: pulumi.Output<string>;
}

export interface VpsOutputs {
  network: docker.Network;
  postgres: docker.Container;
  pgbouncer?: docker.Container;
  o2: docker.Container;
  traefik: docker.Container;
  pgContainerName: string;
}

const PG_CERT_CONTAINER_DIR = '/etc/ecoma/pg/tls';
const PGBOUNCER_INI_CONTAINER_PATH = '/etc/pgbouncer/pgbouncer.ini';
const O2_PORT = 5080;

const toDockerLabels = (labels: Record<string, string>) =>
  Object.entries(labels).map(([label, value]) => ({ label, value }));

export const deployVps = (input: VpsInputs): VpsOutputs => {
  const name = (part: string) => `ecoma-${input.env}-${part}`;
  const network = new docker.Network(
    'data-plane',
    { name: name('data-plane') },
    { provider: input.provider, protect: true },
  );

  const attach = (aliases: string[]) => [{ name: network.name, aliases }];

  const traefik = new docker.Container(
    'traefik',
    {
      name: name('traefik'),
      image: input.images.traefik,
      restart: 'unless-stopped',
      command: traefikCommandArgs({ dockerNetwork: name('data-plane') }),
      labels: toDockerLabels(cfOnlyMiddlewareLabels(input.cfIpRanges)),
      ports: [{ internal: 80, external: 80 }],
      networksAdvanced: attach([]),
    },
    { provider: input.provider, protect: true },
  );

  const postgres = new docker.Container(
    'postgres',
    {
      name: name('pg'),
      image: input.images.pg,
      restart: 'unless-stopped',
      command: [
        'postgres',
        '-c',
        'ssl=on',
        '-c',
        `ssl_cert_file=${PG_CERT_CONTAINER_DIR}/fullchain.pem`,
        '-c',
        `ssl_key_file=${PG_CERT_CONTAINER_DIR}/privkey.pem`,
      ],
      envs: [
        pulumi.interpolate`POSTGRES_PASSWORD=${input.pgSuperuserPassword}`,
        `POSTGRES_DB=${input.pgDatabase}`,
      ],
      ports: [{ internal: 5432, external: 5432 }],
      volumes: [
        {
          volumeName: name('pg-data'),
          containerPath: '/var/lib/postgresql/data',
        },
        { hostPath: input.pgCertDir, containerPath: PG_CERT_CONTAINER_DIR },
      ],
      networksAdvanced: attach(['pg']),
    },
    { provider: input.provider, protect: true },
  );
  new docker.Volume(
    'pg-data',
    { name: name('pg-data') },
    { provider: input.provider, protect: true },
  );

  const pgbouncer =
    input.env === 'staging'
      ? new docker.Container(
          'pgbouncer',
          {
            name: name('pgbouncer'),
            image: input.images.pgbouncer,
            restart: 'unless-stopped',
            entrypoints: ['pgbouncer'],
            command: [PGBOUNCER_INI_CONTAINER_PATH],
            healthcheck: {
              tests: ['CMD', 'bash', '-c', 'exec 3<>/dev/tcp/127.0.0.1/6432'],
              interval: '10s',
              timeout: '5s',
              startPeriod: '30s',
            },
            uploads: [
              {
                content: renderPgbouncerIni({ pgHost: 'pg', pgPort: 5432 }),
                file: PGBOUNCER_INI_CONTAINER_PATH,
                permissions: '0644',
              },
              {
                content: input.pgSuperuserPassword.apply((password) =>
                  renderPgbouncerUserlist([{ user: 'postgres', password }]),
                ),
                file: '/etc/pgbouncer/userlist.txt',
                permissions: '0644',
              },
            ],
            networksAdvanced: attach(['pgbouncer']),
          },
          { provider: input.provider, protect: true, dependsOn: [postgres] },
        )
      : undefined;

  const o2 = new docker.Container(
    'openobserve',
    {
      name: name('o2'),
      image: input.images.o2,
      restart: 'unless-stopped',
      envs: [
        `ZO_ROOT_USER_EMAIL=${input.o2RootUserEmail}`,
        pulumi.interpolate`ZO_ROOT_USER_PASSWORD=${input.o2RootUserPassword}`,
        'ZO_DATA_DIR=/data',
        'ZO_LOCAL_MODE=true',
        'ZO_META_STORE=sqlite',
        'ZO_TELEMETRY=false',
        `ZO_HTTP_PORT=${O2_PORT}`,
      ],
      volumes: [{ volumeName: name('o2-data'), containerPath: '/data' }],
      labels: toDockerLabels(o2RouterLabels(`o2.${input.domain}`)),
      networksAdvanced: attach(['o2']),
    },
    { provider: input.provider, protect: true },
  );
  new docker.Volume(
    'o2-data',
    { name: name('o2-data') },
    { provider: input.provider, protect: true },
  );

  return {
    network,
    postgres,
    pgbouncer,
    o2,
    traefik,
    pgContainerName: name('pg'),
  };
};
