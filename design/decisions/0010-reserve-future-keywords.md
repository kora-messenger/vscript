# ADR 0010: Reserve future keywords now

**Status:** accepted (2026-12-24)

## Context

Adding a keyword after release breaks every program that used that word as an identifier.

## Decision

Reserve the words listed in `specification/KEYWORDS.md` §2 now. They lex as `ReservedWord` and
produce `VSC1011`.

## Consequences

- Some natural identifiers (`type`, `from`, `do`, `where`, `match`) are unavailable today.
- The language can add those features later without a breaking change.
- The reservation list is part of the language version, and shrinking it is also a breaking change.
