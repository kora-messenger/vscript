# VScript Phase 1 — Implementation Plan

Phase 1 delivers a language a real program can be written in and run: specification, lexer, parser,
type checker, bytecode compiler, VM, a minimal standard library and a CLI. Nothing in Phase 1 is a
website, a mock, or a demo.

Status legend: **done** (verified, evidence in the milestone report), **in progress**, **pending**.

| #   | Milestone                  | Deliverable                                                   | Acceptance criteria                                                                                                                               | Status   |
| --- | -------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| 0   | Audit                      | Actual state of the project, specification consistency review | Every contradiction found is fixed in the spec or recorded; nothing claimed that does not exist                                                   | **done** |
| 1   | Lexer                      | `compiler/lexer`                                              | All token classes and error conditions tested; `tsc`, ESLint, Prettier, Vitest and build all pass; conformance programs lex cleanly               | **done** |
| 2   | Parser + AST               | `compiler/ast`, `compiler/parser`                             | Full grammar of `SYNTAX.md`; error recovery at statement boundaries; AST spans preserved; `conformance/invalid/syntax` produce the expected codes | **done** |
| 3   | Resolver                   | `compiler/resolver`                                           | Module graph, import cycles, visibility; `conformance/invalid/module` codes                                                                       | **done** |
| 4   | Type checker               | `compiler/types`                                              | `TYPES.md` implemented; `conformance/invalid/type` codes; valid programs type-check                                                               | pending  |
| 5   | Lowering / IR              | `compiler/ir`                                                 | Typed AST lowered to a documented IR; verifier over IR                                                                                            | pending  |
| 6   | Bytecode compiler          | `compiler/bytecode`                                           | Deterministic output, versioned format, `docs/BYTECODE.md`                                                                                        | pending  |
| 7   | VM                         | `compiler/vm`, `runtime/`                                     | Runs every `conformance/valid` program with the expected output; runtime errors carry spans and stack traces; module verification                 | pending  |
| 8   | CLI + minimal stdlib       | `cli/`, `stdlib/`                                             | `vsc run`, `vsc build`, `vsc check`; `print`/`println`/`eprintln`, `std/math`, `std/string`, `std/collections`                                    | pending  |
| 9   | Package manager + registry | `packages/`                                                   | Manifest, lockfile, local resolution; registry is a separate service and is not claimed                                                           | pending  |
| 10  | Formatter                  | `tools/formatter`                                             | Idempotent; implements `docs/STYLE.md`                                                                                                            | pending  |
| 11  | Language server + debugger | `tools/lsp`, `tools/debugger`                                 | Diagnostics, completion of local names, go-to-definition; breakpoints on VM                                                                       | pending  |
| 12  | Native backend             | `compiler/native`                                             | Same observable behaviour as the VM, including runtime errors                                                                                     | pending  |

## Ordering rules

1. A milestone starts only when the previous one passes its acceptance criteria.
2. A milestone is never reported as done because its code exists. The report needs: what was
   implemented, files, tests executed and their result, type-check, lint, format and build results,
   known limitations, and the commit SHA.
3. A specification change discovered during implementation is made in `specification/` first, then
   in code, in the same milestone.
4. Conformance programs are written with the milestone that makes them checkable, and the runner
   reports any category it cannot yet check as `pending`, never as passing.

## What Phase 1 does not promise

Generics, closures, pattern matching, traits, concurrency, FFI, cycle collection, native
compilation, package registry hosting, and any of the application domains in the project vision
(web, mobile, AI, games, robotics). Those are later phases with their own plans.

## Milestone 1 scope (this milestone)

Implemented: token model, keyword and reserved-word tables, source positions, diagnostics,
lexer for identifiers, keywords, integers in four bases, floats, strings and escapes, operators,
punctuation, comments, statement terminators with the continuation rules of `LANGUAGE.md` §3.7,
error recovery, and a token-dump tool for inspection.

Not implemented, by design: the parser, any AST, any semantic analysis. The lexer is a library
with no opinion about grammar beyond statement terminators.
