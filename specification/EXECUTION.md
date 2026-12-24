# VScript 0.1 Execution Model

**Normative for the pipeline and its ordering; informative for the bytecode layout, which the
implementation defines and documents when the bytecode compiler lands.**

## 1. Pipeline

```
source (.vs)
  → lexer            tokens          Milestone 1  (implemented)
  → parser           AST             Milestone 2
  → resolver         scoped names, module graph   Milestone 3
  → type checker     typed AST       Milestone 4
  → lowering         IR              Milestone 5
  → bytecode compiler bytecode module Milestone 6
  → virtual machine  program output  Milestone 7
```

Every stage is a pure function of its input plus the module graph. A stage MUST NOT modify the
output of an earlier stage in place in a way that makes diagnostics point at the wrong source
text: diagnostics always refer to original source spans.

**All stages complete before execution.** The VM never runs a module that has not passed every
check. There is no REPL-in-the-middle of type checking in 0.1.

## 2. Stages and their obligations

### 2.1 Lexer

Produces the token stream of `SYNTAX.md`, with source spans, and a list of `VSC1xxx` diagnostics.
It MUST terminate on any input and MUST NOT produce a token for text it did not consume
correctly. See `compiler/lexer/`.

### 2.2 Parser

Produces an AST that preserves every token span. It recovers from errors at statement boundaries
so that one syntax error does not hide the rest of the file, and it MUST NOT produce an AST for a
file with syntax errors.

### 2.3 Resolver

Builds the module graph, resolves imports, detects cycles (`VSC4002`), and assigns each name a
slot. Exported names are resolved against the exporting module's public surface only.

### 2.4 Type checker

Implements `TYPES.md`. Emits `VSC3xxx`. It MUST be deterministic and MUST NOT depend on hash
iteration order for the order of its diagnostics.

### 2.5 Bytecode compiler

Emits a **module**: a header (format version, language version, entry flag), a constant pool, a
function table, and per-function instruction streams with a line table for diagnostics.

Requirements:

- Deterministic: compiling the same source twice produces byte-identical output.
- Self-describing: the format version is checked before execution; a mismatched version is refused
  with `VSC5010`.
- Verifiable: the VM MUST validate structural invariants (operand counts, jump targets inside the
  function, constant indices in range) before executing, and refuse a module that fails
  (`VSC5011`). A malformed module MUST NOT be able to make the VM read out of bounds.

The concrete opcode set is defined in `docs/BYTECODE.md` when Milestone 6 begins. It is not
invented here, because an unused opcode table is not evidence of a working compiler.

### 2.6 Virtual machine

A stack machine with:

- A value stack and a call stack with a bounded depth (`VSC5006` on overflow).
- Frames carrying the function, the instruction pointer, and local slots.
- A constant pool per module, loaded read-only.
- Reference counting for reference types (`LANGUAGE.md` §14).

The VM MUST:

- Report runtime errors with a source span and a call stack, not an internal address.
- Never continue after a runtime error in the same program.
- Free all memory at exit.

## 3. Program lifecycle

1. `vsc run entry.vs` lexes, parses, resolves and type-checks the entry module and its imports.
2. On any diagnostic of severity error, it prints them to standard error and exits with status 2.
   Nothing executes.
3. Otherwise it compiles to bytecode, verifies it, and starts the VM at `main`.
4. `main`'s return value, or 0 for a `Unit` `main`, becomes the process exit status modulo 256.
5. An uncaught `Error` prints `error: <message>` plus its source span to standard error and exits
   with status 1. A runtime error prints `runtime error: <message>` and exits with status 1.

## 4. Determinism and reproducibility

- Compilation output depends only on the source files and the compiler version.
- Map iteration order is unspecified but stable within a single run of a program; a program MUST
  NOT rely on it. The standard library provides sorted iteration for programs that need order.
- No wall-clock, locale, environment or hash-seed input may change compiled output.

## 5. Resource limits

The implementation MUST enforce, and document, at least: call depth, string length, list length,
and total allocation. Exceeding a limit is a runtime error (`VSC5006`, `VSC5009`), never a crash or
a hang.

## 6. Native compilation (future)

A native backend, when it exists, MUST produce programs with the same observable behaviour as the
VM, including the runtime-error conditions above. It is a separate backend, not a different
language. Nothing in this document requires it to exist yet.
