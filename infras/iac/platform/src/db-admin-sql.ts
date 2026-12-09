import { quoteIdentifier, sqlLiteral } from '@workspace/deployment-id';

export interface PersistentRoleInput {
  role: string;
  schema: string;
  passwordLiteral: string;
}

export const ensurePersistentRoleSql = ({
  role,
  schema,
  passwordLiteral,
}: PersistentRoleInput): string => {
  const qRole = quoteIdentifier(role);
  return [
    'DO $do$',
    'BEGIN',
    `  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = ${sqlLiteral(role)}) THEN`,
    `    CREATE ROLE ${qRole} LOGIN;`,
    '  END IF;',
    'END',
    '$do$;',
    `ALTER ROLE ${qRole} WITH LOGIN PASSWORD ${passwordLiteral};`,
    `ALTER ROLE ${qRole} SET search_path TO ${quoteIdentifier(schema)}, public;`,
    `GRANT USAGE ON SCHEMA public TO ${qRole};`,
  ].join('\n');
};
