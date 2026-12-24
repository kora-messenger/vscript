# ADR 0001: Static typing with local inference

**Status:** accepted (2026-12-24)

## Context

VScript must serve beginners, professional developers and companies. Dynamic typing is easier for
beginners to start and much harder to keep correct at scale; full Hindley–Milner inference is
elegant and produces error messages beginners cannot act on.

## Decision

Static typing with **local** inference:

- `let`/`var` without an annotation take the exact type of the initializer.
- Return types, parameter types and field types are always written.
- No inference across statements, no inference from later uses, no unification.

## Consequences

- Every declaration's type is readable at its declaration or its signature.
- Error messages point at one expression, not at a whole program.
- Slightly more annotation than a fully inferred language. Accepted: readability is the priority.
- Generic user code is not possible in 0.1, so inference never has to solve type variables.
