export interface PgbouncerSettings {
  pgHost: string;
  pgPort: number;
}

export const renderPgbouncerIni = ({
  pgHost,
  pgPort,
}: PgbouncerSettings): string =>
  [
    '[databases]',
    `* = host=${pgHost} port=${pgPort}`,
    '',
    '[pgbouncer]',
    'listen_addr = 0.0.0.0',
    'listen_port = 6432',
    'auth_type = scram-sha-256',
    'auth_file = /etc/pgbouncer/userlist.txt',
    'admin_users = postgres',
    'pool_mode = transaction',
    'max_client_conn = 200',
    'default_pool_size = 20',
    'reserve_pool_size = 5',
    'ignore_startup_parameters = extra_float_digits,options',
    'log_connections = 1',
    'log_disconnections = 1',
    '',
  ].join('\n');

export interface PgbouncerUserlistEntry {
  user: string;
  password: string;
}

export const renderPgbouncerUserlist = (
  entries: PgbouncerUserlistEntry[],
): string =>
  entries.map(({ user, password }) => `"${user}" "${password}"`).join('\n');
