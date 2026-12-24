# ADR 0006: `let`, `var` and `const`

**Status:** accepted (2026-12-24)

## Context

The brief requires variables and constants to be defined. Options: `let`/`const` (JavaScript,
Swift), `let mut` (Rust), `var`/`final` (Dart, Java).

## Decision

- `let` — immutable binding.
- `var` — mutable binding.
- `const` — compile-time constant, value embedded in bytecode.

Immutability is the default and mutability is a visible word at the declaration.

## Consequences

- Reading a declaration tells you whether the binding can change.
- `const` requires constant folding, which the compiler needs anyway.
- `let` is not "assignable once later"; it must be initialized at its declaration, which removes
  definite-assignment questions for the common case. Only `var` without an initializer needs the
  definite-assignment analysis of `TYPES.md` §8.
- Immutability is of the binding, not the value: a `let` list can still be mutated through its
  methods. Deep immutability is future work and is not claimed.
