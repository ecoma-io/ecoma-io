import * as docker from '@pulumi/docker';
import { getStack } from '@pulumi/pulumi';
import { existsSync } from 'node:fs';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  deploymentSlug,
  dropDeploymentSql,
  ensureDeploymentSql,
  localSchema,
  scramSalt,
  scramVerifier,
} from '@workspace/deployment-id';

import { appHost, discoverWebApps, scanServerModules } from './apps';
import { readLocalConfig } from './config';
import { deployLocalPreviewStack } from './containers';
import { renderIngressConfig } from './ingress';
import { worktreeRootFrom } from './paths';
import { pickLocalPorts } from './ports';
import { appSocketPort, renderWorkerdConfig } from './workerd';

const OUTPUT_DIR_NAME = '.output';

const requireBuiltBundles = (
  webAppsRoot: string,
  appNames: readonly string[],
): { name: string; outputDir: string; serverDir: string }[] => {
  const bundles = appNames.map((name) => {
    const outputDir = path.join(webAppsRoot, name, OUTPUT_DIR_NAME);
    const serverDir = path.join(outputDir, 'server');
    return { name, outputDir, serverDir };
  });
  const missing = bundles
    .filter(({ serverDir }) => !existsSync(path.join(serverDir, 'index.mjs')))
    .map(({ name }) => name);
  if (missing.length > 0) {
    throw new Error(
      `missing built bundles for: ${missing.join(', ')}; build them first, e.g. ` +
        `pnpm exec nx build ${missing[0]} --configuration=local`,
    );
  }
  return bundles;
};

export const buildLocal = () => {
  const programFileDir = path.dirname(fileURLToPath(import.meta.url));
  const worktreePath = worktreeRootFrom(programFileDir);
  const cfg = readLocalConfig(worktreePath);
  const expectedStack = localSchema(worktreePath);
  if (getStack() !== expectedStack) {
    throw new Error(
      `stack must be ${expectedStack} for worktree ${worktreePath}`,
    );
  }

  const slug = deploymentSlug(cfg.schema);
  const runtimeDir = path.join(worktreePath, '.ecoma-local');
  const certsDir = path.join(worktreePath, 'iac', 'programs', 'local', 'certs');
  const workerdDir = path.join(runtimeDir, 'workerd');
  const ports = pickLocalPorts(cfg.schema);

  const webAppsRoot = path.join(worktreePath, 'apps', 'webs');
  const appNames = discoverWebApps(webAppsRoot);
  const bundles = requireBuiltBundles(webAppsRoot, appNames);
  const specs = bundles.map(({ name, serverDir }) => ({
    name,
    modules: scanServerModules(serverDir),
    embedPrefix: `../apps/webs/${name}/${OUTPUT_DIR_NAME}/server`,
    assetsPath: `/opt/app/apps/webs/${name}/${OUTPUT_DIR_NAME}/public`,
    obsStream: name,
  }));

  fs.mkdirSync(workerdDir, { recursive: true });
  const capnpPath = path.join(workerdDir, 'workerd.capnp');
  fs.writeFileSync(
    capnpPath,
    renderWorkerdConfig({
      apps: specs,
      dbUrl: `postgres://${cfg.role}:${cfg.rolePassword}@127.0.0.1:6432/${cfg.pgDatabase}`,
      dbUser: cfg.role,
      dbPassword: cfg.rolePassword,
      dbDatabase: cfg.pgDatabase,
      dbHost: '127.0.0.1',
      dbPort: 6432,
      o2Url: 'http://127.0.0.1:5080',
      o2Password: cfg.superuserPassword,
    }),
  );

  fs.writeFileSync(
    path.join(runtimeDir, 'ingress-config.yaml'),
    renderIngressConfig({
      hosts: specs.map((app, index) => ({
        host: appHost(app.name, slug),
        upstreamAddr: `127.0.0.1:${appSocketPort(index)}`,
      })),
      certDir: '/etc/ecoma/ingress/tls',
      httpPort: 8081,
      httpsPort: 8443,
      upstreamTimeoutMs: 5000,
    }),
  );

  const provider = new docker.Provider('local-docker');
  const containerName = `ecoma-${slug}-preview`;

  const imageIdPath = path.join(runtimeDir, 'preview-image-id');
  const imageId = fs.existsSync(imageIdPath)
    ? fs.readFileSync(imageIdPath, 'utf8').trim() || null
    : null;

  deployLocalPreviewStack({
    provider,
    cfg,
    ports,
    containerName,
    createSql: ensureDeploymentSql(
      cfg.schema,
      cfg.role,
      scramVerifier(cfg.rolePassword, scramSalt(cfg.role)),
      cfg.worktreePath,
    ),
    dropSql: dropDeploymentSql(cfg.schema, cfg.role),
    ingressConfigPath: path.join(runtimeDir, 'ingress-config.yaml'),
    certsDir,
    imageId,
    apps: {
      configPath: capnpPath,
      outputMounts: bundles.map(({ name, outputDir }) => ({
        hostPath: outputDir,
        containerPath: `/opt/app/apps/webs/${name}/${OUTPUT_DIR_NAME}`,
      })),
    },
  });
};

buildLocal();
