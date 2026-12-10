declare const domainIdBrand: unique symbol;

export type DomainId<Name extends string = string> = string & {
  readonly [domainIdBrand]: Name;
};

const namePattern = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

export function domainId<Name extends string>(
  name: Name,
  value: string,
): DomainId<Name> {
  if (!namePattern.test(name)) {
    throw new TypeError(
      `Domain id name must be kebab-case and start with a letter, got "${name}".`,
    );
  }
  if (value.trim().length === 0) {
    throw new TypeError('Domain id value must not be empty.');
  }
  return `${name}:${value}` as DomainId<Name>;
}

export function parseDomainId<Name extends string>(
  name: Name,
  value: string,
): DomainId<Name> | undefined {
  if (!namePattern.test(name)) {
    throw new TypeError(
      `Domain id name must be kebab-case and start with a letter, got "${name}".`,
    );
  }
  const prefix = `${name}:`;
  if (!value.startsWith(prefix)) {
    return undefined;
  }
  if (value.slice(prefix.length).trim().length === 0) {
    return undefined;
  }
  return value as DomainId<Name>;
}
