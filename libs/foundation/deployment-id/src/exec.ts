export interface SshPsqlInput {
  host: string;
  container: string;
  sql: string;
  database?: string;
}

const PG_READY_RETRIES = 90;

const pgReadyGate = (probe: string): string =>
  [
    'i=0',
    `until ${probe}; do i=$((i+1)); [ $i -lt ${PG_READY_RETRIES} ] || exit 1; sleep 1; done`,
  ].join('; ');

const containerProbe = (
  container: string,
  database: string | undefined,
): string =>
  database
    ? `docker exec ${container} psql -qAt -U postgres -d ${database} -c 'SELECT 1'`
    : `docker exec ${container} pg_isready -q -U postgres`;

const sshPrefix = (host: string, remote: string): string =>
  `ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new ${host} ${remote}`;

export const sshPsqlCommand = ({
  host,
  container,
  sql,
  database,
}: SshPsqlInput): string => {
  const encoded = Buffer.from(sql, 'utf8').toString('base64');
  const dbFlag = database ? ` -d ${database}` : '';
  return [
    pgReadyGate(sshPrefix(host, containerProbe(container, database))),
    [
      `printf '%s' '${encoded}'`,
      '| base64 -d',
      `| ${sshPrefix(
        host,
        `docker exec -i ${container} psql -U postgres -v ON_ERROR_STOP=1 -q${dbFlag}`,
      )}`,
    ].join(' '),
  ].join('; ');
};

export interface DockerExecPsqlInput {
  container: string;
  sql: string;
  database?: string;
}

export const dockerExecPsqlCommand = ({
  container,
  sql,
  database,
}: DockerExecPsqlInput): string => {
  const encoded = Buffer.from(sql, 'utf8').toString('base64');
  const dbFlag = database ? ` -d ${database}` : '';
  return [
    pgReadyGate(containerProbe(container, database)),
    [
      `printf '%s' '${encoded}'`,
      '| base64 -d',
      `| docker exec -i ${container} psql -U postgres -v ON_ERROR_STOP=1 -q${dbFlag}`,
    ].join(' '),
  ].join('; ');
};
