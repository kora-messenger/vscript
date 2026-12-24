# Milestone 2 Report: Parser and Abstract Syntax Tree

**Date:** 2026-12-24
**Repository:** `kora-messenger/vscript`, branch `main`, private

## 1. Implemented parser capabilities

Recursive descent over the full grammar of `specification/SYNTAX.md`:

- module: imports, then declarations; `export` on `fn`, `struct`, `enum`, `const`;
- declarations: functions (parameters, return types, bodies), structs (fields and methods in any
  order), enums, constants;
- types: named, generic with nested type arguments, nullable `T?`, function types `fn(T) -> R`;
- statements: `let`/`var`, nested declarations, blocks, `if`/`else if`/`else`, `while`, `for in`,
  `return`, `break`, `continue`, `throw`, `try`/`catch`;
- expressions: every literal, list, map and struct literals, identifiers, unary, all binary
  operators at their specified precedence, assignment and compound assignment, calls with
  positional and labelled arguments, member access and indexing;
- statement terminator rules, including continuation inside `()`/`[]`, after a trailing operator,
  comma, colon or `else`, and the optional terminator before `}`.

Precedence and associativity are the ones in `SYNTAX.md` §2.5: `* / %` over `+ -` over range over
comparison over equality over `&&` over `||` over assignment; `+ - * / %` and `&& ||` are left
associative, assignment is right associative, and equality, comparison and range are
non-associative and reported as `VSC2002` when chained.

## 2. AST architecture

- `compiler/ast` holds the node definitions: plain immutable data with a string `kind` and a
  `span` on every node. No methods and no hidden state, so nodes can be serialised, compared and
  copied.
- Nodes are a discriminated union: `Expression`, `Statement`, `TopLevelDeclaration`,
  `TypeExpression`, `Program`. TypeScript narrows on `kind`, so a later stage cannot silently
  handle the wrong shape.
- Parentheses are not nodes. The parser drops them and widens the inner node's span to cover
  them, which keeps spans pointing at real source text and lets the formatter re-insert
  parentheses from precedence.
- Two recovery nodes, `ErrorExpression` and `ErrorStatement`, exist so a failed parse can still
  produce a tree. They only appear when `hasErrors` is true.
- The parser never decides semantics: `AssignmentExpression` accepts any expression as a target,
  `nil` is not checked against nullability, and `self` is not special. Those are checker rules.
- `dumpProgram` renders a tree for `vsc-parse` and for tests.

## 3. Files created or modified

Created:

```
compiler/ast/{package.json,tsconfig.json}
compiler/ast/src/{nodes.ts,dump.ts,index.ts}
compiler/parser/{package.json,tsconfig.json}
compiler/parser/src/{parser.ts,index.ts,cli.ts}
compiler/parser/tests/{helpers,precedence,declarations,statements,errors,robustness,conformance}.test.ts
conformance/valid/014_conditions_labels_commas.vs
docs/milestones/milestone-02-parser.md
```

Modified:

```
tsconfig.base.json            new shared compiler options
tsconfig.json                 type checking with workspace path mappings
vitest.config.ts              package aliases resolve to source
package.json                  build order across the three packages
compiler/lexer/tsconfig.json  new, per-package build
compiler/lexer/package.json   build script
compiler/lexer/src/diagnostics.ts   added VSC2011
compiler/lexer/tests/conformance.test.ts  syntax is no longer "pending"
specification/SYNTAX.md       four rules the implementation forced (see section 8)
specification/ERRORS.md       VSC2011
phase-1/IMPLEMENTATION_PLAN.md  milestone 2 done
README.md                     status, tooling, limitations
```

The lexer's own behaviour was not changed. The only lexer edits are one new diagnostic code and a
test that stops calling the syntax category pending.

## 4. Tests passing

```
compiler/lexer/tests    137 passed
compiler/parser/tests   161 passed
total                   298 passed, 16 files
```

## 5. The nine syntax conformance programs

All nine report exactly their declared code and nothing else, which the runner asserts strictly:

| Program                           | Code    | Reported |
| --------------------------------- | ------- | -------- |
| `001_top_level_statement.vs`      | VSC2001 | VSC2001  |
| `002_chained_comparison.vs`       | VSC2002 | VSC2002  |
| `003_statement_struct_literal.vs` | VSC2003 | VSC2003  |
| `004_reserved_construct.vs`       | VSC2004 | VSC2004  |
| `005_import_after_declaration.vs` | VSC2005 | VSC2005  |
| `006_missing_terminator.vs`       | VSC2007 | VSC2007  |
| `007_unclosed_delimiter.vs`       | VSC2009 | VSC2009  |
| `008_export_import.vs`            | VSC2006 | VSC2006  |
| `009_question_outside_type.vs`    | VSC2008 | VSC2008  |

The 17 lexical programs still report their lexical codes through the parser, the 14 valid
programs and all 7 examples parse with zero diagnostics, and the 15 type programs are reported
pending.

## 6. Quality gates

```
npm run typecheck     clean
npm run lint          clean
npm run format:check  clean
npm run test          298 passed
npm run build         three packages emitted
npm run verify        exit 0
GitHub Actions        Node 20 and 22
```

Two defects were found by running the gates rather than by reading the code:

1. Right operands were parsed at full-expression level, which made `1 - 2 - 3` right associative
   and swallowed `1 < 2 < 3`. Found by the conformance run, fixed by parsing the next precedence
   level down, and locked in by the precedence tests.
2. An infinite loop when a list construct was interrupted by `}`: the recovery helper stopped at
   `}` without consuming it, so the loop retried the same token forever. Found by the robustness
   suite, fixed with progress guards in every list loop and a `}` stop condition.

## 7. Commit SHAs

```
  a1d78d3 docs: record the milestone 2 commit SHAs and CI result
  178fbb2 fix(build): declare the lexer dependency of the AST package
  72655ff docs: milestone 2 report and the rules the parser forced
  433f6c2 test(parser): parser suite and strict conformance for the syntax category
  f5d03e1 feat(parser): recursive descent parser for VScript 0.1
  5ebea2b feat(ast): abstract syntax tree for VScript 0.1
  d00f5be docs: milestone 1 report and corrected program counts
```

Pushed to `kora-messenger/vscript` on `main`; GitHub Actions green on Node 20 and 22 at
`178fbb2`.

## 8. Remaining limitations

- No type checker, so no VScript program can run yet.
- `conformance/invalid/type` (15 programs) stays pending.
- The parser does not validate semantics: assignment targets, nullability, `self`, arity and
  argument labels are all deferred to the checker.
- Nesting beyond 256 parser levels is `VSC2011`, because recursive descent must not overflow the
  stack. That is roughly 128 nested blocks or 256 nested parentheses.
- `as` in an import is parsed as an identifier, not a keyword, so it can still be used as a name.
- No `finally`, no `match`, no closures: reserved or absent by specification.

## 9. Next milestone

**Milestone 3: name resolution and the module graph.** Acceptance criteria: every identifier
resolved to a declaration or reported as undeclared (`VSC3006`), scopes and shadowing enforced,
`import` aliases bound, import cycles reported (`VSC4002`), private access across modules reported
(`VSC4001`), and the `conformance/invalid/module` programs reporting their declared codes.
