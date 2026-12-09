import { Config, getStack } from '@pulumi/pulumi';

import { previewRole, previewSchema } from '@workspace/deployment-id';

export interface PreviewConfig {
  pr: number;
  stack: string;
  schema: string;
  role: string;
  vpsHost: string;
  networkName: string;
  pgContainerName: string;
  pgDatabase: string;
  host: string;
  appImage: string;
  appPort: number;
  o2InternalUrl: string;
}

const APP_DEFAULT_PORT = 8080;
const STACK_PATTERN = /^pr-(\d+)$/;

export const readPreviewConfig = (
  stack: string = getStack(),
): PreviewConfig => {
  const match = STACK_PATTERN.exec(stack);
  if (!match?.[1]) {
    throw new Error(`stack must be pr-<number>, got ${stack}`);
  }
  const pr = Number(match[1]);
  const config = new Config();
  const domain = config.require('domain');
  const previewDnsPrefix = config.get('previewDnsPrefix') ?? 'preview';
  return {
    pr,
    stack,
    schema: previewSchema(pr),
    role: previewRole(pr),
    vpsHost: config.require('vpsHost'),
    networkName: config.require('networkName'),
    pgContainerName: config.require('pgContainerName'),
    pgDatabase: config.require('pgDatabase'),
    host: `${stack}.${previewDnsPrefix}.${domain}`,
    appImage: config.require('appImage'),
    appPort: config.getNumber('appPort') ?? APP_DEFAULT_PORT,
    o2InternalUrl: config.get('o2InternalUrl') ?? 'http://o2:5080',
  };
};
