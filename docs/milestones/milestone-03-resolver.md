# Milestone 3 Report: Name Resolution and the Module Graph

**Date:** 2026-12-25
**Starting commit:** `dd86cca`

## 1. What was implemented

- **Symbols and scopes.** `@vscript/symbols` provides `Symbol`, `Binding`, `Scope` and
  `SymbolTable`. A symbol is the stable identity of a declaration; a binding is a name in a scope
  plus the offset from which it is visible. That split lets one symbol be visible early in its own
  body (recursion) while its module-level binding still waits for the declaration to complete.
- **Module graph.** `@vscript/modules` validates specifiers, resolves them against the importing
  module's directory, links them to target modules, detects duplicate aliases and cycles, and
  exposes a deterministic dependency-first order.
- **Name resolution.** `@vscript/resolver` walks each module in dependency order and links every
  reference to a symbol: variables, constants, functions, parameters, structs, enums, enum members,
  struct literal type names, type annotations, `self`, and members reached through a module alias.
- **Qualified type names.** `alias.Name` is accepted in type positions and struct literals, which
  is the only way to name a type exported by another module. This is a small parser addition
  recorded in `SYNTAX.md`.
- **No type checking.** The resolver reports only name and visibility problems. Assignment
  mutability, nullability, argument types and everything else in `VSC3xxx` remain Milestone 4.

## 2. Symbol table architecture

```
SymbolTable ──owns──▶ Symbol[]            (id, name, kind, span, moduleId, isExported, visibleFrom)
      │
      └──creates──▶ Scope[] ──parent──▶ Scope ──members: name ─▶ Binding { symbol, visibleFrom }
```

- Scope kinds: `prelude`, `module`, `struct`, `enum`, `function`, `block`.
- `lookupAt(name, offset)` returns the nearest _visible_ binding and keeps walking outward past
  bindings whose declaration has not completed, remembering the nearest hidden one so the caller
  can distinguish "undeclared" from "used before its declaration completes". Both are `VSC3006`,
  with different messages.
- The prelude scope holds `Int`, `Float`, `String`, `Bool`, `Unit`, `Error`, `List`, `Map` and the
  functions `print`, `println`, `eprintln`.
- Blocks are analysed in two passes: declare every binding, then resolve. Without that, a later
  `let` could not be told apart from a missing name.

## 3. Module graph architecture

```
entry.vs ──parse──▶ Module { id, path, source, program, imports[], diagnostics[] }
                        │
                        └── ImportBinding { moduleId, specifier, alias, targetId, spans }
```

- Identity: the module path without `.vs`, relative to the entry module's directory.
- Resolution: `std/...` names a standard-library module (none exist in 0.1, so `VSC4003`); any
  other specifier resolves to `<importer dir>/<specifier>.vs`. The disk loader refuses paths that
  escape its root.
- Cycles: the graph must be acyclic; every import participating in a cycle is reported (`VSC4002`),
  including a module importing itself.
- Order: depth first in source order, dependencies first, so the resolver can look up a dependent's
  imports after they are analysed, and so two runs produce identical diagnostics.

## 4. Diagnostic codes implemented

| Code      | Meaning                                                         | Stage    |
| --------- | --------------------------------------------------------------- | -------- |
| `VSC3005` | duplicate declaration in one scope                              | resolver |
| `VSC3006` | undeclared name, unknown type, use before declaration completes | resolver |
| `VSC3101` | warning: declaration shadows a prelude type name                | resolver |
| `VSC3103` | warning: unused import                                          | resolver |
| `VSC4001` | private declaration referenced through a module alias           | resolver |
| `VSC4002` | import cycle                                                    | modules  |
| `VSC4003` | module specifier does not resolve                               | modules  |
| `VSC4004` | duplicate import alias                                          | modules  |
| `VSC4005` | malformed module specifier                                      | modules  |
| `VSC4006` | imported module has no declaration with that name **(new)**     | resolver |
| `VSC4007` | module alias used as a value or type **(new)**                  | resolver |

`VSC4006` and `VSC4007` were added because `VSC4001` means "exists but is private"; a name that
does not exist at all, and an alias used as a value, are different mistakes and deserve different
codes. Both are recorded in `specification/ERRORS.md`.

## 5. Files created or modified

Created: `compiler/symbols/`, `compiler/modules/`, `compiler/resolver/` (sources, package
manifests, tsconfigs, 5 test files), `conformance/valid/modules/`, nine
`conformance/invalid/module/` projects, `design/decisions/0012-semantic-analysis-layering.md`, this
report.

Modified: `compiler/parser/src/parser.ts` (qualified names), `specification/SYNTAX.md`,
`specification/ERRORS.md`, `compiler/lexer/src/diagnostics.ts` (two codes), `tsconfig.json`,
`vitest.config.ts`, `package.json`, `README.md`, `phase-1/IMPLEMENTATION_PLAN.md`,
`design/decisions/README.md`.

## 6. Tests

391 passing, 0 failing.

| Package  | Tests |
| -------- | ----- |
| lexer    | 139   |
| parser   | 163   |
| symbols  | 6     |
| modules  | 15    |
| resolver | 68    |

## 7. Conformance results

- `conformance/invalid/module`: 9 of 9 report exactly their declared codes, no extra noise.
- `conformance/valid`: 16 programs resolve with zero errors (the two module programs included).
- `examples`: 7 programs resolve with zero errors.
- Lexical, syntax and type categories unchanged; the type category is still **pending** and is not
  claimed as passing anywhere.

## 8. Quality gates

| Gate                              | Result                          |
| --------------------------------- | ------------------------------- |
| TypeScript type checking          | pass                            |
| ESLint                            | pass                            |
| Prettier format check             | pass                            |
| Production build (six packages)   | pass                            |
| Full test suite                   | 391/391                         |
| `npm run verify`                  | exit 0                          |
| Clean install (`npm ci`, no dist) | exit 0, 391 tests               |
| GitHub Actions, Node 20 and 22    | green at `45cb66e` on both jobs |

## 9. Known limitations

- No type checking: `VSC3002` to `VSC3028` are untouched, and the 15 type conformance programs stay
  pending.
- Assignment to a `let` (`VSC3004`) is not checked; it belongs with the type checker.
- Unused local bindings (`VSC3102`) are not reported.
- Qualified names are limited to one module prefix (`alias.Name`); `alias.sub.Name` is rejected.
- The standard library does not exist, so `std/...` imports report `VSC4003` rather than resolving.
- Packages and module roots from a manifest are not implemented; resolution is always relative to
  the importing file.
- Nesting limits: the parser reports `VSC2011` beyond 256 levels, the resolver stops walking blocks
  beyond 200.
- A module that fails to load contributes no scope, so a dependent's reference to it is silent
  after the `VSC4003` that already explains the cause.

## 10. Commit SHAs

```
  45cb66e fix(test): alias every workspace package to its source
  4d0d203 docs: record the milestone 3 commit list
  b40ccf9 docs: VSC4006/VSC4007, ADR 0012, status and the milestone 3 report
  0e98516 test(resolver): semantic suites and strict module conformance
  a5c1733 feat(resolver): name resolution across scopes and modules
  a65d772 feat(modules): module graph with specifier resolution and cycle detection
  7d289e9 feat(symbols): symbol table with lexical scopes
  825d20d feat(parser): qualified type names for cross-module types
  df18e76 chore(build): resolve workspace packages from source in tests
  dd86cca docs: fill in the milestone 2 commit list
```

## 11. Next milestone

**Milestone 4: the static type checker.** It consumes `AnalysisResult` and adds types: inference for
`let`, explicit function signatures, return-path checking (`VSC3016`), nullability narrowing
(`VSC3003`), collection and struct typing (`VSC3019`, `VSC3025`), enum and `self` typing, condition
typing (`VSC3021`) and the mutability rules (`VSC3004`, `VSC3028`). Before it can start, the
standard-library method surface used by the examples (`String.length`, `List.append`, `Map.get`,
`Int.toString`) must be specified, or those programs cannot type-check.
