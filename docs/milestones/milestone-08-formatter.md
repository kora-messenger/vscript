# Milestone 8: the code formatter

Base commit `8f07189`. `vsc fmt` parses VScript with the compiler's own parser and prints the tree
back as canonical source, with every comment kept and no change in meaning.

## Architecture

`compiler/formatter`, four files:

| File          | Role                                                                                              |
| ------------- | ------------------------------------------------------------------------------------------------- |
| `doc.ts`      | Wadler-style document model: `group`, `line`, `softline`, `indent`, `hardline`, and the renderer. |
| `comments.ts` | A cursor over the comments the lexer recorded, re-attaching them by source offset.                |
| `printer.ts`  | The tree walk: declarations, statements, types, expressions, precedence, braces.                  |
| `index.ts`    | `format(text)` and `isFormatted(text)`, both returning diagnostics instead of throwing.           |

The lexer gained one opt-in option, `collectComments`, and `LexResult.comments`. Comments are
recorded where the lexer already skips them, so there is still exactly one definition of what a
comment is. The option is off by default, so the compiler's token stream is unchanged.

## Rules

`specification/FORMAT.md` is normative: two-space indents, 100 columns, one blank line between
declarations, imports as one block, `{}` for an empty block, `} else {` and `} catch (e: Error) {`,
no trailing commas, enum members comma separated one per line, ranges tight (`1..=10`), binary
operators spaced, literals copied verbatim.

Three rules exist because of the language rather than taste:

1. **A line only breaks inside brackets.** `LANGUAGE.md` §3.7 ends a statement at a line break
   outside brackets, so breaking a binary expression would produce source that does not compile.
   A long expression stays long.
2. **Parentheses are reconstructed from precedence**, because the AST keeps no parenthesis node.
   `(a + b) * c` and `a - (b - c)` survive; `((a))` becomes `a`.
3. **A struct or map literal that would begin an expression is parenthesized**, because `{` there
   opens a block (`SYNTAX.md` §2.6). This covers conditions, left operands, assignment targets and
   receivers.

## CLI

`vsc fmt <file|directory>`, with `--write` and `--check`.

```bash
vsc fmt src/main.vs            # formatted source to stdout
vsc fmt src/main.vs --write    # rewrite in place
vsc fmt . --check              # exit 1 when anything is unformatted
```

Exit codes follow the existing convention: `0` success, `1` a `--check` found an unformatted file,
`2` the command or the source was invalid. A file that does not parse is reported and left
untouched. `init`, `check`, `run` and `build` are unchanged and still pass their tests.

## Defects found and fixed while building it

- Enum members were printed one per line without commas. The grammar requires commas
  (`SYNTAX.md` §2.2), so the output did not parse.
- `catch` printed `catch e: Error`, but the grammar requires `catch (e: Error)`.
- A struct literal at the start of a condition printed without parentheses, which re-parsed as a
  block.
- A multi-line block comment gained indentation on every pass, so formatting was not idempotent.
- Struct members doubled the blank line between the field run and the method run.
- A single file printed nothing when it was already formatted, which made `fmt` useless in a pipe.

## Tests

135 new tests, 857 in total:

| Suite                                                                              | Tests |
| ---------------------------------------------------------------------------------- | ----- |
| `format.test.ts` — rules, precedence, comments, width, invalid source, idempotence | 115   |
| `cli/tests/fmt.test.ts` — print, `--check`, `--write`, projects, argument handling | 20    |

`semantics.test.ts` is part of the 115 and is the one that matters most: every example, valid
conformance program and standard-library module is formatted and executed both ways, and status,
stdout, stderr and return value must match. Four extra programs cover nested collections and struct
methods, `break`/`continue` in a loop, recursion with precedence, and `throw`/`catch`.

## Quality gates

| Gate                              | Result     |
| --------------------------------- | ---------- |
| `npm run typecheck`               | pass       |
| `npm run lint`                    | pass       |
| `npm run format:check`            | pass       |
| `npm run build` (11 packages)     | pass       |
| `npm run test`                    | 857 passed |
| `npm run verify`                  | pass       |
| clean `npm ci` + `npm run verify` | pass       |
| GitHub Actions, Node 20 and 22    | see below  |

## Commits

```
  recorded in the commit that adds them
```

## Known limitations

- No break outside brackets, so a long arithmetic expression stays on one line.
- A comment inside a list literal, or between a receiver and its `.`, attaches to the next node and
  may move a line.
- One style, one option (line width, through the API only).
- The formatter does not fix syntax errors; it reports them and leaves the file alone.
- Struct and enum bodies keep their members in source order; the formatter does not group or sort.

## Next milestone

The language server and debugger. The package manager and registry stay after them, as agreed.
