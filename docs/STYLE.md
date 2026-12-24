# VScript Style Guide

The canonical style. The formatter (Milestone 10) implements this document; until then this is a
convention enforced in review, not a tool.

## 1. Files

- Extension `.vs`, UTF-8, LF line endings, one trailing newline.
- One module per file. The file name matches the module specifier: `geometry.vs` for
  `import "geometry"`.

## 2. Naming

| Kind                | Case                                    | Example             |
| ------------------- | --------------------------------------- | ------------------- |
| variable, parameter | `camelCase`                             | `totalCount`        |
| function, method    | `camelCase`, verb phrase                | `parseHeader`       |
| struct, enum        | `PascalCase`                            | `HttpRequest`       |
| enum tag            | `PascalCase`                            | `Direction.North`   |
| constant            | `UPPER_SNAKE_CASE`                      | `MAX_RETRIES`       |
| module alias        | `snake_case` or a short lower-case word | `std_math`, `math`  |
| unused parameter    | `_`                                     | `fn ignore(_: Int)` |

Boolean names read as assertions: `isReady`, `hasCapacity`, `canRetry`.

## 3. Layout

- 2 spaces per indent level, never tabs.
- One statement per line.
- Braces on the same line as the construct, closing brace on its own line.
- No space inside `()` or `[]`; one space after `,` and `:`; spaces around binary operators and
  `->`.
- A blank line between top-level declarations, and between logical groups inside a long function.
- Maximum line length 100 columns.

```vs
struct Inventory {
  items: List<String>
  capacity: Int

  fn isFull() -> Bool {
    return self.items.length() >= self.capacity
  }
}
```

## 4. Declarations

- Prefer `let`; use `var` only when the binding is reassigned.
- Declare a binding as late as possible and in the narrowest scope that works.
- Annotate a type when the initializer does not make it obvious, and always on public functions.
- Keep functions under about 40 lines; extract a named helper rather than nesting.

## 5. Expressions and control flow

- Prefer early `return` to deep nesting.
- Never rely on operator precedence for mixed `&&`/`||`: parenthesise.
- Continued lines break **after** an operator, and the continuation is indented one level:

```vs
let total = subtotal +
  shipping +
  tax
```

- `else if` chains over nested `else { if }`.

## 6. Errors

- `throw` at the point where the problem is detected, with a message that names the value and the
  expectation: `Error { message: "port must be 1..65535, got " + String(port), code: 2 }`.
- Catch at the boundary that can act on the failure, not at every call.
- Never catch and ignore: an empty `catch` block is a review failure.

## 7. Comments

- `///` documents a declaration's contract: what it does, its parameters, what it throws.
- `//` explains why, never what. Delete a comment that repeats the code.
- No commented-out code in a commit.

## 8. Imports

- All `import` declarations first, sorted by specifier.
- Always use the alias explicitly; never rely on a short alias that shadows a local name.
