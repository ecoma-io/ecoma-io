import { describe, expect, it } from 'vitest';

import { allowlistedEnv } from './video-process';

const FULL_ALLOWLIST: NodeJS.ProcessEnv = {
  PATH: '/usr/bin',
  HOME: '/home/dx',
  TMPDIR: '/tmp',
  LANG: 'C.UTF-8',
  TZ: 'UTC',
  DISPLAY: ':0',
  WAYLAND_DISPLAY: 'wayland-0',
  DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/1000/bus',
  SSL_CERT_FILE: '/etc/ssl/cert.pem',
  SSL_CERT_DIR: '/etc/ssl/certs',
  CURL_CA_BUNDLE: '/etc/ssl/cert.pem',
  HTTPS_PROXY: 'http://proxy:3128',
  HTTP_PROXY: 'http://proxy:3128',
  NO_PROXY: 'localhost',
  https_proxy: 'http://proxy:3128',
  http_proxy: 'http://proxy:3128',
  no_proxy: 'localhost',
  SYSTEMROOT: 'C:\\Windows',
  WINDIR: 'C:\\Windows',
  COMSPEC: 'C:\\Windows\\system32\\cmd.exe',
  PATHEXT: '.COM;.EXE',
};

describe('allowlistedEnv', () => {
  it('keeps exactly the allowlisted names and drops everything else', () => {
    const env = allowlistedEnv({
      ...FULL_ALLOWLIST,
      SECRET_TOKEN: 'planted',
      AWS_ACCESS_KEY_ID: 'planted',
      AWS_SECRET_ACCESS_KEY: 'planted',
      GITHUB_TOKEN: 'planted',
      NODE_OPTIONS: '--require ./evil.js',
      NPM_CONFIG_REGISTRY: 'https://example',
    });

    expect(env).toEqual(FULL_ALLOWLIST);
  });

  it('passes through the XDG_ and LC_ prefix families', () => {
    const env = allowlistedEnv({
      XDG_CACHE_HOME: '/cache',
      XDG_CONFIG_HOME: '/config',
      LC_ALL: 'C',
      LC_CTYPE: 'UTF-8',
      SECRET_TOKEN: 'planted',
    });

    expect(env).toEqual({
      XDG_CACHE_HOME: '/cache',
      XDG_CONFIG_HOME: '/config',
      LC_ALL: 'C',
      LC_CTYPE: 'UTF-8',
    });
  });

  it('passes through every existing HYPERFRAMES_* variable', () => {
    const env = allowlistedEnv({
      HYPERFRAMES_CACHE_DIR: '/cache/hyperframes',
      HYPERFRAMES_BROWSER_EXECUTABLE: '/chrome',
      HYPERFRAMES_SECRET: 'engine-owned',
      SECRET_TOKEN: 'planted',
    });

    expect(env).toEqual({
      HYPERFRAMES_CACHE_DIR: '/cache/hyperframes',
      HYPERFRAMES_BROWSER_EXECUTABLE: '/chrome',
      HYPERFRAMES_SECRET: 'engine-owned',
    });
  });

  it('drops variables whose value is undefined', () => {
    expect(allowlistedEnv({ PATH: undefined, HOME: '/h' })).toEqual({
      HOME: '/h',
    });
  });

  it('returns an empty env when nothing matches', () => {
    expect(allowlistedEnv({ SECRET_TOKEN: 'planted' })).toEqual({});
  });
});
