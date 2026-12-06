// Bộ giải $schema URL cục bộ cho eslint-plugin-json-schema-validator
// (settings.http.getModulePath), thay mọi request mạng bằng file trong
// `.schemas/`. Catalog `URL → file` do `toolchain-manager sync-schemas`
// sinh ra; URL chưa có trong catalog → throw: chạy sync, hoặc khai báo
// relative path trỏ vào `.schemas/` thay vì URL remote (URL remote qua
// ESLint là nguyên nhân crash ETIMEDOUT).
// Chỉ dùng syntax erasable (type annotation, không enum/namespace) vì file
// được plugin load qua native type-stripping của Node.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// `.schemas/` chỉ chứa data: file schema + catalog.json sinh bởi sync-schemas.
const schemasDir = resolve(import.meta.dirname, '../../../../.schemas'),
  catalogPath = resolve(schemasDir, 'catalog.json');

let catalog: Record<string, string> | null = null;

/**
 * Đọc catalog một lần cho mỗi tiến trình ESLint.
 * @returns Map declared URL → tên file trong `.schemas/`.
 */
function loadCatalog(): Record<string, string> {
  if (catalog === null) {
    try {
      catalog = (
        JSON.parse(readFileSync(catalogPath, 'utf8')) as {
          schemas: Record<string, string>;
        }
      ).schemas;
    } catch (error) {
      throw new Error(
        `Cannot read .schemas/catalog.json — run 'toolchain-manager sync-schemas' to generate it.`,
        { cause: error },
      );
    }
  }

  return catalog;
}

/**
 * GET Method thay thế http client mặc định của plugin.
 * @param url - Schema URL được yêu cầu.
 * @returns Nội dung schema từ `.schemas/`.
 * @throws Khi URL chưa có trong catalog: chạy sync-schemas hoặc khai báo
 * relative path trỏ vào `.schemas/` thay vì fetch mạng.
 */
export default function get(url: string): string {
  const file = loadCatalog()[url];

  if (file === undefined) {
    throw new Error(
      `No local schema in .schemas for URL: ${url}. Run 'toolchain-manager sync-schemas', or declare it as a relative path to .schemas/ instead of fetching it from the network.`,
    );
  }

  try {
    return readFileSync(resolve(schemasDir, file), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException | null)?.code === 'ENOENT') {
      // Catalog có key nhưng file chưa được copy (sync cold-failed vì mạng
      // lỗi), nên báo lỗi hướng dẫn chạy sync thay vì ENOENT trần.
      throw new Error(
        `Schema file '${file}' listed in catalog.json is missing in .schemas — run 'toolchain-manager sync-schemas'.`,
        { cause: error },
      );
    }

    throw error;
  }
}
