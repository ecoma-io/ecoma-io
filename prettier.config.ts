import { type Config } from 'prettier';

// Prettier chỉ format các loại file nó có parser gốc (hoặc qua plugin ở
// danh sách `plugins`). Shell, SQL và Dockerfile thuộc về công cụ chuyên
// dụng: shfmt, sqlfluff, dockerfmt — xem lefthook.yml và toolchain.yaml.
const config: Config = {
  plugins: [
    'prettier-plugin-toml',
    './tools/plugins/prettier/sort-package-json/index.ts',
    './tools/plugins/prettier/sort-project-json/index.ts',
  ],
  printWidth: 80,
  tabWidth: 2,
  useTabs: false,
  singleQuote: true,
  semi: true,
  trailingComma: 'all',
  endOfLine: 'lf',
};

export default config;
