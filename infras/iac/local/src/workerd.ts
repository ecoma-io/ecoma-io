export interface AppWorkerdSpec {
  name: string;
  embedPrefix: string;
  modules: readonly string[];
  assetsPath: string;
  obsStream: string;
}

export interface WorkerdConfigInput {
  apps: readonly AppWorkerdSpec[];
  dbUrl: string;
  dbUser: string;
  dbPassword: string;
  dbDatabase: string;
  dbHost: string;
  dbPort: number;
  o2Url: string;
  o2Password: string;
}

const COMPATIBILITY_DATE = '2026-11-01';
const O2_ROOT_EMAIL = 'root@example.com';
const APP_PORT_BASE = 8100;

const capnpText = (value: string): string =>
  value
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\n', '\\n')
    .replaceAll('\r', '\\r')
    .replaceAll('\t', '\\t')
    .replaceAll('\0', '\\x00');

export const appSocketPort = (index: number): number => APP_PORT_BASE + index;

const workerServiceName = (app: AppWorkerdSpec): string =>
  `web-${capnpText(app.name)}`;

const moduleEntries = (app: AppWorkerdSpec): string =>
  app.modules
    .map(
      (module) =>
        `          (name = "${capnpText(module)}", esModule = embed "${capnpText(`${app.embedPrefix}/${module}`)}"),`,
    )
    .join('\n');

const appServices = (
  app: AppWorkerdSpec,
  input: WorkerdConfigInput,
): string => {
  const dbJson = capnpText(
    JSON.stringify({
      connectionString: input.dbUrl,
      host: input.dbHost,
      port: input.dbPort,
      user: input.dbUser,
      password: input.dbPassword,
      database: input.dbDatabase,
      pooling: 'transaction',
    }),
  );
  const obsJson = capnpText(
    JSON.stringify({
      url: input.o2Url,
      org: 'default',
      stream: app.obsStream,
      email: O2_ROOT_EMAIL,
      password: input.o2Password,
    }),
  );
  const name = capnpText(app.name);
  const worker = workerServiceName(app);
  return [
    `    (name = "${name}",`,
    `     assets = (path = "${capnpText(app.assetsPath)}", userWorker = (name = "${worker}"))),`,
    `    (name = "${worker}",`,
    `     worker = (`,
    `       modules = [`,
    moduleEntries(app),
    `       ],`,
    `       compatibilityDate = "${COMPATIBILITY_DATE}",`,
    `       bindings = [`,
    `         (name = "DB", json = "${dbJson}"),`,
    `         (name = "OBS", json = "${obsJson}"),`,
    `       ],`,
    `       globalOutbound = "localNetwork",`,
    `     )),`,
  ].join('\n');
};

export const renderWorkerdConfig = (input: WorkerdConfigInput): string => {
  if (input.apps.length === 0) {
    throw new Error('workerd config needs at least one web app');
  }
  const sockets = input.apps
    .map((app, index) => {
      const name = capnpText(app.name);
      return `    (name = "${name}", address = "0.0.0.0:${appSocketPort(index)}", http = (), service = "${name}"),`;
    })
    .join('\n');
  const services = input.apps.map((app) => appServices(app, input)).join('\n');
  return [
    'using Workerd = import "/workerd/workerd.capnp";',
    '',
    'const config :Workerd.Config = (',
    '  sockets = [',
    sockets,
    '  ],',
    '  services = [',
    services,
    '    (name = "localNetwork", network = (allow = ["local", "private"])),',
    '  ],',
    ');',
    '',
  ].join('\n');
};
