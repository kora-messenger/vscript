# ADR 0002: Bytecode VM first, native compilation later

**Status:** accepted (2026-12-24)

## Context

Native code generation is the fastest way to ship a language that cannot be debugged. A tree-walk
interpreter is the fastest way to ship a language that cannot grow a native backend.

## Decision

Compile to bytecode and execute on a stack VM. Keep an explicit lowering stage between the typed
AST and bytecode so a native backend can consume the same IR later.

## Consequences

- Execution is portable and deterministic before any machine code exists.
- The bytecode format becomes a stability surface: it is versioned (`EXECUTION.md` §2.5).
- The VM must verify modules before running them, since bytecode may come from disk.
- Performance is acceptable for 0.1 and not competitive with native code until the native backend
  lands. No claim of native performance is made anywhere.
