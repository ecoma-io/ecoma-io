export interface Specification<T> {
  isSatisfiedBy(candidate: T): boolean;
}

export function specification<T>(
  predicate: (candidate: T) => boolean,
): Specification<T> {
  return { isSatisfiedBy: predicate };
}

export function and<T>(
  ...specifications: readonly Specification<T>[]
): Specification<T> {
  return {
    isSatisfiedBy: (candidate) =>
      specifications.every((item) => item.isSatisfiedBy(candidate)),
  };
}

export function or<T>(
  ...specifications: readonly Specification<T>[]
): Specification<T> {
  return {
    isSatisfiedBy: (candidate) =>
      specifications.some((item) => item.isSatisfiedBy(candidate)),
  };
}

export function not<T>(specification: Specification<T>): Specification<T> {
  return {
    isSatisfiedBy: (candidate) => !specification.isSatisfiedBy(candidate),
  };
}
