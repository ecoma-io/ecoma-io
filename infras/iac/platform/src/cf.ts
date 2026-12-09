import * as cloudflare from '@pulumi/cloudflare';
import * as pulumi from '@pulumi/pulumi';

import type { HyperdriveOrigin } from './config';
import type { PersistentEnv } from '@workspace/deployment-id';

export interface CloudflareInputs {
  provider: cloudflare.Provider;
  env: PersistentEnv;
  accountId: string;
  domain: string;
  vpsIp: string;
  hyperdriveOrigin: HyperdriveOrigin;
  managedTransformHeaders: string[];
}

export interface CloudflareOutputs {
  zoneId: pulumi.Output<string>;
  hyperdriveId: pulumi.Output<string>;
}

const dnsTtl = 1;

export const deployCloudflare = (
  input: CloudflareInputs,
): CloudflareOutputs => {
  const zone = cloudflare.getZoneOutput(
    { filter: { name: input.domain } },
    { provider: input.provider },
  );

  if (input.env === 'staging') {
    new cloudflare.Record(
      'preview-wildcard',
      {
        zoneId: zone.zoneId,
        name: `*.preview.${input.domain}`,
        type: 'A',
        content: input.vpsIp,
        proxied: true,
        ttl: dnsTtl,
      },
      { provider: input.provider },
    );
  }

  new cloudflare.Record(
    'pg-origin',
    {
      zoneId: zone.zoneId,
      name: `pg.${input.domain}`,
      type: 'A',
      content: input.vpsIp,
      proxied: false,
      ttl: dnsTtl,
    },
    { provider: input.provider },
  );

  new cloudflare.Record(
    'o2-dashboard',
    {
      zoneId: zone.zoneId,
      name: `o2.${input.domain}`,
      type: 'A',
      content: input.vpsIp,
      proxied: true,
      ttl: dnsTtl,
    },
    { provider: input.provider },
  );

  const hyperdrive = new cloudflare.HyperdriveConfig(
    'app-db',
    {
      accountId: input.accountId,
      name: `ecoma-${input.env}`,
      origin: {
        database: input.hyperdriveOrigin.database,
        host: input.hyperdriveOrigin.host,
        port: input.hyperdriveOrigin.port,
        scheme: 'postgres',
        user: input.hyperdriveOrigin.user,
        password: input.hyperdriveOrigin.password,
      },
      caching: { disabled: true, maxAge: 0, staleWhileRevalidate: 0 },
    },
    { provider: input.provider },
  );

  if (input.managedTransformHeaders.length > 0) {
    new cloudflare.ManagedTransforms(
      'managed-headers',
      {
        zoneId: zone.zoneId,
        managedRequestHeaders: input.managedTransformHeaders.map((id) => ({
          enabled: true,
          id,
        })),
      },
      { provider: input.provider },
    );
  }

  return { zoneId: zone.zoneId, hyperdriveId: hyperdrive.id };
};
