import { local } from '@pulumi/command';
import * as docker from '@pulumi/docker';

import {
  dockerExecPsqlCommand,
  renderPgbouncerIni,
  renderPgbouncerUserlist,
  scramSalt,
  scramVerifier,
} from '@workspace/deployment-id';

import type { LocalConfig } from './config';
import type { LocalPorts } from './ports';

export interface AppWorkerdMounts {
  configPath: string;
  outputMounts: { hostPath: string; containerPath: string }[];
}

export interface LocalPreviewStackInput {
  provider: docker.Provider;
  cfg: LocalConfig;
  ports: LocalPorts;
  containerName: string;
  createSql: string;
  dropSql: string;
  ingressConfigPath: string;
  certsDir: string;
  imageId: string | null;
  apps: AppWorkerdMounts;
}

export const deployLocalPreviewStack = (input: LocalPreviewStackInput) => {
  const { cfg, ports } = input;

  new docker.Volume(
    'pg-data',
    { name: `${input.containerName}-pg-data` },
    { provider: input.provider },
  );
  new docker.Volume(
    'o2-data',
    { name: `${input.containerName}-o2-data` },
    { provider: input.provider },
  );

  const preview = new docker.Container(
    'preview',
    {
      name: input.containerName,
      image: cfg.previewImage,
      restart: 'unless-stopped',
      envs: [
        `POSTGRES_PASSWORD=${cfg.superuserPassword}`,
        `POSTGRES_DB=${cfg.pgDatabase}`,
        `ZO_ROOT_USER_PASSWORD=${cfg.superuserPassword}`,
        'PGBOUNCER_CONFIG=/etc/pgbouncer/pgbouncer.ini',
        'INGRESS_CONFIG=/etc/ecoma/ingress/config.yaml',
        'WORKERD_CONFIG=/opt/app/deploy/workerd.capnp',
      ],
      volumes: [
        {
          volumeName: `${input.containerName}-pg-data`,
          containerPath: '/var/lib/postgresql',
        },
        {
          volumeName: `${input.containerName}-o2-data`,
          containerPath: '/var/lib/openobserve',
        },
        {
          hostPath: input.ingressConfigPath,
          containerPath: '/etc/ecoma/ingress/config.yaml',
        },
        { hostPath: input.certsDir, containerPath: '/etc/ecoma/ingress/tls' },
        {
          hostPath: input.apps.configPath,
          containerPath: '/opt/app/deploy/workerd.capnp',
        },
        ...input.apps.outputMounts,
      ],
      uploads: [
        {
          content: renderPgbouncerIni({ pgHost: '127.0.0.1', pgPort: 5432 }),
          file: '/etc/pgbouncer/pgbouncer.ini',
          permissions: '0644',
        },
        {
          content: renderPgbouncerUserlist([
            { user: 'postgres', password: cfg.superuserPassword },
            {
              user: cfg.role,
              password: scramVerifier(cfg.rolePassword, scramSalt(cfg.role)),
            },
          ]),
          file: '/etc/pgbouncer/userlist.txt',
          permissions: '0644',
        },
      ],
      ports: [
        { internal: 5080, external: ports.o2 },
        { internal: 8081, external: ports.ingressHttp },
        { internal: 8443, external: ports.ingressHttps },
      ],
      labels: input.imageId
        ? [{ label: 'ecoma.preview-image-id', value: input.imageId }]
        : [],
    },
    { provider: input.provider },
  );

  const schemaCommand = new local.Command(
    'deployment-schema',
    {
      create: dockerExecPsqlCommand({
        container: input.containerName,
        sql: input.createSql,
        database: input.cfg.pgDatabase,
      }),
      delete: dockerExecPsqlCommand({
        container: input.containerName,
        sql: input.dropSql,
        database: input.cfg.pgDatabase,
      }),
      triggers: [preview.id],
    },
    { dependsOn: [preview], deleteBeforeReplace: true },
  );

  return { preview, schemaCommand };
};
