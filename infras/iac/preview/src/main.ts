import { local } from '@pulumi/command';
import * as docker from '@pulumi/docker';
import * as pulumi from '@pulumi/pulumi';
import * as random from '@pulumi/random';

import {
  dropDeploymentSql,
  ensureDeploymentSql,
  sshPsqlCommand,
} from '@workspace/deployment-id';

import { readPreviewConfig } from './config';
import { deployAppContainer } from './services';

export const buildPreview = () => {
  const cfg = readPreviewConfig();

  const dockerProvider = new docker.Provider('vps-docker', {
    host: `ssh://${cfg.vpsHost}`,
  });

  const dbPassword = new random.RandomPassword('db-password', {
    length: 40,
    special: false,
  });

  const createSql = dbPassword.result.apply((password) =>
    ensureDeploymentSql(cfg.schema, cfg.role, password),
  );
  const schemaCommand = new local.Command('deployment-schema', {
    create: createSql.apply((sql) =>
      sshPsqlCommand({
        host: cfg.vpsHost,
        container: cfg.pgContainerName,
        sql,
      }),
    ),
    delete: sshPsqlCommand({
      host: cfg.vpsHost,
      container: cfg.pgContainerName,
      sql: dropDeploymentSql(cfg.schema, cfg.role),
    }),
  });

  deployAppContainer(
    {
      provider: dockerProvider,
      containerName: cfg.stack,
      routerName: cfg.stack,
      host: cfg.host,
      appImage: cfg.appImage,
      appPort: cfg.appPort,
      networkName: cfg.networkName,
      databaseUrl: pulumi.interpolate`postgres://${cfg.role}:${dbPassword.result}@pgbouncer:6432/${cfg.pgDatabase}`,
      deploymentId: cfg.schema,
      pr: cfg.pr,
      o2InternalUrl: cfg.o2InternalUrl,
    },
    { dependsOn: [schemaCommand] },
  );
};

buildPreview();
