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
| Lexer                                | **implemented**                                                   | `compiler/lexer`, 137 tests                                 |
| Token dumper (`vsc-lex`)             | **implemented**                                                   | `compiler/lexer/src/dump.ts`                                |
| Parser and AST                       | **implemented**                                                   | `compiler/ast`, `compiler/parser`, 161 tests                |
| Symbols, module graph, name resolver | **implemented**                                                   | `compiler/symbols`, `compiler/modules`, `compiler/resolver` |
| Type checker                         | **implemented**                                                   | `compiler/checker`, 167 tests                               |
| Intermediate representation          | **implemented**                                                   | `compiler/ir`, typed and lowered                            |
| Typed IR                             | **implemented**                                                   | `compiler/ir`, 6 tests                                      |
| Bytecode compiler and validator      | **implemented**                                                   | `compiler/bytecode`, 18 tests                               |
| Virtual machine                      | **implemented**                                                   | `compiler/vm`, 72 tests                                     |
| `vsc` CLI and standard library       | not started                                                       | Milestone 8                                                 |
| Package manager and registry         | not started                                                       | Milestone 9                                                 |
| Formatter, language server, debugger | not started                                                       | Milestones 10–11                                            |
| Native backend                       | not started                                                       | Milestone 12                                                |

`phase-1/IMPLEMENTATION_PLAN.md` lists every milestone with its acceptance criteria.

## Try it

```bash
npm install

npm run verify        # type check, lint, format check, tests, build

node compiler/lexer/dist/dump.js examples/hello.vs   # tokens
node compiler/parser/dist/cli.js examples/hello.vs   # syntax tree
```

`vsc-lex` prints every token with its line, column, kind and literal value. `vsc-parse` prints the
syntax tree and reports syntax errors. Both print diagnostics in the format of
`specification/ERRORS.md` and exit 1 when a file has errors.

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

- Only the lexer, AST and parser exist. There is no type checker and no execution yet, so no
  VScript program can be run today.
- The conformance category `invalid/type` is declared but not checkable until Milestone 4.
- The parser does not validate semantics: `a + b = c` parses, because whether a target is
  assignable is the checker's decision.
- Nesting deeper than 256 parser levels is reported as `VSC2011` instead of being parsed, because
  the parser is recursive descent and must not overflow the stack.
- `as` in an import is an ordinary identifier, not a keyword, so it could also be used as a name.
  Reserving it is a candidate change for 0.2.
- Reference cycles will leak once the runtime exists; this is documented in `LANGUAGE.md` §14.
- There is no remote package registry and no `vsc` command yet.

## Contributing

Read `specification/LANGUAGE.md` before changing behaviour, and `docs/STYLE.md` before changing
code. A behaviour change needs a specification change and a conformance program in the same pull
request. `design/decisions/` records why the language is the way it is; add a record rather than
rewriting history.

## License

Proprietary, Veltravia Technologies. All rights reserved. No license is granted by this repository
until one is published.
