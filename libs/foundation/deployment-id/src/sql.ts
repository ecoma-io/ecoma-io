import { quoteIdentifier } from './identifiers';

export const sqlLiteral = (value: string): string =>
  `'${value.replaceAll("'", "''")}'`;

export const ensureDeploymentSql = (
  schema: string,
  role: string,
  password: string,
  comment?: string,
): string => {
  const qSchema = quoteIdentifier(schema);
  const qRole = quoteIdentifier(role);
  const qRoleName = sqlLiteral(role);
  return [
    `DO $do$`,
    `BEGIN`,
    `  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${qRoleName}) THEN`,
    `    CREATE ROLE ${qRole} LOGIN;`,
    `  END IF;`,
    `END`,
    `$do$;`,
    `ALTER ROLE ${qRole} WITH LOGIN PASSWORD ${sqlLiteral(password)};`,
    `CREATE SCHEMA IF NOT EXISTS ${qSchema} AUTHORIZATION ${qRole};`,
    `ALTER SCHEMA ${qSchema} OWNER TO ${qRole};`,
    ...(comment === undefined
      ? []
      : [`COMMENT ON SCHEMA ${qSchema} IS ${sqlLiteral(comment)};`]),
    `ALTER ROLE ${qRole} SET search_path TO ${quoteIdentifier(schema)}, public;`,
    `GRANT ALL ON SCHEMA ${qSchema} TO ${qRole};`,
    `GRANT USAGE ON SCHEMA public TO ${qRole};`,
  ].join('\n');
};

export const dropDeploymentSql = (schema: string, role: string): string => {
  const qSchema = quoteIdentifier(schema);
  const qRole = quoteIdentifier(role);
  const qRoleName = sqlLiteral(role);
  return [
    `DROP SCHEMA IF EXISTS ${qSchema} CASCADE;`,
    `DO $do$`,
    `BEGIN`,
    `  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${qRoleName}) THEN`,
    `    DROP OWNED BY ${qRole};`,
    `    DROP ROLE ${qRole};`,
    `  END IF;`,
    `END`,
    `$do$;`,
  ].join('\n');
};
