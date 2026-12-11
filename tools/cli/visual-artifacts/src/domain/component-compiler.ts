import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { compileScript, parse } from '@vue/compiler-sfc';
import { type Plugin, build as esbuildBuild } from 'esbuild';
import { errorMessage } from '@workspace/process';
import { compile as compileTailwind } from 'tailwindcss';

import {
  UI_COMPONENT_COMPILE_FAILED,
  UI_COMPONENT_PROP_UNKNOWN,
  UI_COMPONENT_UNKNOWN,
} from './codes';
import { ArtifactError } from './errors';
import { PINNED_RUNTIME_MARK_LINE } from './html';
import type { Finding } from './types';

export const UI_FOUNDATION_ROOT = 'libs/foundation/ui-foundation';
export const UI_FOUNDATION_INDEX = join(UI_FOUNDATION_ROOT, 'src/index.ts');
export const FOUNDATION_CSS = join(
  UI_FOUNDATION_ROOT,
  'src/styles/foundation.css',
);
const UI_COMPONENT_ROOTS = ['libs/ui/primitives', 'libs/ui/composites'];
const DEFAULT_TAILWIND_ENTRY = 'tailwindcss/index.css';

export interface UiComponentLocation {
  readonly name: string;
  readonly importPath: string;
  readonly sfcPath: string;
  readonly variantsPath: string | undefined;
}

export interface VariantAxis {
  readonly prop: string;
  readonly values: readonly string[];
}

export interface RuntimePropDoc {
  readonly name: string;
  readonly types: readonly string[];
  readonly required: boolean;
  readonly defaultValue?: string | number | boolean;
}

const PRODUCTION_DEFINES: Record<string, string> = {
  'process.env.NODE_ENV': '"production"',
  __VUE_OPTIONS_API__: 'false',
  __VUE_PROD_DEVTOOLS__: 'false',
  __VUE_PROD_HYDRATION_MISMATCH_DETAILS__: 'false',
};

function requireHere(): NodeJS.Require {
  return createRequire(import.meta.url);
}

function resolveDependency(specifier: string): string {
  try {
    return requireHere().resolve(specifier);
  } catch (error) {
    throw new ArtifactError(
      `cannot resolve build-time dependency ${specifier}: ${errorMessage(error)}`,
    );
  }
}

function pascalCase(value: string): string {
  return value
    .split('-')
    .map((segment) =>
      segment === '' || segment[0] === undefined
        ? ''
        : segment[0].toUpperCase() + segment.slice(1),
    )
    .join('');
}

function componentDisplayName(dirnameName: string, sfcSource: string): string {
  const declared = /defineOptions\(\{\s*name:\s*'([^']+)'/u.exec(sfcSource);
  return declared?.[1] ?? `Ecoma${pascalCase(dirnameName)}`;
}

function componentImportPath(
  workspaceRoot: string,
  projectDir: string,
): string {
  const manifestPath = join(workspaceRoot, projectDir, 'project.json');
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(manifestPath, 'utf8'));
  } catch (error) {
    throw new ArtifactError(
      `cannot read component manifest ${manifestPath}: ${errorMessage(error)}`,
    );
  }
  const name = (parsed as { name?: unknown }).name;
  if (typeof name !== 'string' || name === '') {
    throw new ArtifactError(`component manifest ${manifestPath} has no name`);
  }
  return `@workspace/${name}`;
}

export function discoverUiComponents(
  workspaceRoot: string,
): UiComponentLocation[] {
  const locations: UiComponentLocation[] = [];
  for (const root of UI_COMPONENT_ROOTS) {
    const absoluteRoot = join(workspaceRoot, root);
    if (!existsSync(absoluteRoot)) {
      continue;
    }
    for (const entry of readdirSync(absoluteRoot, { withFileTypes: true })) {
      if (!entry.isDirectory()) {
        continue;
      }
      const libDir = join(absoluteRoot, entry.name, 'src/lib');
      const sfcPath = join(libDir, `${entry.name}.vue`);
      if (!existsSync(sfcPath)) {
        continue;
      }
      const variantsPath = join(libDir, `${entry.name}.variants.ts`);
      const source = readFileSync(sfcPath, 'utf8');
      locations.push({
        name: componentDisplayName(entry.name, source),
        importPath: componentImportPath(workspaceRoot, join(root, entry.name)),
        sfcPath,
        variantsPath: existsSync(variantsPath) ? variantsPath : undefined,
      });
    }
  }
  locations.sort((left, right) => left.name.localeCompare(right.name));
  return locations;
}

export function extractVariantAxes(variantsSource: string): VariantAxis[] {
  const axes: VariantAxis[] = [];
  const blockPattern =
    /(?:^|\n)const\s+([A-Za-z][A-Za-z0-9]*Classes)\s*=\s*\{([\s\S]*?)\n\}\s*as\s+const/gu;
  for (const match of variantsSource.matchAll(blockPattern)) {
    const exportName = match[1] ?? '';
    const body = match[2] ?? '';
    const values: string[] = [];
    for (const line of body.split('\n')) {
      const trimmed = line.trim();
      if (trimmed === '' || trimmed.startsWith('//')) {
        continue;
      }
      const key = /^(?:'((?:[^'\\]|\\.)*)'|([A-Za-z][A-Za-z0-9-]*))\s*:/u.exec(
        trimmed,
      );
      if (key === null) {
        continue;
      }
      const value = key[1] ?? key[2] ?? '';
      values.push(value.replaceAll('\\', ''));
    }
    if (values.length === 0) {
      throw new ArtifactError(
        `variants block ${exportName} has no readable keys; keep one key per line inside the object literal`,
      );
    }
    axes.push({ prop: exportName.replace(/Classes$/u, ''), values });
  }
  return axes;
}

export function describeRuntimeProps(props: unknown): RuntimePropDoc[] {
  if (props === null || typeof props !== 'object') {
    return [];
  }
  const docs: RuntimePropDoc[] = [];
  for (const [name, declaration] of Object.entries(
    props as Record<string, unknown>,
  )) {
    if (declaration === null || typeof declaration !== 'object') {
      docs.push({ name, types: [], required: false });
      continue;
    }
    const shape = declaration as {
      type?: unknown;
      required?: unknown;
      default?: unknown;
    };
    const typeList: readonly unknown[] =
      shape.type === undefined
        ? []
        : Array.isArray(shape.type)
          ? shape.type
          : [shape.type];
    const types = typeList.map((type) =>
      typeof type === 'function' ? type.name : String(type),
    );
    const defaultValue =
      typeof shape.default === 'string' ||
      typeof shape.default === 'number' ||
      typeof shape.default === 'boolean'
        ? shape.default
        : undefined;
    docs.push(
      defaultValue === undefined
        ? { name, types, required: shape.required === true }
        : {
            name,
            types,
            required: shape.required === true,
            defaultValue,
          },
    );
  }
  return docs;
}

function scopeIdFor(sfcPath: string): string {
  return `va${createHash('sha256').update(sfcPath).digest('hex').slice(0, 8)}`;
}

const DOM_HTML_INJECTION_PATTERN =
  /\b(?:innerHTML|outerHTML)\s*[:=](?!=)|\binsertAdjacentHTML\s*\(/u;

export function compileSfcModule(
  sfcPath: string,
  workspaceRoot: string,
): { readonly name: string; readonly code: string } {
  let source: string;
  try {
    source = readFileSync(sfcPath, 'utf8');
  } catch (error) {
    throw new ArtifactError(
      `cannot read component source ${sfcPath}: ${errorMessage(error)}`,
    );
  }
  const { descriptor, errors } = parse(source, { filename: sfcPath });
  if (errors.length > 0) {
    throw new ArtifactError(
      `cannot parse component ${sfcPath}: ${errors.map((error) => error.message).join('; ')}`,
    );
  }
  const id = scopeIdFor(relative(workspaceRoot, sfcPath));
  let compiled: { content: string };
  try {
    compiled = compileScript(descriptor, {
      id,
      inlineTemplate: true,
      templateOptions: { filename: sfcPath, id },
      genDefaultAs: '__VA_DEFAULT__',
      fs: {
        fileExists: (path: string) => existsSync(path),
        readFile: (path: string) => readFileSync(path, 'utf8'),
      },
    });
  } catch (error) {
    throw new ArtifactError(
      `cannot compile component ${sfcPath}: ${errorMessage(error)}`,
    );
  }
  const injection = DOM_HTML_INJECTION_PATTERN.exec(compiled.content);
  if (injection !== null) {
    throw new ArtifactError(
      `component ${basename(sfcPath, '.vue')} writes DOM HTML through ${injection[0].trim()}; the HTML validator treats innerHTML, outerHTML and insertAdjacentHTML as restricted sinks and v-html compiles to an innerHTML write`,
    );
  }
  return {
    name: componentDisplayName(basename(sfcPath, '.vue'), source),
    code: `${compiled.content}\nexport default __VA_DEFAULT__;\n`,
  };
}

export function canonicalAliases(
  workspaceRoot: string,
): Record<string, string> {
  const aliases: Record<string, string> = {
    vue: resolveDependency('vue/dist/vue.runtime.esm-bundler.js'),
    '@vue/server-renderer': resolveDependency(
      '@vue/server-renderer/dist/server-renderer.esm-bundler.js',
    ),
    '@workspace/ui-foundation': join(workspaceRoot, UI_FOUNDATION_INDEX),
  };
  for (const location of discoverUiComponents(workspaceRoot)) {
    aliases[location.importPath] = join(
      dirname(location.sfcPath),
      '..',
      'index.ts',
    );
  }
  return aliases;
}

function esbuildError(label: string, error: unknown): ArtifactError {
  return new ArtifactError(`${label}: ${errorMessage(error)}`);
}

function compiledModuleCode(
  workspaceRoot: string,
  location: UiComponentLocation,
  slug: string,
): string {
  const compiled = compileSfcModule(location.sfcPath, workspaceRoot);
  const base = basename(location.sfcPath, '.vue');
  return compiled.code.replaceAll(`./${base}.variants`, `./${slug}.variants`);
}

function localImportPlugin(origins: ReadonlyMap<string, string>): Plugin {
  return {
    name: 'va-sfc-local-imports',
    setup(build) {
      build.onResolve({ filter: /^\.\// }, (args) => {
        if (/^\.\/mod-\d+(\.variants)?$/u.test(args.path)) {
          return undefined;
        }
        const slug = basename(args.importer).replace(/\.ts$/u, '');
        const originDir = origins.get(slug);
        if (originDir === undefined) {
          return undefined;
        }
        for (const candidate of [
          args.path,
          `${args.path}.ts`,
          join(args.path, 'index.ts'),
        ]) {
          const candidatePath = resolve(originDir, candidate);
          if (existsSync(candidatePath)) {
            return { path: candidatePath };
          }
        }
        return undefined;
      });
    },
  };
}

const SSR_EVALUATOR_ENTRY = (moduleSlugs: readonly string[]): string => `
import { createSSRApp, h } from 'vue';
import { renderToString } from '@vue/server-renderer';
${moduleSlugs.map((slug, index) => `import mod${index} from './${slug}';`).join('\n')}
const REGISTRY = {
${moduleSlugs.map((slug, index) => `  '__VA_NAME_${index}__': mod${index},`).join('\n')}
};
export function listComponents() {
  return Object.keys(REGISTRY);
}
export function propsOf(name) {
  const component = REGISTRY[name];
  return component === undefined ? undefined : (component.props ?? undefined);
}
export async function renderExample(name, props, slots) {
  const component = REGISTRY[name];
  if (component === undefined) {
    throw new Error('unknown component ' + name);
  }
  const slotFns = slots === undefined
    ? undefined
    : Object.fromEntries(Object.entries(slots).map(([key, value]) => [key, () => value]));
  const app = createSSRApp({ render: () => h(component, props, slotFns) });
  app.config.errorHandler = function () {};
  const html = await renderToString(app);
  let result = html;
  for (const [marker, replacement] of SSR_MARKERS) {
    result = result.replaceAll(marker, replacement);
  }
  return result;
}
function specToVnode(spec) {
  if (typeof spec === 'string') {
    return spec;
  }
  const component = REGISTRY[spec.component];
  if (component === undefined) {
    throw new Error('unknown component ' + spec.component);
  }
  const children = spec.children === undefined
    ? undefined
    : spec.children.map(specToVnode);
  return h(component, spec.props ?? {}, children);
}
export async function renderSpec(spec) {
  const app = createSSRApp({ render: () => specToVnode(spec) });
  app.config.errorHandler = function () {};
  const html = await renderToString(app);
  let result = html;
  for (const [marker, replacement] of SSR_MARKERS) {
    result = result.replaceAll(marker, replacement);
  }
  return result;
}
const SSR_MARKERS = [['<!--[-->', ''], ['<!--]-->', ''], ['<!--v-if-->', '']];
`;

export interface ComponentWorkspace {
  readonly components: readonly UiComponentLocation[];
  propsOf(name: string): RuntimePropDoc[] | undefined;
  renderToString(
    name: string,
    props: Record<string, unknown>,
    slots?: Record<string, string>,
  ): Promise<string>;
  renderSpec(spec: unknown): Promise<string>;
  close(): void;
}

export async function openComponentWorkspace(
  workspaceRoot: string,
  requestedNames?: readonly string[],
): Promise<ComponentWorkspace> {
  const all = discoverUiComponents(workspaceRoot);
  const selected =
    requestedNames === undefined
      ? all
      : all.filter((location) => requestedNames.includes(location.name));
  if (requestedNames !== undefined) {
    const known = new Set(all.map((location) => location.name));
    const unknown = requestedNames.filter((name) => !known.has(name));
    if (unknown.length > 0) {
      throw new ArtifactError(
        `unknown ui components: ${unknown.join(', ')} (known: ${all.map((location) => location.name).join(', ')})`,
      );
    }
  }
  if (selected.length === 0) {
    throw new ArtifactError('no ui components discovered under libs/ui');
  }
  const tempRoot = mkdtempSync(join(tmpdir(), 'va-ui-components-'));
  const moduleSlugs: string[] = [];
  const origins = new Map(
    selected.map((location, index) => [
      `mod-${index}`,
      dirname(location.sfcPath),
    ]),
  );
  try {
    for (const [index, location] of selected.entries()) {
      const slug = `mod-${index}`;
      writeFileSync(
        join(tempRoot, `${slug}.ts`),
        compiledModuleCode(workspaceRoot, location, slug),
        'utf8',
      );
      if (location.variantsPath !== undefined) {
        copyFileSync(
          location.variantsPath,
          join(tempRoot, `${slug}.variants.ts`),
        );
      }
      moduleSlugs.push(slug);
    }
    const entry = SSR_EVALUATOR_ENTRY(moduleSlugs).replaceAll(
      /'__VA_NAME_(\d+)__'/gu,
      (_match, index: string) => `'${selected[Number(index)]?.name ?? ''}'`,
    );
    const outfile = join(tempRoot, 'evaluator.mjs');
    try {
      await esbuildBuild({
        stdin: { contents: entry, loader: 'ts', resolveDir: tempRoot },
        outfile,
        bundle: true,
        platform: 'node',
        format: 'esm',
        sourcemap: false,
        logLevel: 'silent',
        legalComments: 'none',
        alias: canonicalAliases(workspaceRoot),
        define: PRODUCTION_DEFINES,
        nodePaths: [join(workspaceRoot, 'node_modules')],
        plugins: [localImportPlugin(origins)],
      });
    } catch (error) {
      throw esbuildError('component evaluator bundle failed', error);
    }
    const evaluator = (await import(pathToFileURL(outfile).href)) as {
      listComponents(): string[];
      propsOf(name: string): unknown;
      renderExample(
        name: string,
        props: Record<string, unknown>,
        slots?: Record<string, string>,
      ): Promise<string>;
      renderSpec(spec: unknown): Promise<string>;
    };
    return {
      components: selected,
      propsOf(name: string) {
        const raw = evaluator.propsOf(name);
        return raw === undefined ? undefined : describeRuntimeProps(raw);
      },
      renderToString: (name, props, slots) =>
        evaluator.renderExample(name, props, slots),
      renderSpec: (spec) => evaluator.renderSpec(spec),
      close() {
        rmSync(tempRoot, { recursive: true, force: true });
      },
    };
  } catch (error) {
    rmSync(tempRoot, { recursive: true, force: true });
    throw error;
  }
}

const LIVE_RUNTIME_ENTRY = (moduleSlugs: readonly string[]): string => `
import { createApp, h, reactive } from 'vue';
${moduleSlugs.map((slug, index) => `import mod${index} from './${slug}';`).join('\n')}
const REGISTRY = {
${moduleSlugs.map((slug, index) => `  '__VA_NAME_${index}__': mod${index},`).join('\n')}
};
function specToVnode(spec) {
  if (typeof spec === 'string') {
    return spec;
  }
  const component = REGISTRY[spec.component];
  if (component === undefined) {
    throw new Error('unknown component ' + spec.component);
  }
  const children = spec.children === undefined
    ? undefined
    : spec.children.map(specToVnode);
  return h(component, spec.props ?? {}, children);
}
function staticNodesToVnode(nodes) {
  return h('div', { class: 'va-live-screen' }, nodes.map(specToVnode));
}
function screenToVnode(screen) {
  return screen.render.kind === 'live'
    ? specToVnode(screen.render.tree)
    : staticNodesToVnode(screen.render.nodes);
}
function boot() {
  const payloadElement = document.getElementById('va-payload');
  const stage = document.getElementById('va-stage');
  if (payloadElement === null || stage === null) {
    return;
  }
  const payload = JSON.parse(payloadElement.textContent);
  function currentScreen(id) {
    const screen = payload.screens.find((candidate) => candidate.id === id);
    if (screen === undefined) {
      throw new Error('unknown screen ' + id);
    }
    return screen;
  }
  const state = reactive({ current: payload.startScreen });
  const app = createApp({
    render: () => screenToVnode(currentScreen(state.current)),
  });
  app.config.warnHandler = () => {};
  app.mount(stage);
  document.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) {
      return;
    }
    const trigger = target.closest('[data-va-go]');
    if (trigger === null) {
      return;
    }
    state.current = trigger.getAttribute('data-va-go');
    Promise.resolve().then(() => {
      const focusTarget = stage.querySelector('[data-va-focus]');
      if (focusTarget !== null) {
        focusTarget.focus();
      } else {
        stage.focus();
      }
    });
  });
}
boot();
`;

export async function buildLiveRuntimeScript(
  workspaceRoot: string,
  requestedNames: readonly string[],
): Promise<string> {
  const all = discoverUiComponents(workspaceRoot);
  const selected = all.filter((location) =>
    requestedNames.includes(location.name),
  );
  const known = new Set(all.map((location) => location.name));
  const unknown = requestedNames.filter((name) => !known.has(name));
  if (unknown.length > 0) {
    throw new ArtifactError(
      `unknown ui components: ${unknown.join(', ')} (known: ${all.map((location) => location.name).join(', ')})`,
    );
  }
  if (selected.length === 0) {
    throw new ArtifactError('live prototype requests no ui components');
  }
  const tempRoot = mkdtempSync(join(tmpdir(), 'va-ui-live-'));
  const origins = new Map(
    selected.map((location, index) => [
      `mod-${index}`,
      dirname(location.sfcPath),
    ]),
  );
  try {
    const moduleSlugs: string[] = [];
    for (const [index, location] of selected.entries()) {
      const slug = `mod-${index}`;
      writeFileSync(
        join(tempRoot, `${slug}.ts`),
        compiledModuleCode(workspaceRoot, location, slug),
        'utf8',
      );
      if (location.variantsPath !== undefined) {
        copyFileSync(
          location.variantsPath,
          join(tempRoot, `${slug}.variants.ts`),
        );
      }
      moduleSlugs.push(slug);
    }
    const entry = LIVE_RUNTIME_ENTRY(moduleSlugs).replaceAll(
      /'__VA_NAME_(\d+)__'/gu,
      (_match, index: string) => `'${selected[Number(index)]?.name ?? ''}'`,
    );
    let code: string;
    try {
      const result = await esbuildBuild({
        stdin: { contents: entry, loader: 'ts', resolveDir: tempRoot },
        bundle: true,
        platform: 'browser',
        format: 'iife',
        minify: true,
        sourcemap: false,
        logLevel: 'silent',
        legalComments: 'none',
        write: false,
        alias: canonicalAliases(workspaceRoot),
        define: PRODUCTION_DEFINES,
        nodePaths: [join(workspaceRoot, 'node_modules')],
        plugins: [localImportPlugin(origins)],
      });
      code = result.outputFiles[0]?.text ?? '';
    } catch (error) {
      throw esbuildError('live runtime bundle failed', error);
    }
    if (code === '') {
      throw new ArtifactError('live runtime bundle produced no output');
    }
    return `${PINNED_RUNTIME_MARK_LINE}\n${code}`;
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
}

function resolveTailwindEntryCss(): string {
  try {
    return requireHere().resolve(DEFAULT_TAILWIND_ENTRY);
  } catch {
    const packageRoot = dirname(
      requireHere().resolve('tailwindcss/package.json'),
    );
    return join(packageRoot, 'index.css');
  }
}

export function collectCssCandidates(sources: readonly string[]): string[] {
  const candidates = new Set<string>();
  for (const source of sources) {
    for (const match of source.matchAll(/\bclass="([^"]*)"/gu)) {
      for (const token of (match[1] ?? '').split(/\s+/u)) {
        if (token !== '') {
          candidates.add(token);
        }
      }
    }
  }
  return [...candidates].sort();
}

export async function compileFoundationCss(
  workspaceRoot: string,
  candidates: readonly string[],
): Promise<string> {
  const foundationPath = join(workspaceRoot, FOUNDATION_CSS);
  let css: string;
  try {
    css = readFileSync(foundationPath, 'utf8');
  } catch (error) {
    throw new ArtifactError(
      `cannot read foundation stylesheet ${foundationPath}: ${errorMessage(error)}`,
    );
  }
  const tailwindEntry = resolveTailwindEntryCss();
  const loadStylesheet = (id: string, base: string) => {
    const path = id === 'tailwindcss' ? tailwindEntry : join(base, id);
    return Promise.resolve({
      path,
      base: dirname(path),
      content: readFileSync(path, 'utf8'),
    });
  };
  let output: string;
  try {
    const compiler = await compileTailwind(css, {
      base: dirname(foundationPath),
      loadStylesheet,
    });
    output = compiler.build([...candidates]);
  } catch (error) {
    throw esbuildError('tailwind compile failed', error);
  }
  return output;
}

export function workspaceRelative(
  workspaceRoot: string,
  absolutePath: string,
): string {
  const rel = relative(workspaceRoot, absolutePath).split('\\').join('/');
  return rel;
}

export interface ComponentReference {
  readonly path: string;
  readonly component: string;
  readonly props?: Record<string, unknown>;
}

export async function checkComponentReferences(
  workspaceRoot: string,
  references: readonly ComponentReference[],
): Promise<Finding[]> {
  const locations = discoverUiComponents(workspaceRoot);
  const byName = new Map(
    locations.map((location) => [location.name, location]),
  );
  const findings: Finding[] = [];
  const wanted = new Set<string>();
  for (const reference of references) {
    if (!byName.has(reference.component)) {
      findings.push({
        code: UI_COMPONENT_UNKNOWN,
        severity: 'error',
        path: reference.path,
        message: `component "${reference.component}" is not declared under libs/ui (known: ${locations.map((location) => location.name).join(', ')})`,
      });
      continue;
    }
    wanted.add(reference.component);
  }
  if (wanted.size === 0) {
    return findings;
  }
  const requested = [...wanted].sort();
  let workspace: ComponentWorkspace;
  try {
    workspace = await openComponentWorkspace(workspaceRoot, requested);
  } catch (error) {
    return [
      ...findings,
      {
        code: UI_COMPONENT_COMPILE_FAILED,
        severity: 'error',
        message: `cannot compile referenced components (${requested.join(', ')}): ${errorMessage(error)}`,
      },
    ];
  }
  try {
    const propsByComponent = new Map<string, readonly RuntimePropDoc[]>();
    for (const name of requested) {
      propsByComponent.set(name, workspace.propsOf(name) ?? []);
    }
    for (const reference of references) {
      const propDocs = propsByComponent.get(reference.component);
      if (propDocs === undefined) {
        continue;
      }
      const known = new Set(propDocs.map((doc) => doc.name));
      for (const key of Object.keys(reference.props ?? {})) {
        if (key.startsWith('data-') || key.startsWith('aria-')) {
          continue;
        }
        if (!known.has(key)) {
          findings.push({
            code: UI_COMPONENT_PROP_UNKNOWN,
            severity: 'error',
            path: reference.path,
            message: `prop "${key}" is not declared by ${reference.component} (known: ${[...known].sort().join(', ') || '(none)'})`,
          });
        }
      }
    }
  } finally {
    workspace.close();
  }
  return findings;
}
