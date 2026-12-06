import { createHash } from 'node:crypto';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { gitEnv } from '@workspace/process';
import { createGitRepo, createTempFixture } from '@workspace/test-utils';

import {
  buildSchemaSyncPlan,
  deriveSchemaFileName,
  discoverDeclaredSchemaUrls,
  extractSchemaDependencies,
  extractSchemaRefs,
  interpolateVersion,
  syncSchemas,
} from '../src/schema-sync.ts';
import type { ToolchainManifest } from '../src/library.ts';

const fixtures: { cleanup(): void }[] = [];

function tracked<T extends { cleanup(): void }>(fixture: T): T {
  fixtures.push(fixture);
  return fixture;
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) {
    fixture.cleanup();
  }
});

const emptyManifest: ToolchainManifest = {
  schema_version: 1,
  tools: {},
};

/**
 * Tạo manifest tối giản với một tool có (hoặc không) schemas pin.
 * @returns Manifest dùng cho test buildSchemaSyncPlan.
 */
function manifestWithSchemas(schemas: unknown[]): ToolchainManifest {
  return {
    schema_version: 1,
    tools: {
      demo: {
        // {{version}} trong pin tool cần version thật của tool trong test.
        schemas,
        version: '2.7.0',
      } as unknown as ToolchainManifest['tools']['demo'],
    },
  };
}

describe('interpolateVersion', () => {
  it('replaces every {{version}} occurrence', () => {
    expect(
      interpolateVersion(
        'https://example.com/v{{version}}/s-{{version}}.json',
        '2.7.0',
      ),
    ).toBe('https://example.com/v2.7.0/s-2.7.0.json');
  });

  it('leaves templates without the placeholder untouched', () => {
    expect(interpolateVersion('https://example.com/schema.json', '1.0.0')).toBe(
      'https://example.com/schema.json',
    );
  });
});

describe('extractSchemaRefs', () => {
  it('extracts $schema from json, keeping fragments', () => {
    const refs = extractSchemaRefs(
      '{"$schema": "http://json-schema.org/draft-04/schema#", "x": 1}',
      'a.json',
    );

    expect(refs).toEqual(['http://json-schema.org/draft-04/schema#']);
  });

  it('extracts $schema from jsonc with comments', () => {
    const refs = extractSchemaRefs(
      '// config\n{ "$schema": "https://example.com/s.json", /* c */ "a": 1 }',
      'b.jsonc',
    );

    expect(refs).toEqual(['https://example.com/s.json']);
  });

  it('extracts yaml-language-server comment directives', () => {
    const refs = extractSchemaRefs(
      '# yaml-language-server: $schema=https://example.com/jactionlint.json\nkey: 1',
      'c.yaml',
    );

    expect(refs).toEqual(['https://example.com/jactionlint.json']);
  });

  it('extracts bare comment directives without the yaml-language-server prefix', () => {
    // Plugin không nhận `# jetbrains:`, chỉ nhận prefix tùy chọn này.
    expect(
      extractSchemaRefs('# $schema = https://example.com/s.json', 'd.yml'),
    ).toEqual(['https://example.com/s.json']);
    expect(
      extractSchemaRefs('# $schema: https://example.com/s.json', 'd2.yaml'),
    ).toEqual(['https://example.com/s.json']);
    expect(
      extractSchemaRefs(
        '# jetbrains: $schema=https://example.com/s.json',
        'x.yaml',
      ),
    ).toEqual([]);
  });

  it('extracts yaml $schema keys, including quoted keys', () => {
    expect(
      extractSchemaRefs('$schema: https://example.com/s.json\na: 1', 'e.yaml'),
    ).toEqual(['https://example.com/s.json']);
    expect(
      extractSchemaRefs('"$schema": "https://example.com/s.json"', 'e2.yaml'),
    ).toEqual(['https://example.com/s.json']);
  });

  it('extracts toml $schema keys, quoted keys and single-quoted values', () => {
    expect(
      extractSchemaRefs(
        '$schema = "https://example.com/s.json"\na = 1',
        'f.toml',
      ),
    ).toEqual(['https://example.com/s.json']);
    expect(
      extractSchemaRefs(
        '"$schema" = \'https://example.com/s.json\'',
        'f2.toml',
      ),
    ).toEqual(['https://example.com/s.json']);
  });

  it('extracts unquoted $schema keys in json5', () => {
    expect(
      extractSchemaRefs(
        '{ $schema: "https://example.com/s.json", a: 1 }',
        'g.json5',
      ),
    ).toEqual(['https://example.com/s.json']);
  });

  it('keeps only http(s) refs, dropping relative paths', () => {
    const refs = extractSchemaRefs(
      '{"$schema": "../nx/schemas/project-schema.json", "$comment": "x"}',
      'project.json',
    );

    expect(refs).toEqual([]);
  });

  it('returns nothing for files without schema refs', () => {
    expect(extractSchemaRefs('{"a": 1}', 'g.json')).toEqual([]);
  });
});

describe('deriveSchemaFileName', () => {
  it('joins all url path segments into a safe json name', () => {
    expect(
      deriveSchemaFileName(
        'https://example.com/schemas/claude-code-settings.json',
      ),
    ).toBe('schemas-claude-code-settings.json');
    expect(deriveSchemaFileName('http://json-schema.org/draft-04/schema')).toBe(
      'draft-04-schema.json',
    );
    expect(deriveSchemaFileName('https://json-schema.org/schema')).toBe(
      'schema.json',
    );
  });

  it('falls back to the host when the url has no path', () => {
    expect(deriveSchemaFileName('https://example.com/')).toBe(
      'example.com.json',
    );
  });

  it('rejects urls that sanitize to an unsafe name', () => {
    expect(() =>
      deriveSchemaFileName('https://example.com/..%2Fx.json'),
    ).toThrow(/safe schema file name/);
  });
});

describe('buildSchemaSyncPlan', () => {
  const jactionlintPin = {
    file: 'jactionlint-config.json',
    url: 'https://raw.githubusercontent.com/jdx/jactionlint/v{{version}}/schema/jactionlint-config.json',
  };

  it('downloads pinned schemas from the pinned url and version, outside the catalog', () => {
    const plan = buildSchemaSyncPlan(manifestWithSchemas([jactionlintPin]), []);

    expect(plan.downloads).toEqual([
      {
        file: 'jactionlint-config.json',
        url: 'https://raw.githubusercontent.com/jdx/jactionlint/v2.7.0/schema/jactionlint-config.json',
      },
    ]);
    expect(plan.catalog).toEqual({});
  });

  it('derives the file name from the url for scanned remote refs', () => {
    const plan = buildSchemaSyncPlan(emptyManifest, [
      'https://json.schemastore.org/claude-code-settings.json',
    ]);

    expect(plan.downloads).toEqual([
      {
        file: 'claude-code-settings.json',
        url: 'https://json.schemastore.org/claude-code-settings.json',
      },
    ]);
    expect(
      plan.catalog['https://json.schemastore.org/claude-code-settings.json'],
    ).toBe('claude-code-settings.json');
    // Plugin rewrites json.schemastore.org → www.schemastore.org before resolving.
    expect(
      plan.catalog['https://www.schemastore.org/claude-code-settings.json'],
    ).toBe('claude-code-settings.json');
  });

  it('groups http and https variants of one resource into a single https download', () => {
    const plan = buildSchemaSyncPlan(emptyManifest, [
      'http://json-schema.org/schema',
      'https://json-schema.org/schema',
    ]);

    expect(plan.downloads).toEqual([
      { file: 'schema.json', url: 'https://json-schema.org/schema' },
    ]);
    expect(plan.catalog['http://json-schema.org/schema']).toBe('schema.json');
    expect(plan.catalog['https://json-schema.org/schema']).toBe('schema.json');
  });

  it('keeps the declared scheme when no https variant exists and strips the fragment', () => {
    const plan = buildSchemaSyncPlan(emptyManifest, [
      'http://json-schema.org/draft-04/schema#',
    ]);

    expect(plan.downloads).toEqual([
      {
        file: 'draft-04-schema.json',
        url: 'http://json-schema.org/draft-04/schema',
      },
    ]);
    expect(plan.catalog['http://json-schema.org/draft-04/schema#']).toBe(
      'draft-04-schema.json',
    );
    expect(plan.catalog['http://json-schema.org/draft-04/schema']).toBe(
      'draft-04-schema.json',
    );
  });

  it('prefixes the host when two hosts serve the same path', () => {
    const plan = buildSchemaSyncPlan(emptyManifest, [
      'https://a.com/x/schema.json',
      'https://b.com/x/schema.json',
    ]);

    expect(plan.downloads).toEqual([
      { file: 'a.com-x-schema.json', url: 'https://a.com/x/schema.json' },
      { file: 'b.com-x-schema.json', url: 'https://b.com/x/schema.json' },
    ]);
  });

  it('rejects duplicate pins writing the same file', () => {
    expect(() =>
      buildSchemaSyncPlan(
        manifestWithSchemas([jactionlintPin, jactionlintPin]),
        [],
      ),
    ).toThrow(/Duplicate schema pin/);
  });

  it('rejects a derived name that collides with a pin file', () => {
    expect(() =>
      buildSchemaSyncPlan(
        manifestWithSchemas([
          { file: 'schema.json', url: 'https://example.com/pinned.json' },
        ]),
        ['https://json-schema.org/schema'],
      ),
    ).toThrow(/Derived file name collision/);
  });
});

describe('extractSchemaDependencies', () => {
  it('resolves relative $refs against the schema $id and strips fragments', () => {
    const deps = extractSchemaDependencies(
      JSON.stringify({
        $id: 'https://json-schema.org/draft/2020-12/schema',
        $defs: { s: { $ref: 'meta/validation#/$defs/stringArray' } },
        allOf: [{ $ref: 'meta/core' }],
      }),
      'https://json-schema.org/draft/2020-12/schema',
    );

    expect(deps).toEqual([
      'https://json-schema.org/draft/2020-12/meta/validation',
      'https://json-schema.org/draft/2020-12/meta/core',
    ]);
  });

  it('scopes nested $id lexically without leaking to sibling subtrees', () => {
    const deps = extractSchemaDependencies(
      JSON.stringify({
        a: { $id: 'https://b.com/x' },
        b: { $ref: 'y' },
      }),
      'https://a.com/s.json',
    );

    expect(deps).toEqual(['https://a.com/y']);
  });

  it('ignores local refs and keeps absolute http refs, non-json returns empty', () => {
    expect(
      extractSchemaDependencies(
        '{"$ref": "#/$defs/x"}',
        'https://a.com/s.json',
      ),
    ).toEqual([]);
    expect(
      extractSchemaDependencies(
        '{"$ref": "https://b.com/t.json"}',
        'https://a.com/s.json',
      ),
    ).toEqual(['https://b.com/t.json']);
    expect(
      extractSchemaDependencies('not json', 'https://a.com/s.json'),
    ).toEqual([]);
  });
});

describe('discoverDeclaredSchemaUrls', () => {
  it('fails loudly when git cannot list files outside a repository', async () => {
    expect.hasAssertions();
    // Thư mục không phải repo: git exit 128 kèm stderr nên phải ném, không được
    // nuốt thành `[]` (fail-open với catalog thiếu schema).
    const root = tracked(
      createTempFixture({
        prefix: 'schema-sync-norepo-',
        files: {},
      }),
    ).dir;

    // env: gitEnv() — GIT_DIR của hook (nếu có) thắng cwd, không scrub thì git
    // resolve về repo workspace thay vì fixture.
    await expect(discoverDeclaredSchemaUrls(root, gitEnv())).rejects.toThrow(
      /not a git repository/,
    );
  });

  it('fails loudly when git cannot run at all', async () => {
    expect.hasAssertions();
    // cwd không tồn tại: spawn lỗi ENOENT, nhánh khác exit 128, cũng phải ném.
    await expect(
      discoverDeclaredSchemaUrls(
        join(tmpdir(), 'no-such-dir-ecoma-io'),
        gitEnv(),
      ),
    ).rejects.toThrow(/ENOENT/);
  });
});

describe('syncSchemas', () => {
  /**
   * Repo git tạm thời với một file khai báo schema remote. createGitRepo
   * scrub `GIT_*` khỏi env (repo fixture không bị hook ghim nhầm vào repo
   * thật của workspace) và commit file để `git ls-files` thấy được nó.
   * @returns Đường dẫn gốc repo tạm.
   */
  function tempRepo(
    config = '{"$schema": "https://json-schema.org/draft-07/schema#", "x": 1}\n',
  ): string {
    return tracked(
      createGitRepo({
        prefix: 'schema-sync-',
        files: { 'config.json': config },
        initialCommit: true,
      }),
    ).dir;
  }

  /**
   * Fetch giả trả 200 với ETag cố định.
   * @returns Fetcher dùng cho syncSchemas.
   */
  const okFetch = (): typeof fetch => async () =>
    new Response('{"type": "object"}', {
      headers: { etag: '"v1"' },
      status: 200,
    });

  it('downloads cold, replays from cache on 304 and prunes unreferenced files', async () => {
    const root = tempRepo(),
      cacheDir = join(root, 'cache'),
      options = { manifest: emptyManifest, root, cacheDir, env: gitEnv() };

    const first = await syncSchemas({ ...options, fetchFn: okFetch() });

    expect(first.entries).toEqual([
      {
        file: 'draft-07-schema.json',
        status: 'downloaded',
        url: 'https://json-schema.org/draft-07/schema',
      },
    ]);
    expect(first.catalogPath).toBe(join(root, '.schemas', 'catalog.json'));
    expect(
      await readFile(join(root, '.schemas', 'draft-07-schema.json'), 'utf8'),
    ).toBe('{"type": "object"}');

    // Lần hai gửi If-None-Match từ state.json và nhận 304 nên không tải body.
    let calls = 0;

    const etagFetch: typeof fetch = async (_input, init) => {
      calls += 1;
      expect((init?.headers as Record<string, string>)['if-none-match']).toBe(
        '"v1"',
      );

      return new Response(null, { status: 304 });
    };

    const second = await syncSchemas({ ...options, fetchFn: etagFetch });

    expect(second.entries[0]?.status).toBe('unchanged');
    expect(calls).toBe(1);

    // File không còn tham chiếu bị prune; catalog.json không bao giờ bị prune.
    await writeFile(join(root, '.schemas', 'orphan.json'), '{}');

    const third = await syncSchemas({ ...options, fetchFn: okFetch() });

    expect(third.pruned).toEqual(['orphan.json']);
  });

  it('serves stale cache content when the network fails', async () => {
    const root = tempRepo(),
      cacheDir = join(root, 'cache'),
      options = { manifest: emptyManifest, root, cacheDir, env: gitEnv() };

    await syncSchemas({ ...options, fetchFn: okFetch() });

    const stale = await syncSchemas({
      ...options,
      fetchFn: async () => {
        throw new Error('network down');
      },
    });

    expect(stale.entries[0]?.status).toBe('stale');
    expect(
      await readFile(join(root, '.schemas', 'draft-07-schema.json'), 'utf8'),
    ).toBe('{"type": "object"}');
  });

  it('treats http errors and a corrupt state file as cache misses', async () => {
    const root = tempRepo(),
      cacheDir = join(root, 'cache'),
      options = { manifest: emptyManifest, root, cacheDir, env: gitEnv() };

    await syncSchemas({ ...options, fetchFn: okFetch() });

    // Lỗi HTTP (404) cũng là stale nên nội dung cũ vẫn giữ nguyên.
    const notFound = await syncSchemas({
      ...options,
      fetchFn: async () => new Response(null, { status: 404 }),
    });

    expect(notFound.entries[0]?.status).toBe('stale');

    // state.json hỏng → coi như chưa có cache: tải lại từ đầu.
    await writeFile(join(cacheDir, 'state.json'), 'not-json');

    const fresh = await syncSchemas({ ...options, fetchFn: okFetch() });

    expect(fresh.entries[0]?.status).toBe('downloaded');
  });

  it('falls back to If-Modified-Since without ETag and survives an outage with an empty cache', async () => {
    const root = tempRepo(),
      cacheDir = join(root, 'cache'),
      options = { manifest: emptyManifest, root, cacheDir, env: gitEnv() };

    // Mạng lỗi ngay từ đầu, cache trống: stale và không ghi file nào.
    const cold = await syncSchemas({
      ...options,
      fetchFn: async () => {
        throw new Error('network down');
      },
    });

    expect(cold.entries[0]?.status).toBe('stale');
    expect(cold.pruned).toEqual([]);

    // Server chỉ trả Last-Modified: lần sync sau phải gửi If-Modified-Since.
    let seen: string | undefined;

    const lastModifiedFetch: typeof fetch = async (_input, init) => {
      seen = (init?.headers as Record<string, string>)['if-modified-since'];

      return new Response('{"type": "object"}', {
        headers: { 'last-modified': 'yesterday' },
        status: 200,
      });
    };

    await syncSchemas({ ...options, fetchFn: lastModifiedFetch });
    await syncSchemas({ ...options, fetchFn: lastModifiedFetch });
    expect(seen).toBe('yesterday');
  });

  // Pin file không có key nào trong catalog trỏ tới vẫn phải sống sót qua
  // prune vì file repo khai báo relative path.
  it('keeps pinned files in .schemas even though they stay out of the catalog', async () => {
    const root = tempRepo(),
      cacheDir = join(root, 'cache'),
      options = {
        manifest: manifestWithSchemas([
          {
            file: 'pinned.json',
            url: 'https://example.com/v{{version}}/pinned.json',
          },
        ]),
        root,
        cacheDir,
        env: gitEnv(),
      };

    await syncSchemas({ ...options, fetchFn: okFetch() });

    // Pin file không có key nào trong catalog khai báo trỏ tới, nên prune không
    // được xóa nó.
    const second = await syncSchemas({ ...options, fetchFn: okFetch() });

    expect(second.pruned).toEqual([]);
    expect(await readFile(join(root, '.schemas', 'pinned.json'), 'utf8')).toBe(
      '{"type": "object"}',
    );
  });

  it('downloads http $ref dependencies of fetched schemas into the catalog', async () => {
    const root = tempRepo('{"$schema": "https://a.com/parent", "x": 1}\n'),
      cacheDir = join(root, 'cache');

    const parent = JSON.stringify({
      $id: 'https://a.com/parent',
      oneOf: [{ $ref: 'meta/child' }],
    });

    const fetchFn: typeof fetch = async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;

      // Conditional GET: server trả 304 khi client gửi validator đã biết.
      if (
        (init?.headers as Record<string, string> | undefined)?.[
          'if-none-match'
        ] !== undefined
      ) {
        return new Response(null, { status: 304 });
      }

      return new Response(
        url === 'https://a.com/parent'
          ? parent
          : '{"$id": "https://a.com/meta/child"}',
        { headers: { etag: '"dep-v1"' }, status: 200 },
      );
    };

    const result = await syncSchemas({
      manifest: emptyManifest,
      root,
      cacheDir,
      env: gitEnv(),
      fetchFn,
    });

    expect(result.entries.map(({ url }) => url)).toEqual([
      'https://a.com/parent',
      'https://a.com/meta/child',
    ]);
    expect(
      await readFile(join(root, '.schemas', 'meta-child.json'), 'utf8'),
    ).toBe('{"$id": "https://a.com/meta/child"}');

    // Lần sync sau replays dep từ cache nên không đụng mạng lại.
    const second = await syncSchemas({
      manifest: emptyManifest,
      root,
      cacheDir,
      env: gitEnv(),
      fetchFn,
    });

    expect(second.entries.map(({ status }) => status)).toEqual([
      'unchanged',
      'unchanged',
    ]);
  });

  it('keeps usable .schemas content when the cache file is torn and the network fails, then self-repairs', async () => {
    const root = tempRepo(),
      cacheDir = join(root, 'cache'),
      options = { manifest: emptyManifest, root, cacheDir, env: gitEnv() };

    // Server có ETag: trả 304 khi client gửi if-none-match, 200 kèm nội dung
    // khi không gửi — để lộ đúng poison 304-cho-content-cụt.
    const conditionalFetch: typeof fetch = async (_input, init) => {
      if (
        (init?.headers as Record<string, string> | undefined)?.[
          'if-none-match'
        ] !== undefined
      ) {
        return new Response(null, { status: 304 });
      }

      return new Response('{"type": "object"}', {
        headers: { etag: '"v1"' },
        status: 200,
      });
    };

    await syncSchemas({ ...options, fetchFn: conditionalFetch });

    // Mô phỏng torn write: content bị cắt cụt còn ETag valid trong state —
    // chính trạng thái non-atomic write có thể để lại.
    const contentPath = join(
      cacheDir,
      `${createHash('sha256').update('https://json-schema.org/draft-07/schema').digest('hex').slice(0, 16)}.json`,
    );

    await writeFile(contentPath, '');

    const stale = await syncSchemas({
      ...options,
      fetchFn: async () => {
        throw new Error('network down');
      },
    });

    // Mạng lỗi + cache cụt: .schemas giữ nguyên bản đang dùng được.
    expect(stale.entries[0]?.status).toBe('stale');
    expect(
      await readFile(join(root, '.schemas', 'draft-07-schema.json'), 'utf8'),
    ).toBe('{"type": "object"}');

    // Mạng lên lại: ETag đã bị dọn (content rỗng coi như không có cache) nên
    // tải lại 200 và cache tự sửa, không kẹt 304 cho byte cụt mãi mãi.
    const repaired = await syncSchemas({
      ...options,
      fetchFn: conditionalFetch,
    });

    expect(repaired.entries[0]?.status).toBe('downloaded');
    expect(await readFile(contentPath, 'utf8')).toBe('{"type": "object"}');
    expect(
      await readFile(join(root, '.schemas', 'draft-07-schema.json'), 'utf8'),
    ).toBe('{"type": "object"}');
  });

  it('does not prune .schemas files when a sync ends stale (cache wiped, network down)', async () => {
    const root = tempRepo('{"$schema": "https://a.com/parent", "x": 1}\n'),
      cacheDir = join(root, 'cache');

    const parent = JSON.stringify({
      $id: 'https://a.com/parent',
      oneOf: [{ $ref: 'meta/child' }],
    });

    const fetchFn: typeof fetch = async (input) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;

      return url === 'https://a.com/parent'
        ? new Response(parent, { headers: { etag: '"p"' }, status: 200 })
        : new Response('{"$id": "https://a.com/meta/child"}', {
            headers: { etag: '"c"' },
            status: 200,
          });
    };

    await syncSchemas({
      manifest: emptyManifest,
      root,
      cacheDir,
      env: gitEnv(),
      fetchFn,
    });

    expect(
      await readFile(join(root, '.schemas', 'meta-child.json'), 'utf8'),
    ).toBe('{"$id": "https://a.com/meta/child"}');

    // Xóa cache chung + mất mạng: entry $ref dep không bao giờ vào keep-set
    // (fetch và cache read đều fail) nên prune phải bị bỏ hẳn, nếu không
    // meta-child.json đang chạy tốt bị xóa.
    await rm(cacheDir, { recursive: true, force: true });

    const second = await syncSchemas({
      manifest: emptyManifest,
      root,
      cacheDir,
      env: gitEnv(),
      fetchFn: async () => {
        throw new Error('network down');
      },
    });

    expect(second.entries.every((entry) => entry.status === 'stale')).toBe(
      true,
    );
    expect(second.pruneSkipped).toBe(true);
    expect(second.pruned).toEqual([]);
    expect(
      await readFile(join(root, '.schemas', 'meta-child.json'), 'utf8'),
    ).toBe('{"$id": "https://a.com/meta/child"}');
    expect(await readFile(join(root, '.schemas', 'parent.json'), 'utf8')).toBe(
      parent,
    );
  });

  it('prunes unreferenced files when a stale entry still has usable cached content', async () => {
    const root = tempRepo(),
      cacheDir = join(root, 'cache'),
      options = { manifest: emptyManifest, root, cacheDir, env: gitEnv() };

    await syncSchemas({ ...options, fetchFn: okFetch() });

    // File của repo đã bỏ tham chiếu: không còn entry nào giữ nó.
    await writeFile(join(root, '.schemas', 'orphan.json'), '{}');

    // Mạng lỗi nhưng cache còn nội dung: keep-set vẫn đầy đủ nên prune phải
    // chạy — không để một entry stale vĩnh viễn (server chết vĩnh viễn) chặn
    // dọn rác .schemas mãi mãi.
    const stale = await syncSchemas({
      ...options,
      fetchFn: async () => {
        throw new Error('network down');
      },
    });

    expect(stale.entries[0]?.status).toBe('stale');
    expect(stale.pruneSkipped).toBe(false);
    expect(stale.pruned).toEqual(['orphan.json']);
    expect(
      await readFile(join(root, '.schemas', 'draft-07-schema.json'), 'utf8'),
    ).toBe('{"type": "object"}');
  });
});
