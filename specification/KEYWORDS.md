# VScript 0.1 Keywords and Reserved Words

**Normative.** This table is generated from `compiler/lexer/src/tokens.ts`; a test
(`compiler/lexer/tests/keywords.test.ts`) asserts that this document and the implementation agree.
Changing either without the other fails the build.

## 1. Keywords

A keyword cannot be used as an identifier, a field name, a method name or a module alias.

| Keyword    | Category       | Meaning                                       | Spec           |
| ---------- | -------------- | --------------------------------------------- | -------------- |
| `let`      | declaration    | immutable binding                             | LANGUAGE §5.1  |
| `var`      | declaration    | mutable binding                               | LANGUAGE §5.1  |
| `const`    | declaration    | compile-time constant                         | LANGUAGE §5.3  |
| `fn`       | declaration    | function or method                            | LANGUAGE §8.1  |
| `struct`   | declaration    | product type                                  | LANGUAGE §9.1  |
| `enum`     | declaration    | tag type                                      | LANGUAGE §9.3  |
| `import`   | module         | bind an imported module                       | MODULES §2     |
| `export`   | module         | make a declaration visible outside the module | MODULES §4     |
| `return`   | control        | leave the enclosing function                  | LANGUAGE §8.1  |
| `if`       | control        | conditional                                   | LANGUAGE §10.2 |
| `else`     | control        | alternative branch                            | LANGUAGE §10.2 |
| `while`    | control        | pre-tested loop                               | LANGUAGE §10.3 |
| `for`      | control        | iteration over an iterable                    | LANGUAGE §10.5 |
| `in`       | control        | iteration binder                              | LANGUAGE §10.5 |
| `break`    | control        | exit the innermost loop                       | LANGUAGE §10.3 |
| `continue` | control        | next iteration of the innermost loop          | LANGUAGE §10.3 |
| `try`      | error handling | guarded block                                 | LANGUAGE §11.3 |
| `catch`    | error handling | handler for a thrown `Error`                  | LANGUAGE §11.3 |
| `throw`    | error handling | raise an `Error`                              | LANGUAGE §11.2 |
| `nil`      | literal        | the absent value                              | LANGUAGE §6.8  |
| `true`     | literal        | boolean truth                                 | LANGUAGE §6.5  |
| `false`    | literal        | boolean falsehood                             | LANGUAGE §6.5  |

That is 22 keywords. There is no keyword for `self` (LANGUAGE §8.4), `main` (LANGUAGE §12.1) or
any built-in type name: those are ordinary identifiers resolved in a prelude scope.

## 2. Reserved words

These are not usable in 0.1. The lexer emits a `ReservedWord` token and reports `VSC1011`. They are
reserved now so that adding the feature later cannot silently change the meaning of an existing
program.

| Reserved    | Intended feature                                                |
| ----------- | --------------------------------------------------------------- |
| `match`     | pattern matching                                                |
| `defer`     | deferred cleanup                                                |
| `async`     | structured concurrency (LANGUAGE §15)                           |
| `await`     | structured concurrency                                          |
| `yield`     | generators                                                      |
| `spawn`     | task creation                                                   |
| `impl`      | trait implementations                                           |
| `trait`     | traits                                                          |
| `interface` | interfaces                                                      |
| `pub`       | alternative visibility spelling (not adopted: `export` is used) |
| `package`   | package-level visibility                                        |
| `type`      | type aliases                                                    |
| `unsafe`    | unsafe blocks for the native backend                            |
| `where`     | generic constraints                                             |
| `loop`      | unconditional loop                                              |
| `do`        | do-while                                                        |
| `until`     | until-loop                                                      |
| `from`      | selective imports                                               |
| `mut`       | alternative mutability spelling (not adopted: `var` is used)    |
| `static`    | static storage                                                  |

## 3. Soft names

These are ordinary identifiers, not keywords, but they have reserved meaning in specific
positions and MUST NOT be redefined where that meaning applies:

| Name                                                      | Role                                |
| --------------------------------------------------------- | ----------------------------------- |
| `self`                                                    | the receiver inside a struct method |
| `main`                                                    | the program entry point             |
| `Int` `Float` `Bool` `String` `Unit` `List` `Map` `Error` | prelude type names                  |

A program MAY shadow a prelude type name with its own declaration, but doing so makes the
built-in type unavailable by name in that scope. The compiler SHOULD warn (`VSC3101`).

## 4. Rationale for the keyword set

- `let` immutable / `var` mutable / `const` compile-time follows the direction of modern languages
  and makes mutability explicit at the declaration, which supports the "explicit over implicit"
  principle.
- Symbolic operators (`&&`, `||`, `!`) are used rather than `and`/`or`/`not` so that there is
  exactly one spelling for each operation and no keyword/identifier ambiguity.
- `and`, `or`, `not`, `is`, `as`, `new`, `class`, `object`, `with`, `switch`, `case`, `default`,
  `finally`, `throws`, `namespace`, `using`, `null`, `None`, `True`, `False` are deliberately
  **not** keywords and are valid identifiers, so that ported code fails at the type or name level
  with a clear message rather than at the lexer.
