import * as docker from '@pulumi/docker';
import * as pulumi from '@pulumi/pulumi';

import { previewRouterLabels } from './traefik';

export interface AppContainerInput {
  provider: docker.Provider;
  containerName: string;
  routerName: string;
  host: string;
  appImage: string;
  appPort: number;
  networkName: string;
  databaseUrl: pulumi.Output<string>;
  deploymentId: string;
  pr: number;
  o2InternalUrl: string;
}

export const deployAppContainer = (
  input: AppContainerInput,
  options: { dependsOn: pulumi.Resource[] },
): docker.Container =>
  new docker.Container(
    'app',
    {
      name: input.containerName,
      image: input.appImage,
      restart: 'unless-stopped',
      labels: Object.entries(
        previewRouterLabels({
          routerName: input.routerName,
          host: input.host,
          port: input.appPort,
        }),
      ).map(([label, value]) => ({ label, value })),
      envs: [
        pulumi.interpolate`DATABASE_URL=${input.databaseUrl}`,
        'DEPLOYMENT_ENV=preview',
        `DEPLOYMENT_ID=${input.deploymentId}`,
        `PR_NUMBER=${input.pr}`,
        `O2_URL=${input.o2InternalUrl}`,
      ],
      networksAdvanced: [
        { name: input.networkName, aliases: [input.containerName] },
      ],
    },
    { provider: input.provider, dependsOn: options.dependsOn },
  );
