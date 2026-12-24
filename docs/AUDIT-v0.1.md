# v0.1 Specification Audit

**Date:** 2026-12-24
**Scope:** the first assignment: inspect the existing VScript project, report its actual state, and
audit the v0.1 specification for contradictions, missing rules, ambiguous syntax, unsupported
promises and inconsistent examples.

## 1. Actual state found

**There was no VScript project.** No `README.md`, `specification/`, `design/decisions/`,
`phase-1/IMPLEMENTATION_PLAN.md`, `examples/`, `conformance/`, lexer or any `.vs` file existed
anywhere in the workspace, in the Veltravia AI repository, in its history, or in the sibling
project directories. Searches run:

- `find` for `vscript` and `*.vs` across the filesystem, excluding `node_modules`;
- `find` for `specification/LANGUAGE.md` and `IMPLEMENTATION_PLAN*`;
- `git log --all --diff-filter=A --name-only` for any path containing `vscript`;
- the contents of `notes/` and the sibling project directories.

The result was empty. Nothing was overwritten, because there was nothing to overwrite.

**Consequence:** the first assignment's "review the existing files" could not be performed on
existing files. The v0.1 specification was therefore authored in this milestone and then reviewed
as a draft, which is what sections 2 and 3 record. This is stated plainly rather than presenting a
review of files that never existed.

## 2. What was authored

| Document                         | Contents                                                                                                                                                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `specification/LANGUAGE.md`      | the normative language: source text, lexical structure, variables, types, expressions, functions, structs and enums, statements, error handling, entry point, modules, memory, concurrency, comments and formatting, and the explicit "not in 0.1" list |
| `specification/SYNTAX.md`        | the grammar, precedence, the `{` disambiguation rule, reserved and rejected forms                                                                                                                                                                       |
| `specification/TYPES.md`         | the type universe, assignability, inference, numeric rules, conversions, canonical text form, scope, definite assignment, exhaustiveness                                                                                                                |
| `specification/KEYWORDS.md`      | 22 keywords, 20 reserved words, soft names, rationale                                                                                                                                                                                                   |
| `specification/EXECUTION.md`     | the pipeline, each stage's obligations, bytecode requirements, VM requirements, program lifecycle, determinism, resource limits                                                                                                                         |
| `specification/MODULES.md`       | module specifiers, imports, visibility, cycles, initialization order                                                                                                                                                                                    |
| `specification/ERRORS.md`        | every diagnostic code with its condition, the diagnostic format, severity rules                                                                                                                                                                         |
| `design/decisions/0001-0011`     | eleven architecture decisions with context, decision and consequences                                                                                                                                                                                   |
| `phase-1/IMPLEMENTATION_PLAN.md` | twelve milestones with acceptance criteria and status                                                                                                                                                                                                   |
| `docs/STYLE.md`                  | the canonical style the formatter will enforce                                                                                                                                                                                                          |

## 3. Consistency findings and resolutions

Every item below was found while writing and reviewing the draft, and is resolved in the documents
as committed. Each is the kind of defect the audit was asked to find.

| #   | Defect                                                                                                                                   | Resolution                                                                                                                                               |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `T?` nullable types used `?`, but `?` was missing from the operator table, so the lexer could not produce the token the grammar required | `?` added as a token, meaningful only as the nullable suffix; the parser rejects it elsewhere (`VSC2008`)                                                |
| 2   | A map literal written `{ "k": v }` is ambiguous with a block at the start of a statement                                                 | map literals must be written `Map { ... }`; `{` at statement start is always a block (`SYNTAX.md` §2.6)                                                  |
| 3   | The lexer emits terminators inside `{ }` because braces are blocks, which would forbid multi-line struct and map literals                | the parser ignores terminators inside a literal; stated as a parser rule, not a lexer rule (`SYNTAX.md` §2.5)                                            |
| 4   | `else` written on the line after `}` produces a terminator, but the grammar did not say so                                               | the terminator rule for a trailing `else` was separated from the rule for `}` + newline + `else`; the parser skips terminators before `else` and `catch` |
| 5   | `1e` could lex as the integer `1` followed by the identifier `e`                                                                         | a number followed directly by `e` is always an exponent; `1e` is `VSC1006`                                                                               |
| 6   | `00` is valid in some languages as octal and invalid in others                                                                           | explicitly rejected (`VSC1003`); octal requires `0o`                                                                                                     |
| 7   | `.5` could be read as a member access on nothing                                                                                         | explicit lexical error `VSC1006`; `5.` is the integer `5` plus `.`, which the parser rejects                                                             |
| 8   | The vision lists closures, but the draft never said whether nested functions capture                                                     | capture is explicitly forbidden (`VSC3018`) and closures are listed as future work, so no program depends on undefined capture semantics                 |
| 9   | Functions are declared-before-use, which makes mutual recursion impossible                                                               | stated as a limitation, with forward declarations listed as future work, rather than leaving it as an accident                                           |
| 10  | `_` is both a valid identifier and the unused-parameter marker                                                                           | `_` as a binding name is `VSC3001`; as a parameter it is accepted                                                                                        |
| 11  | `T??` was not rejected anywhere                                                                                                          | rejected by the checker (`VSC3009`) so the diagnostic can explain it                                                                                     |
| 12  | `Float` division by zero was described as an error in one place and as IEEE 754 in another                                               | split: `Float`/`0.0` follows IEEE 754; `Int` division or remainder by zero is `VSC5002`                                                                  |
| 13  | String length could mean bytes or characters                                                                                             | defined as Unicode scalar values, and `String` has no index operator in 0.1                                                                              |
| 14  | Example programs declared `Point` after the function that used it, contradicting declare-before-use                                      | examples and conformance programs reordered                                                                                                              |
| 15  | A valid conformance program imported `std/math`, which does not exist, so the suite could never pass                                     | replaced with a local companion module (`conformance/valid/geometry.vs`)                                                                                 |
| 16  | `;` and a following line break produced two terminators                                                                                  | terminator runs collapse into one token; covered by tests                                                                                                |
| 17  | Runtime errors and `throw`n errors were both described as "errors"                                                                       | runtime errors are not catchable; `try` catches only `Error` values                                                                                      |
| 18  | Statements could begin with a struct literal, which is ambiguous with a block                                                            | `VSC2003`, with the grammar rule stated explicitly                                                                                                       |

## 4. Known gaps in v0.1, recorded rather than hidden

1. **The standard-library surface used by the examples is not yet specified.** `String.length`,
   `String.toInt`, `List.append`, `List.length`, `Map.get`, `Map.size`, `Map.entries`,
   `Int.toString` and the prelude functions `String(x)`, `Float(x)`, `Int(x)` are named in the
   examples and in `TYPES.md` §5, but their full signatures belong to Milestone 8. The type checker
   cannot be completed before that surface is written down.
2. **`Error` is a prelude struct, not a hierarchy.** There is no way to distinguish error kinds
   except by the `code` field.
3. **Reference cycles leak** (`LANGUAGE.md` §14). Documented, not fixed.
4. **No concurrency, no generics, no closures, no pattern matching** in 0.1. Reserved or absent by
   design, listed in `LANGUAGE.md` §17.
5. **The conformance suite cannot check syntax or type categories yet.** The runner reports them as
   pending.

## 5. Verdict

The specification is internally consistent as committed, and complete enough to implement the
lexer, which was the gate for Milestone 1. It is **not** yet complete enough to implement the type
checker, because of gap 1 above; closing that gap is part of Milestone 4's entry criteria.

No promise in this repository is made about a component that does not exist.
