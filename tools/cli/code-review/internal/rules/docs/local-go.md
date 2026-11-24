# Go Review Rules

Favor precision over recall: report only defects that are likely real. Treat correctness and security findings as blocking.

## Error handling and panics

- Are errors from every call checked? Watch for ignored `_` returns on Close, Write, Flush.
- Are errors wrapped with context (`fmt.Errorf("...: %w", err)`) where the caller needs it?
- Can the code panic: write to a nil map, index out of range, type assertion without the ok form, nil pointer dereference?

## Nil and interface semantics

- Does a nil interface vs typed-nil pointer confuse a caller (non-nil interface wrapping a nil pointer)?
- Does a nil slice vs empty slice distinction matter here (JSON encoding, len checks, append aliasing)?
- Is the zero value of the struct actually usable, or does it need a constructor the caller skips?

## Concurrency

- Does every goroutine have an exit path — context cancellation, done channel, or WaitGroup?
- Is shared state guarded by a mutex or channel? Check map and slice writes from multiple goroutines.
- Is the context propagated into blocking calls (network, database, exec)?
- Are channels closed exactly once, and never written to after close?

## Resources and semantics

- Does a defer inside a loop hold resources until function exit instead of per iteration?
- Does a slice retain a huge backing array after a small reslice (memory leak)?
- Do returned sub-slices share backing arrays the caller mutates unexpectedly?
- Is output deterministic — no dependence on map iteration order or goroutine scheduling?
