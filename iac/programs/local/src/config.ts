import {
  deploymentSlug,
  localRole,
  localSchema,
} from '@workspace/deployment-id';

export interface LocalConfig {
  worktreePath: string;
  schema: string;
  role: string;
  previewImage: string;
  pgDatabase: string;
  superuserPassword: string;
  rolePassword: string;
}

const optionalEnv = (
  env: NodeJS.ProcessEnv,
  key: string,
  fallback: string,
): string => env[key] || fallback;

export const readLocalConfig = (
  worktreePath: string,
  env: NodeJS.ProcessEnv = process.env,
): LocalConfig => {
  const schema = localSchema(worktreePath);
  const slug = deploymentSlug(schema);
  return {
    worktreePath,
    schema,
    role: localRole(worktreePath),
    previewImage: optionalEnv(
      env,
      'ECOMA_LOCAL_PREVIEW_IMAGE',
      `ecoma-preview:${slug}`,
    ),
    pgDatabase: optionalEnv(env, 'ECOMA_LOCAL_PG_DATABASE', 'ecoma'),
    superuserPassword: optionalEnv(
      env,
      'ECOMA_LOCAL_SUPERUSER_PASSWORD',
      'Postgres#Local1',
    ),
    rolePassword: optionalEnv(env, 'ECOMA_LOCAL_ROLE_PASSWORD', 'postgres'),
  };
};
