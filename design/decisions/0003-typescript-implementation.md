# ADR 0003: TypeScript implementation, independent runtime

**Status:** accepted (2026-12-24)

## Context

The compiler must be written in a language that is fast to develop in, has good tooling, and lets
the team ship a language server and formatter with the same ecosystem. The _runtime_ of VScript
programs is a separate question.

## Decision

- The compiler, CLI, formatter and language server are written in TypeScript on Node.js ≥ 20.
- VScript programs execute on the VScript VM, implemented in TypeScript and shipped as the
  `vscript` runtime.
- No VScript program may require Python, JavaScript or TypeScript to be present, or import from
  them. The runtime is a single self-contained artifact.
- The VM's value representation, GC/RC behaviour and error reporting are defined by VScript's own
  specification, never inherited from JavaScript semantics. Notably: `Int` is 64-bit with overflow
  errors, `==` never coerces, and map iteration order is unspecified.

## Consequences

- Fast iteration on compiler internals with strong tooling.
- Node is a build and runtime dependency of the _implementation_. If a fully standalone binary is
  required, bundling or a rewrite of the runtime in a systems language is a later decision, and it
  does not change the language.
- The VM must be careful not to leak JavaScript semantics (numbers, coercion, prototype chains,
  `undefined` vs `nil`) into VScript.
