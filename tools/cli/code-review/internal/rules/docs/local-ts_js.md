# TypeScript / JavaScript Review Rules

Favor precision over recall: report only defects that are likely real. Treat correctness and security findings as blocking.

## Types and narrowing

- Is a type assertion (`as`) or non-null assertion (`!`) hiding a real mismatch the compiler would catch?
- Are nullable values narrowed before use, or can `undefined` reach a call site that throws?
- Are discriminated unions handled exhaustively, with a default branch that throws on impossible states?

## Async and error paths

- Is every promise awaited or explicitly handled? Unhandled rejections crash runtimes.
- Do try/catch blocks swallow errors where the caller needs a rethrow or log?
- Are async calls inside loops sequential by accident, or racing in parallel by accident?
- Is the response status checked before parsing the body of a fetch/axios call?

## Reactivity and frameworks (including Vue SFC)

- Are reactive assumptions valid: no destructuring that drops reactivity, no stale closure over a ref?
- Are watchers and computed free of side effects that loop or fight each other?
- Are props mutated directly instead of emitting an event to the owner?
- Are cleanup handlers (unsubscribe, clear timer, abort controller) registered and torn down on unmount?

## Runtime defects

- Does an optional chain (`a?.b`) mask a required value where absence is actually a bug?
- Do `||` defaults or parameter defaults coerce legitimate falsy values (0, "", false) incorrectly?
- Are `==` coercions used where identity (`===`) is required?
