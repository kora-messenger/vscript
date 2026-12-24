# VScript Conformance Suite

Each directory holds programs that a conforming implementation must accept or reject.

```
valid/                 must compile and run without diagnostics
invalid/lexical/       must produce the VSC10xx code named in EXPECT-ERROR
invalid/syntax/        must produce the VSC2xxx code named in EXPECT-ERROR
invalid/type/          must produce the VSC3xxx code named in EXPECT-ERROR
```

## Expectation comments

Every invalid program begins with a line:

```
// EXPECT-ERROR: VSC1003
```

A file may list several codes, comma separated, when one mistake legitimately produces several
diagnostics. The runner asserts that each listed code is reported; extra diagnostics are a failure,
because an implementation that reports noise is not conforming.

`// EXPECT-OUTPUT:` in a valid program declares the exact standard output the program must
produce once the VM milestone lands.

## Status of the categories

| Category | Checkable from | Runner behaviour today |
|----------|----------------|------------------------|
| `valid/` | lexer (Milestone 1) | tokenized, must report zero diagnostics; parsing is `pending` |
| `invalid/lexical/` | lexer (Milestone 1) | asserted |
| `invalid/syntax/` | parser (Milestone 2) | reported `pending`, never `passing` |
| `invalid/type/` | checker (Milestone 4) | reported `pending`, never `passing` |

A category that cannot yet be checked is reported as pending. The suite never reports a pending
category as passing.
