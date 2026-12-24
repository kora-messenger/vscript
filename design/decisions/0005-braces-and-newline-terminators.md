# ADR 0005: Braces for blocks, newline-terminated statements

**Status:** accepted (2026-12-24)

## Context

Three options: braces with required semicolons (C, Rust), braces with newline termination (Go),
indentation (Python). VScript wants "modern, clean and readable" and a lexer that cannot be
ambiguous.

## Decision

- Blocks are `{ }`. Indentation is never significant.
- Statements are terminated by a line break; `;` is accepted as an equivalent explicit
  terminator.
- A line break does **not** terminate when the lexer is inside `(` or `[`, or when the last
  significant token is an operator, `,`, `:` or `else`. Both rules are decidable with no lookahead.
- Terminator runs collapse into one token.

## Consequences

- No semicolon noise, no indentation-sensitive lexer, no INDENT/DEDENT state machine.
- A statement cannot be continued by starting the next line with an operator. The formatter places
  the operator at the end of the continued line, so formatted code always means what it looks like.
- This is the one rule most likely to surprise users coming from JavaScript; it is documented in
  `specification/LANGUAGE.md` §3.7 and covered by conformance programs.
