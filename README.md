# VScript

VScript is an independent, statically typed, general-purpose programming language developed by
Veltravia Technologies. Source files use the `.vs` extension. It compiles to bytecode and runs on
its own virtual machine: a VScript program does not need Python, JavaScript or TypeScript to run.

This repository holds the language: the specification, the compiler, the runtime, the standard
library, the tooling and the conformance suite. It is not part of the Veltravia AI codebase and
does not import from it.

## Status

The project is at the start of Phase 1. This table is the authoritative statement of what exists.
Anything not marked implemented does not exist yet, and no document in this repository claims
otherwise.

| Component                            | State                                                             | Evidence                                                    |
| ------------------------------------ | ----------------------------------------------------------------- | ----------------------------------------------------------- |
| Language specification v0.1          | **implemented**                                                   | `specification/`, audited for internal consistency          |
| Conformance suite                    | **implemented** (lexical, syntax and module categories checkable) | `conformance/`, 66 programs                                 |
| Lexer                                | **implemented**                                                   | `compiler/lexer`, 141 tests                                 |
| Token dumper (`vsc-lex`)             | **implemented**                                                   | `compiler/lexer/src/dump.ts`                                |
| Parser and AST                       | **implemented**                                                   | `compiler/ast`, `compiler/parser`, 165 tests                |
| Symbols, module graph, name resolver | **implemented**                                                   | `compiler/symbols`, `compiler/modules`, `compiler/resolver` |
| Type checker                         | **implemented**                                                   | `compiler/checker`, 186 tests                               |
| Intermediate representation          | **implemented**                                                   | `compiler/ir`, typed and lowered                            |
| Typed IR                             | **implemented**                                                   | `compiler/ir`, 6 tests                                      |
| Bytecode compiler and validator      | **implemented**                                                   | `compiler/bytecode`, 18 tests                               |
| Virtual machine                      | **implemented**                                                   | `compiler/vm`, 74 tests                                     |
| `vsc` CLI                            | **implemented**                                                   | `compiler/cli`, 60 tests, `docs/CLI.md`                     |
| Code formatter                       | **implemented**                                                   | `compiler/formatter`, 115 tests, `FORMAT.md`, ADR 0019      |
| Standard library modules             | **implemented** (`std/math`, `std/string`, `std/collections`)     | `stdlib/`, `STDLIB.md` §6                                   |
| Language server and debugger         | not started                                                       | Milestone 9                                                 |
| Package manager and registry         | not started                                                       | Milestone 10                                                |
| Native backend                       | not started                                                       | Milestone 11                                                |

`phase-1/IMPLEMENTATION_PLAN.md` lists every milestone with its acceptance criteria.

## Try it

```bash
npm install
npm run build

node compiler/cli/dist/bin.js init demo      # a project: vsc.json, src/main.vs, src/greeting.vs
node compiler/cli/dist/bin.js run demo       # Hello, world!
node compiler/cli/dist/bin.js check demo     # type-check without running
node compiler/cli/dist/bin.js build demo     # bytecode in demo/build/main.vsb
node compiler/cli/dist/bin.js run examples/project
node compiler/cli/dist/bin.js fmt examples/project --check   # is it formatted?
node compiler/cli/dist/bin.js fmt examples/project --write   # format it in place

npm run verify        # type check, lint, format check, build, tests

node compiler/lexer/dist/dump.js examples/hello.vs   # tokens
node compiler/parser/dist/cli.js examples/hello.vs   # syntax tree
```

`vsc` is documented in `docs/CLI.md`.

`vsc-lex` prints every token with its line, column, kind and literal value. `vsc-parse` prints the
syntax tree and reports syntax errors. Both print diagnostics in the format of
`specification/ERRORS.md` and exit 1 when a file has errors.

`vsc check` and `vsc build` never execute a program; only `vsc run` does. `vsc fmt` never compiles
and never changes a program's meaning: it parses, prints, and refuses input it cannot parse.

## The language in one screen

```vs
import "geometry" as geo

struct Point {
  x: Int
  y: Int

  fn scaled(by: Int) -> Point {
    return Point { x: self.x * by, y: self.y * by }
  }
}

fn classify(n: Int) -> String {
  if n % 15 == 0 {
    return "FizzBuzz"
  }
  return String(n)
}

fn main() -> Int {
  let p = Point { x: 3, y: 4 }.scaled(by: 2)
  let names: List<String> = ["ada", "grace"]
  for name in names {
    println(name)
  }
  try {
    println(String(geo.squareArea(p.x)))
  } catch (e: Error) {
    eprintln(e.message)
    return 1
  }
  return 0
}
```

Design commitments: static typing with local inference, `let` immutable and `var` mutable,
explicit `Int`/`Float` with no implicit conversion, no truthiness, nullable types that must be
narrowed before use, reference counting with deterministic destruction, and a single-threaded
0.1 with a structured-concurrency direction that is reserved but not implemented.

## Repository layout

```
specification/   normative language documents (start with LANGUAGE.md)
design/decisions/  architecture decision records
phase-1/         milestone plan and status
compiler/lexer/  lexer: tokens, spans, diagnostics, tests
compiler/ast/    AST node definitions, spans, tree dumper
compiler/parser/ parser: recursive descent, error recovery, tests
conformance/     valid and invalid programs with expected diagnostics
examples/        example programs
docs/            style guide and implementation notes
```

Each compiler stage becomes its own npm workspace under `compiler/` when its milestone starts.
Empty directories are not committed and no component is described as implemented before it is.

## Quality gates

Every milestone must pass, with evidence in the milestone report:

```bash
npm run typecheck     # tsc, strict, no emit
npm run lint          # ESLint
npm run format:check  # Prettier
npm run test          # Vitest
npm run build         # tsc, emits compiler/lexer/dist
```

A test is only reported as passing when it was executed. The conformance runner reports categories
it cannot check yet as `pending`, never as passing. The syntax category asserts the exact set of
diagnostic codes, so a parser that reports the right code plus noise fails.

## Known limitations

- There is no package manager and no registry: `MODULES.md` §8 leaves packages to a later milestone,
  and a project is compiled from a source tree.
- The standard library has three modules. `std/io`, `std/fs`, `std/time` and `std/json` need a
  permission model that 0.1 does not have, so importing one reports `VSC4003`.
- The standard library has no user-defined generics, so `std/collections` offers per-element-type
  helpers (`sum`, `sumFloats`, `sortInts`, `sortStrings`) instead of one generic function.
- Runtime failures report a line and column without a module name, because a source-map entry does
  not carry a module id yet.
- A nested function cannot capture an outer local (`VSC3018`); there are no closures.
- `let` narrowing applies to the branch that tested for `nil`, so `if x == nil { return }` followed by
  a use of `x` is still `VSC3003`. Write `if x != nil { ... }` instead.
- The parser does not validate semantics: `a + b = c` parses, because whether a target is
  assignable is the checker's decision.
- Nesting deeper than 256 parser levels is reported as `VSC2011` instead of being parsed, because
  the parser is recursive descent and must not overflow the stack.
- `as` in an import is an ordinary identifier, not a keyword, so it could also be used as a name.
  Reserving it is a candidate change for 0.2.
- Reference cycles leak; the runtime counts allocations but does not collect them (`LANGUAGE.md` §14).
- The conformance suite has no category for the standard library; its functions are covered by the
  CLI and standard-library tests instead.
- The formatter never breaks a line outside brackets, because a break there would end the statement
  (`FORMAT.md` §3), so a long arithmetic expression stays long.
- A comment inside a list literal or between a receiver and its `.` is attached to the next node, so
  it can move a line.
- `vsc fmt` has one style and one option (line width through the API). It does not fix syntax errors
  and never edits a file it could not parse.

## Contributing

Read `specification/LANGUAGE.md` before changing behaviour, and `docs/STYLE.md` before changing
code. A behaviour change needs a specification change and a conformance program in the same pull
request. `design/decisions/` records why the language is the way it is; add a record rather than
rewriting history.

## License

Proprietary, Veltravia Technologies. All rights reserved. No license is granted by this repository
until one is published.
