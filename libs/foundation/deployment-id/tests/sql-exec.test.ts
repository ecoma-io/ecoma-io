import { describe, expect, it } from 'vitest';

import {
  dockerExecPsqlCommand,
  dropDeploymentSql,
  ensureDeploymentSql,
  renderPgbouncerIni,
  renderPgbouncerUserlist,
  sqlLiteral,
  sshPsqlCommand,
} from '../index';

describe('sql literals', () => {
  it('doubles embedded single quotes', () => {
    expect(sqlLiteral("p@ss'word")).toBe("'p@ss''word'");
  });
});

describe('deployment schema sql', () => {
  it('creates role, schema, ownership and search path idempotently', () => {
    expect(ensureDeploymentSql('pr_42', 'pr_42_rw', 's3cret')).toBe(
      [
        'DO $do$',
        'BEGIN',
        "  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pr_42_rw') THEN",
        '    CREATE ROLE "pr_42_rw" LOGIN;',
        '  END IF;',
        'END',
        '$do$;',
        `ALTER ROLE "pr_42_rw" WITH LOGIN PASSWORD 's3cret';`,
        'CREATE SCHEMA IF NOT EXISTS "pr_42" AUTHORIZATION "pr_42_rw";',
        'ALTER SCHEMA "pr_42" OWNER TO "pr_42_rw";',
        'ALTER ROLE "pr_42_rw" SET search_path TO "pr_42", public;',
        'GRANT ALL ON SCHEMA "pr_42" TO "pr_42_rw";',
        'GRANT USAGE ON SCHEMA public TO "pr_42_rw";',
      ].join('\n'),
    );
  });

  it('escapes passwords and quoted-unsafe identifiers', () => {
    const sql = ensureDeploymentSql('lo"cal', 'lo"cal_rw', "p@ss'word");

    expect(sql).toContain(`CREATE ROLE "lo""cal_rw" LOGIN;`);
    expect(sql).toContain(`PASSWORD 'p@ss''word'`);
    expect(sql).toContain(
      `CREATE SCHEMA IF NOT EXISTS "lo""cal" AUTHORIZATION "lo""cal_rw";`,
    );
  });

  it('omits the schema comment when none is provided', () => {
    expect(ensureDeploymentSql('pr_42', 'pr_42_rw', 's3cret')).not.toContain(
      'COMMENT ON SCHEMA',
    );
  });

  it('comments the schema with the deployment source when provided', () => {
    const sql = ensureDeploymentSql('local_x', 'local_x', 's3cret', '/wt/a b');

    expect(sql).toContain(`COMMENT ON SCHEMA "local_x" IS '/wt/a b';`);
  });

  it('escapes single quotes in the schema comment', () => {
    const sql = ensureDeploymentSql(
      'local_x',
      'local_x',
      's3cret',
      "/wt/o'clock",
    );

    expect(sql).toContain(`COMMENT ON SCHEMA "local_x" IS '/wt/o''clock';`);
  });

  it('drops schema, owned objects and role idempotently', () => {
    expect(dropDeploymentSql('pr_42', 'pr_42_rw')).toBe(
      [
        'DROP SCHEMA IF EXISTS "pr_42" CASCADE;',
        'DO $do$',
        'BEGIN',
        "  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pr_42_rw') THEN",
        '    DROP OWNED BY "pr_42_rw";',
        '    DROP ROLE "pr_42_rw";',
        '  END IF;',
        'END',
        '$do$;',
      ].join('\n'),
    );
  });
});

describe('ssh sql commands', () => {
  it('pipes base64-encoded sql into psql over ssh', () => {
    const command = sshPsqlCommand({
      host: 'staging.example.com',
      container: 'ecoma-staging-pg',
      sql: 'SELECT 1;',
    });

    expect(command).toContain(
      '| ssh -o BatchMode=yes -o StrictHostKeyChecking=accept-new staging.example.com docker exec -i ecoma-staging-pg psql -U postgres -v ON_ERROR_STOP=1 -q',
    );
    expect(command).toMatch(/^i=0; until ssh .* pg_isready -q -U postgres/);
    expect(command).toMatch(/printf '%s' '[A-Za-z0-9+/=]+' \| base64 -d \|/);
  });

  it('survives passwords with quote characters through base64 round-trip', () => {
    const command = sshPsqlCommand({
      host: 'h',
      container: 'c',
      sql: `ALTER ROLE "r" PASSWORD ${sqlLiteral("p'w")};`,
    });
    const [, encoded] = /printf '%s' '([^']+)'/.exec(command) ?? [];

    expect(Buffer.from(encoded ?? '', 'base64').toString('utf8')).toBe(
      `ALTER ROLE "r" PASSWORD 'p''w';`,
    );
  });

  it('pipes sql into a local docker container without ssh', () => {
    const command = dockerExecPsqlCommand({
      container: 'ecoma-local-pg',
      sql: 'SELECT 1;',
    });

    expect(command).toBe(
      [
        'i=0; until docker exec ecoma-local-pg pg_isready -q -U postgres; do i=$((i+1)); [ $i -lt 90 ] || exit 1; sleep 1; done',
        "printf '%s' 'U0VMRUNUIDE7' | base64 -d | docker exec -i ecoma-local-pg psql -U postgres -v ON_ERROR_STOP=1 -q",
      ].join('; '),
    );
  });

  it('targets the given database in the probe and psql when provided', () => {
    const command = dockerExecPsqlCommand({
      container: 'ecoma-local-pg',
      sql: 'SELECT 1;',
      database: 'ecoma',
    });

    expect(command).toBe(
      [
        "i=0; until docker exec ecoma-local-pg psql -qAt -U postgres -d ecoma -c 'SELECT 1'; do i=$((i+1)); [ $i -lt 90 ] || exit 1; sleep 1; done",
        "printf '%s' 'U0VMRUNUIDE7' | base64 -d | docker exec -i ecoma-local-pg psql -U postgres -v ON_ERROR_STOP=1 -q -d ecoma",
      ].join('; '),
    );
  });
});

describe('pgbouncer ini rendering', () => {
  it('routes every database to the pg host with transaction pooling and file auth', () => {
    const ini = renderPgbouncerIni({ pgHost: 'pg', pgPort: 5432 });

    expect(ini).toContain('[databases]');
    expect(ini).toContain('* = host=pg port=5432');
    expect(ini).toContain('pool_mode = transaction');
    expect(ini).toContain('auth_type = scram-sha-256');
    expect(ini).toContain('auth_file = /etc/pgbouncer/userlist.txt');
    expect(ini).not.toContain('auth_user');
    expect(ini).not.toContain('auth_query');
    expect(ini).toContain(
      'ignore_startup_parameters = extra_float_digits,options',
    );
  });
});

describe('pgbouncer userlist rendering', () => {
  it('quotes every entry as user password pairs', () => {
    const list = renderPgbouncerUserlist([
      { user: 'postgres', password: 's3cret' },
      { user: 'other', password: 'p@ss "quoted"' },
    ]);

    expect(list).toBe('"postgres" "s3cret"\n"other" "p@ss "quoted""');
  });

  it('renders an empty list as an empty file', () => {
    expect(renderPgbouncerUserlist([])).toBe('');
  });
});
