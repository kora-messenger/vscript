# 0013. The prelude is part of the language, not of the compiler

**Status:** accepted (Milestone 4)

## Context

Examples and conformance programs call `println`, `String(x)`, `list.append(x)` and `map.get(k)`.
The type checker cannot check a single real program without knowing those signatures, but the
standard-library _modules_ (`std/...`) are a later milestone. Without a decision, the checker would
have to either special-case methods in code, undocumented, or leave every example unchecked.

## Decision

The prelude is specified in `specification/STDLIB.md` as part of the language, and the compiler
ships a table generated from that document (`compiler/checker/src/stdlib.ts`). The table is data,
not control flow: the checker looks methods up by receiver type and name and never branches on a
method's identity.

`std/*` modules remain unimplemented, and importing one is `VSC4003`. When the standard library
lands, its modules will be ordinary VScript modules checked against this same table, not new
special cases.

## Consequences

- Every method signature is reviewable in one document and testable in one table.
- Adding a method is a specification change plus a table row, and the table test fails if the two
  disagree.
- Mutating methods are declared as such, which lets the checker enforce `VSC3004` without knowing
  what a method does.
