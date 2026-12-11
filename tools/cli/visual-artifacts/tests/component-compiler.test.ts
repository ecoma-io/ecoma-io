import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  buildLiveRuntimeScript,
  canonicalAliases,
  checkComponentReferences,
  compileSfcModule,
  describeRuntimeProps,
  discoverUiComponents,
  extractVariantAxes,
} from '../src/domain/component-compiler';
import { ArtifactError } from '../src/domain/errors';
import { PINNED_RUNTIME_MARK_LINE } from '../src/domain/html';

const WORKSPACE_ROOT = join(import.meta.dirname, '../../../..');
const BUTTON_SFC = join(
  WORKSPACE_ROOT,
  'libs/ui/primitives/button/src/lib/button.vue',
);
const BUTTON_VARIANTS = join(
  WORKSPACE_ROOT,
  'libs/ui/primitives/button/src/lib/button.variants.ts',
);
const BADGE_VARIANTS = join(
  WORKSPACE_ROOT,
  'libs/ui/primitives/badge/src/lib/badge.variants.ts',
);

describe('component SFC compilation', () => {
  it('compiles a real SFC into ES module code without eval or Function', () => {
    const compiled = compileSfcModule(BUTTON_SFC, WORKSPACE_ROOT);
    expect(compiled.name).toBe('EcomaButton');
    expect(compiled.code).not.toMatch(/\beval\(/u);
    expect(compiled.code).not.toMatch(/new Function\(/u);
    expect(compiled.code).not.toMatch(/\bFunction\(/u);
    expect(compiled.code.trimEnd()).toMatch(/export default __VA_DEFAULT__;$/u);
  });

  it('resolves cross-file prop types through the filesystem shim', () => {
    const compiled = compileSfcModule(BUTTON_SFC, WORKSPACE_ROOT);
    expect(compiled.code).toContain('ButtonProps');
    expect(compiled.code).toContain('EcomaButton');
  });

  it('reports a clear error for a missing component file', () => {
    expect(() =>
      compileSfcModule(
        join(WORKSPACE_ROOT, 'libs/ui/missing.vue'),
        WORKSPACE_ROOT,
      ),
    ).toThrow(/cannot read component source/u);
  });
});

describe('component DOM HTML sink gate', () => {
  function compileTempSfc(template: string, script: string): void {
    const dir = mkdtempSync(join(tmpdir(), 'va-compile-gate-'));
    try {
      const sfcPath = join(dir, 'SinkProbe.vue');
      writeFileSync(sfcPath, `${template}\n${script}\n`);
      compileSfcModule(sfcPath, WORKSPACE_ROOT);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it('rejects a component whose template binds v-html', () => {
    expect(() => {
      compileTempSfc(
        '<template><div v-html="markup"></div></template>',
        [
          '<script setup lang="ts">',
          "const markup = '<b>x</b>';",
          '</script>',
        ].join('\n'),
      );
    }).toThrow(/innerHTML/u);
  });

  it('rejects a component whose script assigns innerHTML', () => {
    expect(() => {
      compileTempSfc(
        '<template><div></div></template>',
        [
          '<script setup lang="ts">',
          "const node = document.querySelector('#x');",
          'if (node !== null) {',
          "  node.innerHTML = '<b>x</b>';",
          '}',
          '</script>',
        ].join('\n'),
      );
    }).toThrow(/innerHTML/u);
  });

  it('allows a component that only reads DOM HTML', () => {
    expect(() => {
      compileTempSfc(
        '<template><div></div></template>',
        [
          '<script setup lang="ts">',
          "const node = document.querySelector('#x');",
          'const current = node?.innerHTML;',
          '</script>',
        ].join('\n'),
      );
    }).not.toThrow();
  });
});

describe('canonical runtime aliases', () => {
  it('pins vue to the runtime-only bundler build', () => {
    const aliases = canonicalAliases(WORKSPACE_ROOT);
    expect(aliases.vue).toMatch(/vue\.runtime\.esm-bundler\.js$/u);
    expect(aliases['@vue/server-renderer']).toMatch(
      /server-renderer\.esm-bundler\.js$/u,
    );
  });

  it('avoids the full build that compiles templates with new Function', () => {
    const aliases = canonicalAliases(WORKSPACE_ROOT);
    const runtime = readFileSync(aliases.vue ?? '', 'utf8');
    expect(runtime).not.toContain('new Function(');
  });

  it('maps every discovered component import path to its source index', () => {
    const aliases = canonicalAliases(WORKSPACE_ROOT);
    const locations = discoverUiComponents(WORKSPACE_ROOT);
    expect(locations.length).toBeGreaterThan(0);
    for (const location of locations) {
      const target = aliases[location.importPath];
      expect(target).toBeDefined();
      expect(existsSync(target ?? '')).toBe(true);
    }
  });
});

describe('variant axis extraction', () => {
  it('reads one axis per exported classes block of a real variants file', () => {
    const axes = extractVariantAxes(readFileSync(BUTTON_VARIANTS, 'utf8'));
    expect(axes.map((axis) => axis.prop)).toEqual(['variant', 'size']);
    expect(axes[0]?.values).toHaveLength(6);
    expect(axes[1]?.values).toHaveLength(6);
  });

  it('extracts a single axis for the badge variants file', () => {
    const axes = extractVariantAxes(readFileSync(BADGE_VARIANTS, 'utf8'));
    expect(axes).toHaveLength(1);
    expect(axes[0]?.prop).toBe('variant');
    expect(axes[0]?.values).toEqual([
      'default',
      'secondary',
      'destructive',
      'outline',
    ]);
  });

  it('returns no axes for a source without classes blocks', () => {
    expect(extractVariantAxes('export const nothing = 1;\n')).toEqual([]);
  });

  it('rejects a classes block whose keys cannot be read', () => {
    expect(() =>
      extractVariantAxes('const variantClasses = {\n} as const;\n'),
    ).toThrow(ArtifactError);
  });
});

describe('runtime prop documentation', () => {
  it('describes name, types, required and default value', () => {
    const docs = describeRuntimeProps({
      variant: { type: [String], required: false, default: 'default' },
      size: { type: String, required: true },
    });
    expect(docs).toEqual([
      {
        name: 'variant',
        types: ['String'],
        required: false,
        defaultValue: 'default',
      },
      { name: 'size', types: ['String'], required: true },
    ]);
  });

  it('ignores a missing props object', () => {
    expect(describeRuntimeProps(undefined)).toEqual([]);
    expect(describeRuntimeProps(null)).toEqual([]);
  });
});

describe('component reference validation', () => {
  it('reports an unknown component before compiling anything', async () => {
    const findings = await checkComponentReferences(WORKSPACE_ROOT, [
      { path: 'screens/0/nodes/0', component: 'EcomaMissing' },
    ]);
    expect(findings.map((finding) => finding.code)).toEqual([
      'VA-UI-COMPONENT-UNKNOWN',
    ]);
  });
});

describe('live runtime bundle', () => {
  it('bundles deterministically for the same input', async () => {
    const first = await buildLiveRuntimeScript(WORKSPACE_ROOT, ['EcomaButton']);
    const second = await buildLiveRuntimeScript(WORKSPACE_ROOT, [
      'EcomaButton',
    ]);
    expect(first).toBe(second);
    expect(first.length).toBeGreaterThan(1000);
  });

  it('rejects unknown component names', async () => {
    await expect(
      buildLiveRuntimeScript(WORKSPACE_ROOT, ['EcomaMissing']),
    ).rejects.toThrow(/unknown ui components/u);
  });

  it('marks the pinned runtime portion with the sentinel comment line', async () => {
    const script = await buildLiveRuntimeScript(WORKSPACE_ROOT, [
      'EcomaButton',
    ]);
    expect(script.startsWith(`${PINNED_RUNTIME_MARK_LINE}\n`)).toBe(true);
  });
});
