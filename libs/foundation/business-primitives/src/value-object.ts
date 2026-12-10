import {
  clonePlainData,
  freezePlainData,
  plainDataEqual,
} from './plain-data.ts';

export type ValueObjectProps = Readonly<Record<string, unknown>>;

export abstract class ValueObject<
  Props extends ValueObjectProps = ValueObjectProps,
> {
  readonly #props: Props;

  protected constructor(props: Props) {
    this.#props = freezePlainData(clonePlainData(props));
  }

  protected get props(): Props {
    return this.#props;
  }

  equals(other: unknown): boolean {
    if (!(other instanceof ValueObject)) {
      return false;
    }
    if (Object.getPrototypeOf(this) !== Object.getPrototypeOf(other)) {
      return false;
    }
    return plainDataEqual(this.#props, other.#props);
  }

  toObject(): Props {
    return clonePlainData(this.#props);
  }
}
