# Architecture Decision Records

One file per decision, numbered, immutable once accepted. A decision that is later reversed gets a
new record that supersedes the old one; the old file stays.

| ADR                                            | Decision                                              |
| ---------------------------------------------- | ----------------------------------------------------- |
| [0001](0001-static-typing-with-inference.md)   | Static typing with local inference                    |
| [0002](0002-bytecode-vm-first.md)              | Bytecode VM first, native compilation later           |
| [0003](0003-typescript-implementation.md)      | TypeScript implementation, independent runtime        |
| [0004](0004-repository-structure.md)           | Repository and module structure                       |
| [0005](0005-braces-and-newline-terminators.md) | Braces for blocks, newline-terminated statements      |
| [0006](0006-mutability-keywords.md)            | `let` / `var` / `const`                               |
| [0007](0007-error-handling-model.md)           | `Error` value, `throw`, `try`/`catch`                 |
| [0008](0008-memory-management-arc.md)          | Reference counting, cycles leak in 0.1                |
| [0009](0009-concurrency-direction.md)          | Structured concurrency by message passing, not in 0.1 |
| [0010](0010-reserve-future-keywords.md)        | Reserve future keywords now                           |
| [0011](0011-separate-repository.md)            | VScript lives in its own repository                   |
| [0012](0012-semantic-analysis-layering.md)     | Symbols, modules and resolver as separate packages    |
