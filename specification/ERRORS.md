# VScript Diagnostics

**Normative.** Every diagnostic a VScript implementation reports has a stable code. Codes are
grouped by the stage that produces them. A code MUST NOT be reused for a different condition, and a
condition MUST NOT be reported under two codes.

## 1. Format

```
path/to/file.vs:12:7: error[VSC1003]: invalid numeric literal: misplaced underscore
   |
12 |   let n = 1__0
   |           ^^
```

Rules:

1. The header is `path:line:col: severity[code]: message`, 1-based line and column.
2. Columns count Unicode scalar values from the start of the line; a tab counts as one column.
3. The message is a lower-case sentence fragment without a trailing period, stating what is wrong
   and, where possible, how to fix it.
4. One primary span is underlined. Additional related spans MAY be shown as notes.
5. Diagnostics for one file are sorted by position. Diagnostics across files are sorted by module
   order, then position.
6. Warnings use `warning[VSCxxxx]` and do not affect exit status. Errors do.

## 2. Lexical diagnostics (`VSC1xxx`)

| Code      | Condition                                                  | Message shape                                                                                  |
| --------- | ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `VSC1001` | source is not valid UTF-8                                  | `source file is not valid UTF-8 at byte N`                                                     |
| `VSC1002` | base prefix with no digits                                 | `invalid numeric literal: expected digits after '0x'`                                          |
| `VSC1003` | misplaced underscore, leading zero, or malformed digit run | `invalid numeric literal: misplaced '_'`                                                       |
| `VSC1004` | literal does not fit its type                              | `integer literal is out of range for Int`                                                      |
| `VSC1005` | unterminated string or block comment                       | `unterminated string literal` / `unterminated block comment`                                   |
| `VSC1006` | malformed float literal                                    | `invalid float literal: expected a digit before '.'`                                           |
| `VSC1007` | non-ASCII character in identifier                          | `non-ASCII character 'é' in identifier; identifiers are ASCII in VScript 0.1`                  |
| `VSC1008` | unknown or malformed escape                                | `invalid escape sequence '\\q'; supported: \\n \\t \\r \\0 \\\\ \\" \\u{...}`                  |
| `VSC1009` | character cannot begin any token                           | `unexpected character '$'`                                                                     |
| `VSC1010` | single-quoted text                                         | `single quotes are not string literals; use double quotes (VScript 0.1 has no character type)` |
| `VSC1011` | reserved word                                              | `'match' is reserved for a future version of VScript and cannot be used`                       |
| `VSC1012` | digit invalid for the base                                 | `invalid digit '2' in binary literal`                                                          |
| `VSC1099` | internal lexer invariant                                   | `internal lexer error` (never expected; a test asserts it is unreachable)                      |

## 3. Syntax diagnostics (`VSC2xxx`)

| Code      | Condition                                                |
| --------- | -------------------------------------------------------- |
| `VSC2001` | executable statement at module top level                 |
| `VSC2002` | non-associative operator chained (`a < b < c`)           |
| `VSC2003` | statement begins with a struct or map literal            |
| `VSC2004` | reserved construct used (`match`, `async`, `spawn`, ...) |
| `VSC2005` | `import` after another declaration                       |
| `VSC2006` | `export` on a construct that cannot be exported          |
| `VSC2007` | expected a statement terminator                          |
| `VSC2008` | unexpected token / expected a specific token             |
| `VSC2009` | unclosed delimiter                                       |
| `VSC2010` | empty expression where one is required                   |
| `VSC2011` | nesting deeper than the implementation limit             |

## 4. Type diagnostics (`VSC3xxx`)

| Code      | Condition                                                             |
| --------- | --------------------------------------------------------------------- |
| `VSC3001` | `_` used as a binding name                                            |
| `VSC3002` | assignment of the wrong type                                          |
| `VSC3003` | nullable value used where non-null is required                        |
| `VSC3004` | assignment to a `let`, `const` or parameter                           |
| `VSC3005` | duplicate declaration in one scope                                    |
| `VSC3006` | undeclared name, or use before declaration completes                  |
| `VSC3007` | `const` initializer is not a compile-time constant                    |
| `VSC3008` | `Map` key type is not `Int`, `Float`, `Bool` or `String`              |
| `VSC3009` | `T??`                                                                 |
| `VSC3010` | empty collection literal with no inferable element type               |
| `VSC3011` | invalid unary operator for the operand type                           |
| `VSC3012` | implicit numeric conversion required (`Int` with `Float`)             |
| `VSC3013` | `==`/`!=` between incompatible types                                  |
| `VSC3014` | type depends on a later use                                           |
| `VSC3015` | wrong argument count or argument type                                 |
| `VSC3016` | function can complete without returning a value                       |
| `VSC3017` | `return` with a value in a `Unit` function                            |
| `VSC3018` | nested function references an enclosing binding (closures not in 0.1) |
| `VSC3019` | struct literal field missing, unknown or duplicated                   |
| `VSC3020` | struct field of its own type without `?`                              |
| `VSC3021` | condition is not `Bool`                                               |
| `VSC3022` | `break`/`continue` outside a loop                                     |
| `VSC3023` | `throw` of a non-`Error`                                              |
| `VSC3024` | `main` has an unsupported signature                                   |
| `VSC3025` | list or map literal element type mismatch                             |
| `VSC3026` | `%` applied to `Float`                                                |
| `VSC3027` | ordering comparison of unordered types                                |
| `VSC3028` | read of a possibly uninitialized `var`                                |
| `VSC3029` | member does not exist on this type                                    |
| `VSC3030` | type cannot be indexed                                                |
| `VSC3031` | value is not callable                                                 |
| `VSC3032` | operator is not defined for these operand types                       |
| `VSC3101` | warning: shadowing a prelude type name                                |
| `VSC3102` | warning: unused binding                                               |
| `VSC3103` | warning: unused import                                                |

## 5. Module diagnostics (`VSC4xxx`)

| Code      | Condition                                             |
| --------- | ----------------------------------------------------- |
| `VSC4001` | private declaration referenced through a module alias |
| `VSC4002` | import cycle                                          |
| `VSC4003` | module specifier does not resolve                     |
| `VSC4004` | duplicate import alias                                |
| `VSC4005` | malformed module specifier                            |
| `VSC4006` | the imported module has no declaration with that name |
| `VSC4007` | a module alias used as a value or a type              |

## 6. Runtime diagnostics (`VSC5xxx`)

These are reported by the VM with a source span and a call stack. They terminate the program; they
are not catchable by `try` (`LANGUAGE.md` §11.3).

| Code      | Condition                                                   |
| --------- | ----------------------------------------------------------- |
| `VSC5001` | integer overflow                                            |
| `VSC5002` | integer division or remainder by zero                       |
| `VSC5003` | index or key out of range                                   |
| `VSC5004` | reserved: float comparison note (informative, never raised) |
| `VSC5005` | list mutated while being iterated                           |
| `VSC5006` | call depth or resource limit exceeded                       |
| `VSC5007` | `Int(Float)` on NaN or out of range                         |
| `VSC5008` | `Int(String)` on a non-integer                              |
| `VSC5009` | allocation limit exceeded                                   |
| `VSC5010` | bytecode format version mismatch                            |
| `VSC5011` | invalid bytecode module                                     |
| `VSC5012` | `nil` dereference                                           |

## 7. Compilation and execution setup (`VSC6xxx`)

| Code      | Condition                            |
| --------- | ------------------------------------ |
| `VSC6001` | construct the compiler cannot lower  |
| `VSC6002` | the module has no entry point to run |

## 8. Internal errors (`VSC9xxx`)

`VSC9001` is an internal compiler error: the compiler failed an invariant it believes is
unreachable. It MUST print the source location and the invariant, and MUST exit with status 3. A
program must never be reported as compiled when this occurs.
