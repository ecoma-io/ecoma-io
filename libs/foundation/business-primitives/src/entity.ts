export abstract class Entity<Id extends string = string> {
  readonly id: Id;

  protected constructor(id: Id) {
    if (id.trim().length === 0) {
      throw new TypeError('Entity id must not be empty.');
    }
    this.id = id;
  }

  equals(other: unknown): boolean {
    return (
      other instanceof Entity &&
      Object.getPrototypeOf(other) === Object.getPrototypeOf(this) &&
      other.id === this.id
    );
  }
}
