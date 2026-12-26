# Milestone 7: the `vsc` toolchain and the standard library

Base commit `fe62d36`. This milestone finished what an earlier session left half-built: three
standard-library modules written in VScript, the `vsc` command line, the language features those two
needed, and a test suite that proves check and build never execute a program.

## What was already there

The working tree carried the standard-library sources, the CLI package, a standard-library file
system in `compiler/modules`, Float and String intrinsics, and cross-module constant support. Two
tests failed and `vsc check` and `vsc build` executed the programs they analysed.

## The two failing tests

**`standard library contracts > implements nothing the specification does not list`.** The VM gained
nine Float methods and eight String methods; `specification/STDLIB.md` had no rows for them, and the
contract test parses that document, so the VM had seventeen built-ins nobody had written down. Fixed
by documenting them in §4.1 and §4.3, which is the correct direction: the document is normative and
the test exists to stop the two drifting.

**`module graph > reports a standard library module that is not implemented`.** The test asserted
the old behaviour, `std/math` is "planned but not implemented". That is exactly what this milestone
changes, so the assertion was replaced with two that describe the new rules rather than deleted:
`std/math` resolves through the standard-library root and appears in the graph, and a module that
does not exist (`std/quantum`) reports `VSC4003` with "does not exist".

## Check and build no longer execute

`runProgram` gained `execute?: boolean`. With `execute: false` the pipeline stops after validation
and returns `stage: 'checked'` with `execution: undefined`, so a caller cannot mistake "validated" for
"ran". Output suppression was rejected: a program whose side effect is not printing would still have
run it.

Four regression tests hold this: `check` and `build` produce no program output for a program that
prints on both streams, `check` succeeds on a program that would divide by zero at run time, and
`run` on the same program still executes it.

## A resolution bug the example project found

The CLI rooted the module graph at the project directory while passing `src/main.vs` as the entry.
Module ids are flattened to basenames, so `std/...` imports inside that layout resolved to modules
that never entered the graph, and every member access on a standard-library alias lowered to
`VSC6001`. `MODULES.md` §2 resolves a specifier relative to the importing file, so the graph is now
rooted at the entry file's own directory. `examples/project` is the regression case.

## The `vsc` command line

`compiler/cli`, documented in `docs/CLI.md`.

| Command                   | Behaviour                                                                 |
| ------------------------- | ------------------------------------------------------------------------- |
| `vsc init [dir]`          | writes `vsc.json`, `src/main.vs`, `src/greeting.vs`; refuses to overwrite |
| `vsc check <file\|dir>`   | parse, resolve, type-check, lower, compile, validate; never executes      |
| `vsc run <file\|dir>`     | the same pipeline, then executes with streaming output                    |
| `vsc build <file\|dir>`   | the same pipeline, then writes `build/<name>.vsb`                         |
| `vsc help`, `vsc version` | usage and `vsc 0.1.0`                                                     |

Exit codes: `0` success, `1` the program failed, `2` the command was invalid or the program never
ran. Options: `--out <path>`, `--max-steps <count>`.

## The standard library

Three modules, shipped as source in `stdlib/`, imported by name, documented in `STDLIB.md` §6.

- `std/math`: `PI`, `E`, `TAU`, `abs`, `absInt`, `min`, `max`, `minInt`, `maxInt`, `clamp`, `sqrt`,
  `power`, `floor`, `ceil`, `round`, `truncate`, `sin`, `cos`, `tan`, `toRadians`, `toDegrees`,
  `sign`, `hypot`.
- `std/string`: `isEmpty`, `upper`, `lower`, `trim`, `contains`, `startsWith`, `endsWith`, `indexOf`,
  `replace`, `split`, `substring`, `repeat`, `reverse`, `join`, `padStart`.
- `std/collections`: `sum`, `sumFloats`, `average`, `minInt`, `maxInt`, `minFloat`, `maxFloat`,
  `maxLength`, `containsInt`, `containsString`, `indexOfInt`, `indexOfString`, `countInt`,
  `sortInts`, `sortStrings`, `reverseInts`, `reverseStrings`, `uniqueInts`, `uniqueStrings`,
  `takeInts`, `dropInts`, `mapGetOrInt`, `mapGetOrString`, `mapKeys`, `mapValues`.

### Language features they needed

Nine `Float` methods (`sqrt`, `pow`, `sin`, `cos`, `tan`, `floor`, `ceil`, `round`, `trunc`) and
eight `String` methods (`toUpperCase`, `toLowerCase`, `trim`, `indexOf`, `replace`, `split`,
`substring`, `compareTo`). They are methods, not prelude functions, because a prelude `sqrt` would be
shadowed by `std/math`'s own `sqrt` and the wrapper would recurse (ADR 0018). `String.compareTo`
exists because `LANGUAGE.md` gives `<` no meaning for strings (`VSC3027`) and `sortStrings` needs an
ordering.

Cross-module constants were wired end to end: the checker records a constant's type on its symbol,
and lowering folds every module's constants in a pre-pass so a module lowered before the one that
declares a constant still sees its value.

## Tests

722 in total, 68 more than Milestone 6:

| Package  | Tests |
| -------- | ----- |
| lexer    | 141   |
| parser   | 165   |
| symbols  | 6     |
| modules  | 16    |
| resolver | 70    |
| checker  | 186   |
| IR       | 6     |
| bytecode | 18    |
| VM       | 74    |
| CLI      | 40    |

The CLI suite covers help, version, unknown commands and options, missing targets, `init` (creation,
current directory, refusal to overwrite), `check` (clean file, type error with location and code,
syntax error, project directory, missing import, circular import, duplicate alias, private symbol),
`run` (single file, project module, standard library, runtime error with location, uncaught error,
`--max-steps`, no execution after a type error), `build` (artifact shape, `--out`, project directory,
refusal on a failed check), the no-side-effect guarantees, and three working-directory cases.

## Quality gates

| Gate                              | Result     |
| --------------------------------- | ---------- |
| `npm run typecheck`               | pass       |
| `npm run lint`                    | pass       |
| `npm run format:check`            | pass       |
| `npm run build` (10 packages)     | pass       |
| `npm run test`                    | 722 passed |
| `npm run verify`                  | pass       |
| clean `npm ci` + `npm run verify` | pass       |
| GitHub Actions, Node 20 and 22    | pass       |

## Commits

```
  35239aa feat(modules): resolve std/... through a standard-library root
  128060e feat(checker): Float and String intrinsics with documented contracts
  588eb56 feat(ir): read a constant through a module alias
  6fe8734 feat(vm): stop the pipeline after validation when execution is off
  29c0cc3 feat(cli): the vsc command line
  bd15bb2 feat(stdlib): std/math, std/string and std/collections
  e015844 docs: ADR 0018, the CLI guide, the README and the milestone 7 report
  31f072a test(conformance): check examples with the standard library behind them
```

## Known limitations

- No package manager or registry; a project is compiled from a source tree.
- `std/io`, `std/fs`, `std/time`, `std/json` are planned and report `VSC4003`.
- No user-defined generics, so `std/collections` is per element type.
- A runtime failure reports a line and column without a module name.
- `let` narrowing applies inside the branch that tested for `nil`, so an early-return guard still
  needs `if x != nil { ... }`.
- No closures (`VSC3018`), so a module cannot build a comparator or callback.
- The VM counts allocations but does not collect them.

## Next milestone

The intermediate representation is already typed and the bytecode is validated, so the next step in
the roadmap is the formatter, then the language server. The registry stays behind them: `MODULES.md`
§8 still describes packages as future work, and nothing in this milestone claims otherwise.
