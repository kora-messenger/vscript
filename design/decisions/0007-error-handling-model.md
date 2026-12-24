# ADR 0007: `Error` values with `throw` and `try`/`catch`

**Status:** accepted (2026-12-24)

## Context

Options: exceptions (Java, Python), `Result` values (Rust), error codes (C), panic only (Go's
common practice). The brief requires error handling to be defined in v0.1 and requires that no
construct be added without semantics.

## Decision

- One built-in `Error` struct: `{ message: String, code: Int }`.
- `throw expr` requires an `Error`; `try { } catch (e: Error) { }`.
- No `finally`, no error hierarchy, no typed catch clauses.
- **Programming errors are not exceptions.** Integer overflow, division by zero, out-of-range
  index, `nil` dereference and resource exhaustion are runtime errors that terminate the program
  with a source span. They cannot be caught. This keeps "recoverable" and "bug" distinct, and it
  means no program can silently continue after a broken invariant.
- `Result<T, E>` is future work; when it arrives it will not remove `throw`.

## Consequences

- Error handling is one concept, learnable in a page.
- Code that must recover from bad input uses `throw`/`catch` at the boundary where it can.
- Programs cannot accidentally swallow an overflow.
