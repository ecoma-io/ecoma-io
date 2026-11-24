/**
 * Thuật toán sắp xếp các trường trong `project.json` (Nx project config):
 *
 * - Các trường top-level được xếp theo thứ tự trong danh sách `fields` bên
 *   dưới: identity trước (`$schema`, `name`, `sourceRoot`, `projectType`),
 *   phân loại (`tags`, `implicitDependencies`), mô tả (`metadata`), rồi các
 *   khối cấu hình (`namedInputs`, `generators`, `targets`, `release`); trường
 *   không có trong danh sách được nối vào cuối theo alphabet.
 * - `targets` sort theo tên target; trong mỗi target, `executor`/`command`,
 *   `options`, `configurations`, `defaultConfiguration` đứng trước phần còn
 *   lại; `options` và mỗi `configurations` được sort sâu theo alphabet.
 * - `tags` và `implicitDependencies` chỉ được sort (là set, thứ tự vô nghĩa);
 *   giá trị của `namedInputs` và mọi array khác giữ nguyên.
 *
 * Hàm nhận vào cả chuỗi JSON lẫn object: với chuỗi, indent, newline và dòng
 * cuối được giữ nguyên sau khi sort.
 */

type PlainObject = Record<string, unknown>;
type Over = (x: unknown, ...args: unknown[]) => unknown;

const pipe =
  (fns: Over[]) =>
  (x: unknown, ...args: unknown[]): unknown =>
    fns.reduce((result, fn) => fn(result, ...args), x);

const isPlainObject = (x: unknown): x is PlainObject => {
  if (typeof x !== 'object' || x === null || Array.isArray(x)) {
    return false;
  }
  const proto: unknown = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
};

const onObject =
  (fn: (x: PlainObject) => unknown) =>
  (x: unknown): unknown =>
    isPlainObject(x) ? fn(x) : x;

const onStringArray =
  (fn: (x: string[]) => unknown) =>
  (x: unknown): unknown =>
    Array.isArray(x) && x.every((item) => typeof item === 'string') ? fn(x) : x;

/**
 * Sắp xếp key của một object: các key có trong danh sách cho trước đứng trước
 * theo đúng thứ tự đó, phần còn lại nối vào cuối theo alphabet.
 * @returns Object mới với các key theo thứ tự trên, giữ nguyên giá trị.
 */
function sortObjectKeys<T extends PlainObject>(
  object: T,
  sortWith?: readonly string[],
): T {
  const keys = Object.keys(object);
  const ordered = [...(sortWith ?? []), ...keys.sort()];
  const total: PlainObject = {};
  for (const key of ordered) {
    if (Object.hasOwn(object, key)) {
      total[key] = object[key];
    }
  }
  return total as T;
}

const overProperty = (property: string, over: Over): Over =>
  onObject((object) =>
    Object.hasOwn(object, property)
      ? { ...object, [property]: over(object[property]) }
      : object,
  );

const sortStrings = onStringArray((xs) => xs.toSorted());

const sortDeep: Over = onObject((object) =>
  sortObjectKeys(
    Object.fromEntries(
      Object.entries(object).map(([key, value]) => [key, sortDeep(value)]),
    ),
  ),
);

const targetConfigOrder = [
  'executor',
  'command',
  'options',
  'configurations',
  'defaultConfiguration',
];

const sortTarget: Over = pipe([
  sortObjectByKeys(targetConfigOrder),
  overProperty('options', sortDeep),
  overProperty(
    'configurations',
    onObject((configurations) =>
      sortObjectKeys(
        Object.fromEntries(
          Object.entries(configurations).map(([name, config]) => [
            name,
            sortDeep(config),
          ]),
        ),
      ),
    ),
  ),
]);

function sortObjectByKeys(sortWith: readonly string[]): Over {
  return onObject((object) => sortObjectKeys(object, sortWith));
}

interface FieldSorter {
  readonly key: string;
  readonly over?: Over;
}

const fields: FieldSorter[] = [
  { key: '$schema' },
  { key: 'name' },
  { key: 'root' },
  { key: 'sourceRoot' },
  { key: 'projectType' },
  { key: 'tags', over: sortStrings },
  { key: 'implicitDependencies', over: sortStrings },
  { key: 'metadata' },
  { key: 'namedInputs', over: onObject((inputs) => sortObjectKeys(inputs)) },
  { key: 'generators' },
  {
    key: 'targets',
    over: onObject((targets) =>
      sortObjectKeys(
        Object.fromEntries(
          Object.entries(targets).map(([name, target]) => [
            name,
            sortTarget(target),
          ]),
        ),
      ),
    ),
  },
  { key: 'release' },
];

const defaultSortOrder = fields.map(({ key }) => key);

const overFields: Over = pipe(
  fields
    .map(({ key, over }) => (over ? overProperty(key, over) : undefined))
    .filter((over): over is Over => over !== undefined),
);

// shortcut: detect-indent/detect-newline rút gọn: chỉ đo indent của dòng có
// nội dung đầu tiên và dò CRLF thô; đủ dùng vì prettier in lại toàn bộ file
// theo cấu hình của nó sau khi sort
const detectIndent = (json: string): string =>
  /(?:^|\n)([ \t]+)\S/.exec(json)?.[1] ?? '';

function editStringJSON(
  json: string | PlainObject,
  over: (x: PlainObject) => PlainObject,
): string | PlainObject {
  if (typeof json === 'string') {
    const indent = detectIndent(json);
    const endCharacters = json.endsWith('\n') ? '\n' : '';
    const newline = json.includes('\r\n') ? '\r\n' : '\n';
    let result =
      JSON.stringify(over(JSON.parse(json) as PlainObject), null, indent) +
      endCharacters;
    if (newline === '\r\n') {
      result = result.replaceAll('\n', newline);
    }
    return result;
  }

  return over(json);
}

export function sortProjectJson(json: string): string;
export function sortProjectJson<T extends PlainObject>(json: T): T;
export function sortProjectJson(
  jsonIsh: string | PlainObject,
): string | PlainObject {
  // onObject trả Over (x: unknown) => unknown; ngữ cảnh ở đây luôn truyền
  // PlainObject và nhận lại PlainObject, nên cast một lần tại biên là đủ
  const sortObject = onObject((json) => {
    return overFields(sortObjectKeys(json, defaultSortOrder), json);
  }) as (x: PlainObject) => PlainObject;

  return editStringJSON(jsonIsh, sortObject);
}
