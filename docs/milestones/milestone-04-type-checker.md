# Milestone 4 Report: Standard Library Contracts and the Static Type Checker

**Date:** 2026-12-25
**Starting commit:** `277d28f`

## 1. Phase A: standard library contracts

`specification/STDLIB.md` is new and normative. It defines the prelude: nine built-in types, the
three conversions, the three print functions, and 33 methods across `String`, `Int`, `Float`,
`Bool`, `List<T>` and `Map<K,V>`, with exact parameter types, return types, mutating flags, error
conditions and formatting rules. Two ADRs record the decisions: 0013 (the prelude is part of the
language, not of the compiler, so its table is data and reviewable) and 0014 (`let` freezes the
binding, `const` freezes the value).

`compiler/checker/src/stdlib.ts` is that document as data, and
`compiler/checker/tests/stdlib.test.ts` parses `STDLIB.md` and fails if a documented method is
missing from the table, if an arity disagrees, if a mutating flag disagrees, or if an implemented
method is undocumented.

## 2. Phase B and C: the type checker

`compiler/checker` runs after the resolver and consumes its results: every name is already bound to
a symbol, so the checker never searches scopes and never re-implements resolution.

- Types are immutable values in `types.ts`, nominal for structs and enums (by symbol id) and
  structural for everything else. `Error` is a poison type so one mistake does not cascade.
- Three passes: collect structs, enums and signatures; fill field and method types; check bodies.
- Inference for `let`/`var` initialisers; explicit annotations validated; empty collections require
  an annotation; collection types are invariant.
- Nullability with flow-sensitive narrowing on `x != nil` and `x == nil`.
- Return analysis: a non-`Unit` function must return on every path.
- Struct literals: missing, unknown and duplicate fields; field types.
- Member access: struct fields and methods, enum members, prelude methods, module aliases, and the
  four new diagnostics for everything that is not a member.
- Calls: arity, argument types, conversions, mutability of the receiver of a mutating method.
- Control flow: `Bool`-only conditions, `break`/`continue` only inside loops, `throw` only `Error`,
  `main` signature, unassigned `var` reads, closure capture, constant expressions, unused bindings.
- No code generation, no constant folding beyond deciding whether a `const` initialiser is constant.

## 3. Phase D: conformance

All 15 `conformance/invalid/type` programs report exactly their declared code and nothing else. The
runner asserts set equality against the `EXPECT-ERROR` line, so an extra diagnostic fails the test.
The 16 valid programs and 7 examples type-check with zero errors. The lexical and syntax categories
are also run through the full pipeline as a regression guard.

One valid program was genuinely ill-typed: `conformance/valid/004_operators.vs` added `Bool`
results to an `Int` sum. The program was fixed; the checker was not weakened.

## 4. Files

New: `compiler/checker/{package.json,tsconfig.json}`,
`compiler/checker/src/{types,stdlib,checker,index}.ts`, three test files,
`specification/STDLIB.md`, ADR 0013 and 0014, this report.
Modified: the parser (repeated `?`), the resolver (exposes declaration to symbol, reports
`VSC3029` for unknown enum members), `ERRORS.md` (four new codes), `SYNTAX.md`, README, plan,
`tsconfig.json`, `vitest.config.ts`, `package.json`, and `conformance/valid/004_operators.vs`.

## 5. Tests

558 tests pass across six packages: lexer 139, parser 163, symbols 6, modules 15, resolver 68,
checker 167.

## 6. Quality gates

| Gate                              | Result                          |
| --------------------------------- | ------------------------------- |
| TypeScript type checking          | clean                           |
| ESLint                            | clean                           |
| Prettier format check             | clean                           |
| Production build (7 packages)     | clean                           |
| `npm run verify`                  | exit 0                          |
| Clean install (`npm ci`, no dist) | exit 0                          |
| GitHub Actions, Node 20 and 22    | green at `8ba081c` on both jobs |

## 7. Commit SHAs

```
  8ba081c feat(checker): standard library contracts and the static type checker
  277d28f docs: final milestone 3 commit list and CI result
```

## 8. Known limitations

- A struct or enum declared inside a block is parsed and resolved but not type-checked.
- Argument labels are ignored: `f(by: 2)` is checked positionally.
- Narrowing understands only `x != nil` and `x == nil`, not compound conditions.
- No exhaustiveness checking for enums, because `match` does not exist yet.
- `VSC3014`, `VSC3025` element inference from later use, and generic user types remain unimplemented
  and are not claimed.
- Type checking is per project but there is no caching or incremental mode.

## 9. Next milestone

Milestone 5: the intermediate representation and bytecode compiler, with the VM after it. The
checker's `types` map and the resolver's bindings are the two inputs it will consume.
