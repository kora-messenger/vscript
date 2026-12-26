# ADR 0019: a printer over the parser's tree, with comments re-attached by offset

Status: accepted (Milestone 8).

## Context

`vsc fmt` had to format VScript without a second parser, without losing comments, and without
changing what a program does. Three facts about the existing compiler decided the design:

1. The parser discards comments. They are trivia: the lexer skips them and no AST node holds one.
2. The AST has no node for parentheses. `(a + b) * c` and `a + b * c` differ only in tree shape.
3. A line break outside brackets ends a statement, so the places a line may be broken are not a
   matter of taste: they are the places the grammar allows.

## Decision

### Print the tree; do not re-lex it into a new one

The formatter consumes `Program` from `@vscript/parser` and produces a document. Re-parsing text
would mean a second grammar, and a second grammar drifts from the first.

### Collect comments in the lexer, attach them by offset

`LexOptions.collectComments` makes the lexer record `{ kind, text, start, end }` for every comment
it skips. The printer walks the tree in source order, so a cursor over those records is enough: a
comment is either printed before the next node that starts after it, or appended to the node that
ended on the same line. This is the smallest change that keeps a single source of truth for what a
comment is, and it is off by default so the compiler's hot path is untouched.

### A document model, so breaking is a decision rather than a string

`doc.ts` implements a Wadler-style printer: `group` decides between flat and broken, `line` and
`softline` render differently in each mode, `indent` nests. It is about 200 lines, has no
dependencies, and makes width handling testable.

### Break only where the grammar allows

`group` is used only inside `(`, `[` and literal `{ }`. A long binary expression is printed on one
line even past the width, because breaking it would end the statement. This is the decision most
likely to surprise a user, so it is stated in `FORMAT.md` §3 rather than hidden.

### Reconstruct parentheses from precedence

Because the tree has no parenthesis node, the printer passes a minimum precedence down and wraps a
child that is too weak for its position. This keeps `(a + b) * c` and `a - (b - c)` intact and
removes parentheses the source had but the tree never recorded.

Struct and map literals need one more rule: `{` at the start of an expression opens a block
(`SYNTAX.md` §2.6), so such a literal is parenthesized in a condition, as a left operand, as an
assignment target and as a receiver. The check is deliberately not recursive: each of those positions
wraps its own literal, so anything that contains one already begins with `(`.

### Copy literals verbatim

A literal prints `raw`, the exact source text. Escapes, `1_000_000` and `1.50e3` cannot drift, which
is what "string contents must remain unchanged" requires.

## Consequences

- Formatting is idempotent by construction: every rule is a function of the tree, and the tree of the
  output is the tree of the input.
- Comments inside a literal or between a receiver and its `.` are attached to the nearest following
  node, which can move them a line. `FORMAT.md` §7 documents the rule that decides where they go.
- A block comment's interior is re-indented to the comment's column; alignment inside it is relative
  and survives, but the original column does not.
- The printer has no configuration beyond line width. A style with options is a product decision
  nobody has asked for yet, and `vsc fmt` is expected to be one answer, not a family of them.
