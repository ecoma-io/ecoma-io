export type PlainData =
  | null
  | boolean
  | number
  | string
  | Date
  | readonly PlainData[]
  | { readonly [key: string]: PlainData };

export function clonePlainData<T>(value: T): T {
  return cloneValue(value, new WeakSet<object>()) as T;
}

export function freezePlainData<T>(value: T): T {
  return freezeValue(value) as T;
}

const dateMutators = [
  'setDate',
  'setFullYear',
  'setHours',
  'setMilliseconds',
  'setMinutes',
  'setMonth',
  'setSeconds',
  'setTime',
  'setUTCDate',
  'setUTCFullYear',
  'setUTCHours',
  'setUTCMilliseconds',
  'setUTCMinutes',
  'setUTCMonth',
  'setUTCSeconds',
  'setYear',
] as const;

function freezeValue(value: unknown): unknown {
  if (value instanceof Date) {
    return frozenDate(value);
  }
  if (Array.isArray(value)) {
    return Object.freeze(value.map((item) => freezeValue(item)));
  }
  if (value !== null && typeof value === 'object') {
    const frozen: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      frozen[key] = freezeValue(item);
    }
    return Object.freeze(frozen);
  }
  return value;
}

function frozenDate(value: Date): Date {
  const date = new Date(value.getTime());
  for (const method of dateMutators) {
    Object.defineProperty(date, method, {
      value: () => {
        throw new TypeError(`A frozen date cannot be mutated via ${method}.`);
      },
      enumerable: false,
      writable: false,
      configurable: false,
    });
  }
  return Object.freeze(date);
}

export function plainDataEqual(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true;
  }
  if (
    typeof left === 'number' &&
    typeof right === 'number' &&
    Number.isNaN(left) &&
    Number.isNaN(right)
  ) {
    return true;
  }
  if (left instanceof Date && right instanceof Date) {
    return left.getTime() === right.getTime();
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length &&
      left.every((item, index) => plainDataEqual(item, right[index]))
    );
  }
  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    if (leftKeys.length !== rightKeys.length) {
      return false;
    }
    return leftKeys.every(
      (key) =>
        Object.hasOwn(right, key) && plainDataEqual(left[key], right[key]),
    );
  }
  return false;
}

function cloneValue(value: unknown, seen: WeakSet<object>): unknown {
  if (typeof value === 'function') {
    throw new TypeError('Plain data must not contain functions.');
  }
  if (value === null || typeof value !== 'object') {
    return value;
  }
  if (value instanceof Date) {
    return new Date(value.getTime());
  }
  if (seen.has(value)) {
    throw new TypeError('Plain data must not contain cycles.');
  }
  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => cloneValue(item, seen));
    }
    if (!isPlainObject(value)) {
      throw new TypeError(
        'Plain data must contain only plain objects, arrays and dates.',
      );
    }
    const clone: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      clone[key] = cloneValue(item, seen);
    }
    return clone;
  } finally {
    seen.delete(value);
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}
