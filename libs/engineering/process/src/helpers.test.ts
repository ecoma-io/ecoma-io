import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  errorMessage,
  gitEnv,
  hasCode,
  lstatOrNull,
  rootFrom,
} from './helpers.ts';

describe('gitEnv', () => {
  it('keeps every variable that is not part of the GIT_* family', () => {
    expect.hasAssertions();
    const env = gitEnv({ PATH: '/usr/bin', HOME: '/home/dx' });

    expect(env.PATH).toBe('/usr/bin');
    expect(env.HOME).toBe('/home/dx');
  });

  it('drops every GIT_* variable, not just the four the hooks export', () => {
    expect.hasAssertions();
    const env = gitEnv({
      GIT_DIR: '/workspace/.git',
      GIT_WORK_TREE: '/workspace',
      GIT_INDEX_FILE: '/workspace/.git/index',
      GIT_COMMON_DIR: '/workspace/.git',
      GIT_OBJECT_DIRECTORY: '/workspace/.git/objects',
      GIT_CONFIG_COUNT: '1',
      GIT_CEILING_DIRECTORIES: '/home',
      GIT_NAMESPACE: 'ns',
    });

    expect(
      Object.keys(env).filter((key) => key.startsWith('GIT_')),
    ).toStrictEqual([]);
  });

  it('does not mutate the environment object it receives', () => {
    expect.hasAssertions();
    const env = { GIT_DIR: '/workspace/.git', PATH: '/usr/bin' };

    gitEnv(env);

    expect(env.GIT_DIR).toBe('/workspace/.git');
  });
});

describe('errorMessage', () => {
  it('reads the message of an Error', () => {
    expect.hasAssertions();
    expect(errorMessage(new Error('boom'))).toBe('boom');
  });

  it('stringifies values that are not Errors', () => {
    expect.hasAssertions();
    expect(errorMessage('plain')).toBe('plain');
    expect(errorMessage({ code: 'ENOENT' })).toBe('[object Object]');
  });
});

describe('hasCode', () => {
  it('matches the code of an object carrying one', () => {
    expect.hasAssertions();
    expect(hasCode({ code: 'ENOENT' }, 'ENOENT')).toBe(true);
    expect(hasCode({ code: 1 }, 1)).toBe(true);
  });

  it('rejects non-objects and different codes', () => {
    expect.hasAssertions();
    expect(hasCode(null, 'ENOENT')).toBe(false);
    expect(hasCode('ENOENT', 'ENOENT')).toBe(false);
    expect(hasCode({ code: 'EACCES' }, 'ENOENT')).toBe(false);
    expect(hasCode({}, 'ENOENT')).toBe(false);
  });
});

describe('lstatOrNull', () => {
  it('stats an existing path', async () => {
    expect.hasAssertions();
    const stats = await lstatOrNull(fileURLToPath(import.meta.url));

    expect(stats?.isFile()).toBe(true);
  });

  it('returns null for a missing path', async () => {
    expect.hasAssertions();
    expect(await lstatOrNull('/ecoma-io/no/such/path')).toBeNull();
  });

  it('rethrows errors that are not ENOENT', async () => {
    expect.hasAssertions();
    // Path chứa byte NUL khiến lstat ném ERR_INVALID_ARG_VALUE, lỗi không
    // phải "không tồn tại", phải ném tiếp chứ không nuốt thành null.
    await expect(lstatOrNull('bad\0path')).rejects.toThrow(
      /without null bytes/,
    );
  });
});

describe('rootFrom', () => {
  it('walks up from the caller directory to the repository root', () => {
    expect.hasAssertions();
    const root = rootFrom(fileURLToPath(new URL('.', import.meta.url)), 4);

    expect(existsSync(`${root}/package.json`)).toBe(true);
    expect(existsSync(`${root}/libs/engineering/process`)).toBe(true);
    expect(root).toBe(
      resolve(fileURLToPath(new URL('../../../..', import.meta.url))),
    );
  });

  it('returns an absolute path regardless of the process cwd', () => {
    expect.hasAssertions();
    const root = rootFrom('/ecoma-io/fake/src', 2);

    expect(root.startsWith('/')).toBe(true);
    expect(root).toBe('/ecoma-io');
  });
});
