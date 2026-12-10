import { resolve } from 'node:path';
import { defineConfig, includeIgnoreFile } from 'eslint/config';
import { configs as jsdocConfigs } from 'eslint-plugin-jsdoc';
import tsdoc from 'eslint-plugin-tsdoc';
import { configs as nxConfigs } from '@nx/eslint-plugin';
import css, { type SyntaxExtensionCallback } from '@eslint/css';
import markdown from '@eslint/markdown';
import prettier from 'eslint-config-prettier/flat';
import shell from '@eslint/shell';
import vue from 'eslint-plugin-vue';
import vitest from '@vitest/eslint-plugin';
import { configs as jsonSchemaConfigs } from 'eslint-plugin-json-schema-validator';
import { flatConfigs as importConfigs } from 'eslint-plugin-import-x';
import { configs as tseslintConfigs } from 'typescript-eslint';
import { configs as projectConfiguration } from './tools/plugins/eslint/project-configuration/index.ts';
import { configs as tsconfigPlugin } from './tools/plugins/eslint/tsconfig/index.ts';
import { configs as agentInstructions } from './tools/plugins/eslint/agent-instructions/index.ts';
import { configs as languagePolicy } from './tools/plugins/eslint/language-policy/index.ts';
import { configs as markdownIntegrity } from './tools/plugins/eslint/markdown-integrity/index.ts';
import eslintPluginSql from 'eslint-plugin-sql';
import type { ConfigObject } from 'eslint/config';
import { createConfigForNuxt } from '@nuxt/eslint-config/flat';

// eslint/config không re-export Plugin (chỉ Config/ConfigObject/defineConfig…),
// lấy type qua property của ConfigObject.
type PluginMap = NonNullable<ConfigObject['plugins']>;

const configs: ConfigObject[] = defineConfig(
  includeIgnoreFile(resolve(import.meta.dirname, '.gitignore')),
  ...projectConfiguration.recommended,
  ...tsconfigPlugin.tsconfig,
  {
    files: ['**/tsconfig*.json'],
    rules: {
      'tsconfig/targets-exist': ['error', { ignoredReferences: ['/.nuxt/'] }],
    },
  },
  ...agentInstructions.recommended,
  ...nxConfigs['flat/base'],
  // Cast tường minh: languageOptions của ts-eslint Config (8.74) thiếu index
  // signature mà @eslint/core (eslint 10) đòi, drift type upstream chứ runtime
  // tương thích; bỏ cast khi typescript-eslint tương thích eslint 10.
  ...(nxConfigs['flat/typescript'] as ConfigObject[]),
  // Cùng bệnh với flat/typescript phía trên.
  ...(nxConfigs['flat/javascript'] as ConfigObject[]),
  {
    files: [
      'libs/contexts/**/src/**/*.{ts,cts,mts,tsx,js,cjs,mjs,jsx}',
      'libs/contexts/**/tests/**/*.{ts,cts,mts,tsx,js,cjs,mjs,jsx}',
      'libs/contexts/**/index.ts',
      'libs/foundation/business-primitives/**/src/**/*.{ts,cts,mts,tsx,js,cjs,mjs,jsx}',
      'libs/foundation/business-primitives/**/tests/**/*.{ts,cts,mts,tsx,js,cjs,mjs,jsx}',
      'libs/foundation/business-primitives/**/index.ts',
      'libs/foundation/executor-primitives/**/src/**/*.{ts,cts,mts,tsx,js,cjs,mjs,jsx}',
      'libs/foundation/executor-primitives/**/tests/**/*.{ts,cts,mts,tsx,js,cjs,mjs,jsx}',
      'libs/foundation/executor-primitives/**/index.ts',
    ],
    rules: {
      '@nx/enforce-module-boundaries': [
        'error',
        {
          depConstraints: [
            {
              sourceTag: 'layer:business',
              onlyDependOnLibsWithTags: ['layer:business'],
            },
            {
              sourceTag: 'layer:executor',
              onlyDependOnLibsWithTags: ['layer:business', 'layer:executor'],
            },
            {
              sourceTag: 'layer:infrastructure',
              onlyDependOnLibsWithTags: [
                'layer:business',
                'layer:executor',
                'layer:infrastructure',
              ],
            },
            {
              sourceTag: 'layer:application',
              onlyDependOnLibsWithTags: [
                'layer:business',
                'layer:executor',
                'layer:infrastructure',
                'layer:application',
              ],
            },
            {
              sourceTag: '*',
              onlyDependOnLibsWithTags: ['*'],
            },
          ],
        },
      ],
    },
  },
  // Phần additions của preset `strict` typescript-eslint (không nằm trong
  // recommended), áp dụng cho toàn bộ TS kể cả ngoài typed scope (root config
  // files…). Với typed scope thì strictTypeChecked đã chứa các rule này ở
  // error (kèm no-explicit-any), nên block này là phần còn thiếu cho file
  // non-typed.
  {
    files: ['**/*.ts', '**/*.cts', '**/*.mts', '**/*.tsx'],
    rules: {
      'no-useless-constructor': 'off',
      '@typescript-eslint/no-useless-constructor': 'error',
      // Deprecated ở tseslint 8 (đổi tên thành no-empty-object-type, đã được
      // recommended bật), còn @nx/eslint-plugin flat/typescript vẫn set tên
      // cũ. Tắt tường minh để sạch usedDeprecatedRules.
      '@typescript-eslint/no-empty-interface': 'off',
      '@typescript-eslint/no-dynamic-delete': 'error',
      '@typescript-eslint/no-extraneous-class': 'error',
      '@typescript-eslint/no-invalid-void-type': 'error',
      '@typescript-eslint/no-non-null-asserted-nullish-coalescing': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-require-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/prefer-literal-enum-member': 'error',
      '@typescript-eslint/unified-signatures': 'error',
    },
  },
  ...markdown.configs.recommended,
  // `no-bare-urls` và `table-column-count` chỉ hỗ trợ dialect gfm (tables,
  // autolink là extension GFM ngoài commonmark), nên nâng language cho md;
  // commonmark là tập con của gfm nên các rule đã bật của preset giữ nguyên
  // hành vi. Metadata repo viết theo GFM (table, autolink) nên gfm là dialect
  // trung thực hơn.
  {
    files: ['**/*.md'],
    language: 'markdown/gfm',
    languageOptions: {
      // Frontmatter phải bật tường minh: default không nạp extension nào,
      // khối YAML bị parse thành content và ghép thành setext heading
      // (rule ngôn ngữ sẽ flag description của skill frontmatter).
      frontmatter: 'yaml',
    },
    rules: {
      'markdown/no-bare-urls': 'error',
      'markdown/table-column-count': 'error',
    },
  },
  // no-dead-links cần plugin riêng vì nó đọc target file trên đĩa; rule
  // fragment cùng file vẫn thuộc @eslint/markdown để tránh double-report.
  ...markdownIntegrity.recommended,
  // Shell script: plugin ngôn ngữ chính thức của ESLint (parser bọc mvdan-sh,
  // rule mirror ShellCheck). Recommended config tự scope `files` vào
  // *.sh/*.bash và dùng dialect bash.
  shell.configs.recommended as ConfigObject,
  // Preset không tự đặt `files` và `language`: không scope thì rule css/* dính
  // lên mọi file, còn .css sẽ parse theo JS parser mặc định. Scope thủ công
  // kèm language của plugin; mọi rule của preset đã ở error.
  // customSyntax khai báo at-rule Tailwind v4 mà css-tree không biết: key
  // `atrules` đăng ký tên cho lexer (không thì no-invalid-at-rules flag),
  // key `atrule` nạp consumer parse của `@custom-variant` vì prelude có `&`
  // (nesting selector) mà default prelude parse không chấp nhận.
  {
    ...css.configs.recommended,
    files: ['**/*.css'],
    language: 'css/css',
    languageOptions: {
      customSyntax: (() => ({
        atrules: {
          theme: { prelude: '<ident>' },
          'custom-variant': { prelude: '<ident> ( <any-value> )' },
          source: { prelude: '<string>' },
        },
        atrule: {
          'custom-variant': {
            parse: {
              prelude() {
                return this.createSingleNodeList(
                  this.Raw(this.consumeUntilLeftCurlyBracketOrSemicolon, true),
                );
              },
            },
          },
        },
      })) satisfies SyntaxExtensionCallback,
    },
  },
  // css/no-invalid-properties chỉ resolve var() trong cùng AST file; class
  // motion của Foundation trong foundation.css tiêu thụ token khai báo ở
  // tokens.css (import trước trong chính file này) — theo thiết kế, không phải
  // biến lạc. Nới allowUnknownVariables đúng scope file đó; phần còn lại của
  // workspace vẫn validate giá trị var chặt.
  {
    files: ['libs/foundation/ui-foundation/src/styles/foundation.css'],
    rules: {
      'css/no-invalid-properties': ['error', { allowUnknownVariables: true }],
    },
  },
  // Preset không scope `files` cho rule `no-invalid` → chạy cả lên .md qua
  // processor của @eslint/markdown, crash trên ESLint 10 (parserServices undefined).
  // Scope thủ công vào file json/yaml/toml thật.
  ...jsonSchemaConfigs.recommended.slice(0, -1),
  // Typed linting: strictTypeChecked + projectService (mỗi project có
  // tsconfig solution riêng). Scope theo thư mục gốc có tsconfig; apps/ được
  // config riêng (apps/webs/*/eslint.config.ts, nearest-config-wins nên root
  // config không với tới được); mở rộng glob khi libs/contexts/, libs/foundation/
  // mở rộng thêm project mới xuất hiện. Root config files nằm ngoài glob nên chỉ
  // nhận lint non-typed
  // (projectService không resolve được file không thuộc tsconfig nào).
  ...defineConfig({
    files: [
      'tools/**/*.{ts,mts}',
      'libs/ui/**/*.{ts,mts}',
      'libs/foundation/ui-foundation/**/*.{ts,mts}',
      'libs/contexts/**/*.{ts,mts}',
      'libs/foundation/business-primitives/**/*.{ts,mts}',
      'libs/foundation/executor-primitives/**/*.{ts,mts}',
    ],
    extends: tseslintConfigs.strictTypeChecked,
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      // Deprecation gate cho API của deps (vd toThrowError vitest 4): 0 vi
      // phạm sau batch fix. Rule đọc tag @deprecated trong .d.ts, nên nếu
      // bump
      // TS/deps tạo ồn false-positive thì disable theo site kèm lý do, không
      // hạ severity toàn cục.
      '@typescript-eslint/no-deprecated': 'error',
      // number trong template literal là idiom, nên 0 vi phạm với option này.
      '@typescript-eslint/restrict-template-expressions': [
        'error',
        { allowNumber: true },
      ],
      // Type-only import tường minh: chứng tỏ import không có runtime side
      // effect, giúp bundler loại import khỏi output. apps/webs/* đã nhận qua
      // config Nuxt, bật tại đây để đồng bộ với app.
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      // Import value chỉ để dùng type → thay bằng import type.
      '@typescript-eslint/no-import-type-side-effects': 'error',
      // Switch trên union type phải xử lý đủ case (hoặc có default tường
      // minh) để bảo vệ domain code dùng discriminated union.
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      // a && a.b → a?.b; x || y?.z → x ?? y?.z, tức đọc nhanh hơn, cùng ngữ
      // nghĩa cho scope này (đã đánh giá: không dùng || với falsy-meaningful
      // nên prefer-nullish-coalescing đầy đủ vẫn để sau).
      '@typescript-eslint/prefer-optional-chain': 'error',
      // findIndex+index → find. Behavior-preserving, đọc rõ ý đồ hơn.
      '@typescript-eslint/prefer-find': 'error',
      // obj['key'] → obj.key khi key là identifier hợp lệ.
      '@typescript-eslint/dot-notation': 'error',
    },
  }),
  // Tầng extract của code-analysis (archify fork): port jest-light kiểu trung
  // gian từ upstream + vendor pyright. tsconfig.migrated.json không thỏa
  // strictNullChecks nên các rule typed của projectService không chạy đúng ở
  // đây, nên tắt typed linting cho tầng này (theo kế hoạch migration: typed
  // linting sẽ bật lại khi tầng này được migrate hết sang strict). Các rule
  // non-typed vẫn chạy bình thường phía trên.
  ...defineConfig({
    files: ['tools/cli/archify/src/code-analysis/extract/**/*.{ts,mts}'],
    extends: [tseslintConfigs.disableTypeChecked],
  }),
  // schema-resolver được plugin json-schema-validator nạp lúc runtime qua
  // native type-stripping và là file loose không thuộc tsconfig project nào;
  // projectService không resolve được nó nên tắt typed linting thay vì lập
  // cả một project tsconfig cho một file. Non-typed rules vẫn chạy.
  ...defineConfig({
    files: ['tools/plugins/eslint/schema-resolver.ts'],
    extends: [tseslintConfigs.disableTypeChecked],
  }),
  // Test files (trong typed scope): require-await trong mock implements
  // interface async là pattern cố hữu. Scope bó trong typed glob vì rule typed
  // không chạy được trên file ngoài typed scope.
  {
    files: [
      'tools/**/*.{test,spec}.?(c|m)[jt]s?(x)',
      'libs/ui/**/*.{test,spec}.?(c|m)[jt]s?(x)',
      'libs/foundation/ui-foundation/**/*.{test,spec}.?(c|m)[jt]s?(x)',
      'libs/contexts/**/*.{test,spec}.?(c|m)[jt]s?(x)',
      'libs/foundation/business-primitives/**/*.{test,spec}.?(c|m)[jt]s?(x)',
      'libs/foundation/executor-primitives/**/*.{test,spec}.?(c|m)[jt]s?(x)',
    ],
    rules: {
      '@typescript-eslint/require-await': 'off',
    },
  },
  // Stories: `expect` của `storybook/test` typedef matcher qua
  // `PromisifyObject<JestAssertion>`, nên mọi `expect(x).toBe(y)` đều
  // `Promise<void>` về mặt type dù đồng bộ khi chạy, khiến
  // no-floating-promises flag mọi assertion. Off có phạm vi cho stories;
  // promise thật (userEvent, fetch) ngoài expect vẫn phải await.
  {
    files: [
      'libs/ui/**/*.stories.ts',
      'libs/foundation/ui-foundation/**/*.stories.ts',
    ],
    rules: {
      '@typescript-eslint/no-floating-promises': 'off',
    },
  },
  // Preset chính thức `recommended-error`: toàn bộ rule của `flat/recommended`
  // ở severity error. Chính sách jsdoc: chỉ validate nội dung comment đang
  // tồn tại, nên các rule đòi tạo prose/tag mới hoặc style ordering bị tắt
  // tường minh dưới đây (kiểu tham số đã nằm trong signature TS; cú pháp
  // braces `@param {string}` mâu thuẫn với TSDoc, hai validator không thể
  // cùng thỏa; sort-tags ngoài phạm vi correctness; check-alignment do
  // prettier đảm nhận).
  // Preset không tự đặt `files`: jsdoc cần SourceCode của parser JS — SourceCode
  // của language shell không có getTokenBefore nên plugin crash trên .sh.
  // Scope vào các file do parser JS/TS/Vue hoặc processor markdown phân tích.
  {
    ...jsdocConfigs['flat/recommended-error'],
    files: ['**/*.{js,cjs,mjs,jsx,ts,cts,mts,tsx,vue}', '**/*.md'],
  },
  {
    rules: {
      'jsdoc/require-jsdoc': 'off',
      'jsdoc/require-param': 'off',
      'jsdoc/require-param-type': 'off',
      'jsdoc/require-property': 'off',
      'jsdoc/require-property-description': 'off',
      'jsdoc/require-property-type': 'off',
      'jsdoc/require-returns-description': 'off',
      'jsdoc/require-returns-type': 'off',
      'jsdoc/require-yields': 'off',
      'jsdoc/require-yields-description': 'off',
      'jsdoc/require-yields-type': 'off',
      'jsdoc/require-next-type': 'off',
      'jsdoc/require-throws-type': 'off',
      'jsdoc/reject-any-type': 'off',
      'jsdoc/reject-function-type': 'off',
      'jsdoc/sort-tags': 'off',
      'jsdoc/check-alignment': 'off',
    },
  },
  {
    files: [
      '**/*.json',
      '**/*.json5',
      '**/*.jsonc',
      '**/*.yaml',
      '**/*.yml',
      '**/*.toml',
    ],
    // project.json dùng schema cục bộ relative qua $schema, nên block riêng
    // phía dưới xử lý khác (getter $schema của plugin ném ENOENT trên file
    // schema không tồn tại).
    ignores: ['**/project.json'],
    // useSchemastoreCatalog: false vì catalog của schemastore.org lấy qua
    // network. Schema URL trong $schema được giải qua resolver cục bộ trong
    // settings.http.getModulePath, không fetch mạng nên
    // không còn crash ETIMEDOUT khi kết nối json-schema.org chập chờn. Đổi
    // lại: file không khai báo $schema (vd package.json) không còn được
    // validate qua catalog.
    rules: {
      'json-schema-validator/no-invalid': [
        'error',
        { useSchemastoreCatalog: false },
      ],
    },
    settings: {
      'json-schema-validator': {
        http: {
          getModulePath: resolve(
            import.meta.dirname,
            'tools/plugins/eslint/schema-resolver.ts',
          ),
        },
      },
    },
  },
  // $schema của project.json trỏ tới schema cục bộ (relative). Khi path sai,
  // getter $schema của no-invalid đọc file bằng readFileSync và ném ENOENT
  // giết cả ESLint run (plugin chỉ bắt lỗi schema không parse được, không bắt
  // file không tồn tại). mergeSchemas ['options','catalog'] kèm schema nx cấp
  // qua options: .some() đoán gạch ở `options` (luôn match project.json) nên
  // getter $schema không bao giờ được truy cập → path sai cho ra diagnostic
  // per-file từ valid-schema-path thay vì crash, và nội dung vẫn được validate
  // bằng đúng schema nx (path options là cwd-relative; cwd của ESLint luôn là
  // root workspace). useSchemastoreCatalog: false vì catalog lấy qua network và
  // match riêng project.json gây báo lỗi trùng; key 'catalog' trong
  // mergeSchemas chỉ để thỏa minItems: 2 của schema option. Refs trong
  // project-schema.json đều là #/definitions nên tự chứa, không cần load file
  // khác.
  {
    files: ['**/project.json'],
    rules: {
      'json-schema-validator/no-invalid': [
        'error',
        {
          mergeSchemas: ['options', 'catalog'],
          useSchemastoreCatalog: false,
          schemas: [
            {
              fileMatch: ['project.json'],
              schema: 'node_modules/nx/schemas/project-schema.json',
            },
          ],
        },
      ],
    },
  },

  // .vue: preset chính thức `recommended-error` với mọi
  // rule warn bumped thành error (khớp house model không giữ warning). Vẫn
  // bắt buộc scope `files`
  // vào `*.vue`: preset không tự đặt `files`, apply lên mọi file (kể cả .md)
  // sẽ crash rule `vue/multi-word-component-names`. Kèm parser TS cho script
  // block của SFC vì mặc định preset chỉ parse được script JS thuần.
  ...vue.configs['flat/recommended-error'].map((config) => ({
    ...config,
    files: ['**/*.vue'],
    languageOptions: {
      ...config.languageOptions,
      parserOptions: {
        ...(config.languageOptions?.parserOptions ?? {}),
        parser: '@typescript-eslint/parser',
        extraFileExtensions: ['.vue'],
      },
    },
  })),
  // Tên file của UI primitives theo convention design system là single-word
  // (Button.vue, Input.vue…), trong khi rule multi-word nhắm component của
  // app, nên off có phạm vi cho primitives thay vì disable toàn cục. Đặt sau
  // block vue ở trên để ghi đè rule của preset cho đúng files này.
  {
    files: ['libs/ui/primitives/**/*.vue', 'libs/ui/composites/**/*.vue'],
    rules: { 'vue/multi-word-component-names': 'off' },
  },
  // TS rules cho script block của SFC, bản non-typed (mirror block strict
  // additions non-typed cho .ts). Bản typed full là gap của ecosystem:
  // projectService không nhìn thấy file .vue trong tsconfig nào.
  // Preset recommended của tseslint đặt parser riêng cho mọi file nó match,
  // nên phải đặt lại vue-eslint-parser để template vẫn parse được.
  ...defineConfig({
    files: ['**/*.vue'],
    extends: tseslintConfigs.recommended,
    languageOptions: {
      // Parser SFC lấy từ chính preset vue (entry 'setup-for-vue').
      parser: vue.configs['flat/recommended'][1]?.languageOptions?.parser,
      parserOptions: {
        parser: '@typescript-eslint/parser',
        extraFileExtensions: ['.vue'],
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { prefer: 'type-imports', fixStyle: 'inline-type-imports' },
      ],
      '@typescript-eslint/no-dynamic-delete': 'error',
      '@typescript-eslint/no-invalid-void-type': 'error',
      '@typescript-eslint/no-non-null-asserted-nullish-coalescing': 'error',
      '@typescript-eslint/no-non-null-assertion': 'error',
      '@typescript-eslint/no-require-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
        },
      ],
      '@typescript-eslint/prefer-literal-enum-member': 'error',
      '@typescript-eslint/unified-signatures': 'error',
    },
  }),
  // Preset không tự đặt `files`, nên scope vào file test thật để rule không
  // chạy trên mọi ts/js. no-disabled-tests: preset để warn, house model
  // không giữ warning nên bump thành error. Hai rule ngoài recommended:
  // test có nhánh điều kiện có thể bỏ qua assertion lặng lẽ; toThrow không
  // kèm message làm assertion mơ hồ.
  {
    ...vitest.configs.recommended,
    files: ['**/*.{test,spec}.?(c|m)[jt]s?(x)'],
    rules: {
      'vitest/no-disabled-tests': 'error',
      'vitest/no-conditional-in-test': 'error',
      'vitest/require-to-throw-message': 'error',
    },
  },
  // Policy ngôn ngữ cho tiêu đề test (AGENTS.md): english-validator quyết
  // verdict, chỉ BLOCK là error; REVIEW/ALLOW thông qua.
  ...languagePolicy.recommended,
  ...defineConfig({
    files: [
      '**/*.ts',
      '**/*.cts',
      '**/*.mts',
      '**/*.js',
      '**/*.cjs',
      '**/*.mjs',
      '**/*.tsx',
      '**/*.jsx',
      // Script block của SFC: vue-eslint-parser đưa Program của <script> lên
      // root AST nên import rules đọc được imports của file .vue.
      '**/*.vue',
    ],
    extends: [importConfigs.recommended, importConfigs.typescript],
    // flatConfigs.typescript đã đặt TS resolver; override ở đây chỉ thêm
    // alwaysTryTypes để resolve được deps qua pnpm layout và tsconfig paths.
    settings: {
      'import-x/resolver': { typescript: { alwaysTryTypes: true } },
    },
    rules: {
      // Correctness (không cần type): bug class từng rule được ghi trong
      // Rule Registry của docs lint.
      'import-x/no-named-as-default': 'error',
      'import-x/no-named-as-default-member': 'error',
      'import-x/no-duplicates': 'error',
      'import-x/no-self-import': 'error',
      'import-x/no-useless-path-segments': 'error',
      // Public API integrity: cấm deep import qua gốc package (`*` của
      // minimatch không vượt `/`, `**` bắt mọi độ sâu) vì @nx/conformance chỉ
      // chặn cạnh giữa project, không thấy import sâu vào project được phép.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@workspace/*/**'],
              message:
                'Deep imports past a package root are banned; import from the public API (src/index.ts).',
            },
          ],
        },
      ],
      'no-promise-executor-return': 'error',
      'no-template-curly-in-string': 'error',
      'no-self-compare': 'error',
      'no-constructor-return': 'error',
      'no-new-wrappers': 'error',
      'require-atomic-updates': 'error',
    },
  }),
  // Ranh giới layer của visual-artifacts (F1 trong docs/design của project):
  // domain không được nhìn thấy adapters/commands/renderers/validators, và
  // commands đi qua domain thay vì import thẳng adapters hay renderers.
  // Config sau đè rule cùng tên của config trước, nên mỗi block phải merge
  // lại pattern deep-import phía trên.
  {
    files: ['tools/cli/visual-artifacts/src/domain/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@workspace/*/**'],
              message:
                'Deep imports past a package root are banned; import from the public API (src/index.ts).',
            },
            {
              group: [
                '**/commands/**',
                '**/renderers/**',
                '**/sources/**',
                '**/validators/**',
              ],
              message:
                'Domain layer must not import commands, renderers, sources or validators.',
            },
          ],
        },
      ],
    },
  },
  {
    files: ['tools/cli/visual-artifacts/src/commands/**'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@workspace/*/**'],
              message:
                'Deep imports past a package root are banned; import from the public API (src/index.ts).',
            },
            {
              group: ['**/renderers/**', '**/sources/**', '**/validators/**'],
              message:
                'Commands must reach renderers, sources and validators through the domain layer.',
            },
          ],
        },
      ],
    },
  },
  // tsdoc/syntax chỉ validate cú pháp TSDoc của comment, không đụng độ
  // jsdoc (kiểm tra cấu trúc/đủ @param, @returns), nên hai plugin bổ sung
  // nhau.
  // Chỉ áp cho file TS: file JS bật @ts-check giữ idiom JSDoc
  // `@type {import(...)}` (đường dẫn type) vốn là cú pháp TSDoc không hợp lệ.
  {
    files: ['**/*.ts', '**/*.cts', '**/*.mts'],
    plugins: { tsdoc },
    rules: { 'tsdoc/syntax': 'error' },
  },
  // Pin tsconfigRootDir cho các parse qua @typescript-eslint/parser mà block
  // phía trước chưa set: từ tseslint 8.74, khi tsconfigRootDir bỏ trống,
  // parser suy luận root từ candidate được MỌI file config đăng ký lúc load
  // (truy cập getter của tseslint: root và các apps/webs/*, tức 3 candidate) và
  // throw khi có nhiều hơn 1. File .ts/.mts/.cts/.tsx đã được pin ở trên (nx
  // flat/typescript + typed block); js/mjs/cjs qua nx flat/javascript và .vue
  // qua preset vue thì chưa. languageOptions được deep-merge nên block này
  // chỉ thêm key, không đè parser/extraFileExtensions của block trước.
  {
    files: ['**/*.{js,cjs,mjs,jsx}', '**/*.vue'],
    languageOptions: {
      parserOptions: { tsconfigRootDir: import.meta.dirname },
    },
  },
  // Chỉ bật rule an toàn: sql/format sẽ format SQL bằng sql-formatter và
  // xung đột với prettier-plugin-sql-cst, vốn là ranh giới format duy nhất
  // (kể cả cho chuỗi SQL trong template literal).
  {
    files: ['**/*.ts', '**/*.cts', '**/*.mts'],
    // Cast: rule của plugin vẫn typed theo RuleContext legacy (eslint <9)
    // trong khi eslint 10 yêu cầu RuleDefinition; runtime tương thích. Bỏ
    // cast khi plugin phát hành type mới.
    plugins: { sql: eslintPluginSql as unknown as PluginMap[string] },
    rules: { 'sql/no-unsafe-query': 'error' },
  },
  // Prettier luôn đứng cuối: tắt mọi formatting rule mà các preset phía trên
  // bật lại, và prettier/prettier là ranh giới format duy nhất.
  prettier,
);

export const nuxtConfigs = createConfigForNuxt({
  features: {
    typescript: true,
  },
})
  .prepend(...configs)
  .append(
    {
      files: ['**/*.ts', '**/*.tsx', '**/*.js', '**/*.jsx', '**/*.vue'],
      rules: {
        'vue/multi-word-component-names': 'off',
      },
    },
    {
      ignores: [
        '.nuxt/**',
        '.output/**',
        'node_modules',
        '**/*.d.ts',
        '**/*.vue.js',
      ],
    },
  );

export default configs;
