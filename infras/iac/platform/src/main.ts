import { local } from '@pulumi/command';
import * as cloudflare from '@pulumi/cloudflare';
import * as docker from '@pulumi/docker';
import * as pulumi from '@pulumi/pulumi';

import { sshPsqlCommand, sqlLiteral } from '@workspace/deployment-id';

import { deployCloudflare } from './cf';
import { ensurePersistentRoleSql } from './db-admin-sql';
import { readPlatformConfig } from './config';
import { deployVps } from './vps';

export const buildPlatform = () => {
  const cfg = readPlatformConfig();

  const cfProvider = new cloudflare.Provider('cf', {
    apiToken: cfg.cfApiToken,
  });
  const dockerProvider = new docker.Provider('vps-docker', {
    host: `ssh://${cfg.vpsHost}`,
  });

  deployCloudflare({
    provider: cfProvider,
    env: cfg.env,
    accountId: cfg.cfAccountId,
    domain: cfg.domain,
    vpsIp: cfg.vpsIp,
    hyperdriveOrigin: cfg.hyperdriveOrigin,
    managedTransformHeaders: cfg.managedTransformHeaders,
  });

  const vps = deployVps({
    provider: dockerProvider,
    env: cfg.env,
    domain: cfg.domain,
    cfIpRanges: cfg.cfIpRanges,
    images: cfg.images,
    pgDatabase: cfg.hyperdriveOrigin.database,
    pgSuperuserPassword: cfg.pgSuperuserPassword,
    pgCertDir: cfg.pgCertDir,
    o2RootUserEmail: cfg.o2RootUserEmail,
    o2RootUserPassword: cfg.o2RootUserPassword,
  });

  const roleSql = cfg.hyperdriveOrigin.password.apply((password) =>
    ensurePersistentRoleSql({
      role: cfg.hyperdriveOrigin.user,
      schema: cfg.env,
      passwordLiteral: sqlLiteral(password),
    }),
  );
  const roleCommand = pulumi
    .all([roleSql, vps.pgContainerName])
    .apply(([sql, container]) =>
      sshPsqlCommand({ host: cfg.vpsHost, container, sql }),
    );
  new local.Command(
    'persistent-role',
    { create: roleCommand },
    {
      dependsOn: [vps.postgres],
    },
  );
};

buildPlatform();
