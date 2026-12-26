# VScript formatting

**Normative for `vsc fmt` and `@vscript/formatter`.** Design rationale: ADR 0019.

The formatter parses source with the compiler's parser and prints the tree back. It never rewrites
text it did not parse, so a program it accepts still compiles, and a program it rejects is left
exactly as it was.

## 1. Guarantees

1. **Semantics are unchanged.** The formatted text parses to the same tree, with one exception that
   cannot occur in valid source: parentheses the parser does not keep are reconstructed from
   precedence (§4).
2. **Idempotent.** Formatting formatted output changes nothing. A test asserts this over every
   example, valid conformance program and standard-library module.
3. **Comments survive.** Every comment in the source appears in the output, in the same order.
4. **Literals are copied verbatim.** A string, integer or float literal is printed as it was
   written, so escapes, digit separators and trailing zeros cannot drift.
5. **Deterministic.** The same input always gives the same output; there is no randomness, no clock
   and no environment dependence.

## 2. Indentation, width and blank lines

| Rule                                         | Value                                           |
| -------------------------------------------- | ----------------------------------------------- |
| Indent unit                                  | two spaces, no tabs                             |
| Line width                                   | 100 columns (`--line-width` in the API)         |
| Line endings                                 | `\n`                                            |
| Final newline                                | exactly one, and none in an empty file          |
| Blank lines between top-level declarations   | one                                             |
| Blank lines between imports                  | none; imports form one block                    |
| Blank line after the import block            | one                                             |
| Blank lines inside a block                   | at most one, kept only where the source had one |
| Blank line between struct fields and methods | one                                             |
| Empty block                                  | `{}` on one line                                |

## 3. Where a line may break

`LANGUAGE.md` §3.7 ends a statement at a line break outside brackets, so a formatter that wraps
freely would produce code that does not compile. A break is therefore only produced inside:

- a parameter list `( … )`,
- an argument list `( … )`,
- an index `[ … ]`,
- a list literal `[ … ]`,
- a map or struct literal `{ … }`.

Everything else stays on one line even when it exceeds the width. That includes binary expressions,
assignments, conditions and `return` values. Exceeding 100 columns is preferable to emitting source
that no longer parses, and the rule is why a long arithmetic expression is never split.

## 4. Parentheses

The parser does not keep a node for parentheses, so the printer reconstructs them:

- a child whose precedence is lower than its position allows is parenthesized, which preserves
  `(a + b) * c`;
- the right operand of a left-associative operator needs one level more, which preserves `a - (b - c)`;
- redundant parentheses disappear, because the tree never had them: `((a))` prints as `a`;
- a struct or map literal that would begin an expression is parenthesized, because `{` there would
  open a block instead (`SYNTAX.md` §2.6). This covers a condition, a left operand, an assignment
  target and the receiver of a member access, index or call.

## 5. Tokens and spacing

| Construct                         | Form                                                           |
| --------------------------------- | -------------------------------------------------------------- |
| Binary operators                  | one space each side: `a + b`, `x == y`, `a && b`               |
| Range operators                   | no spaces: `1..=10`                                            |
| Unary operators                   | no space: `-x`, `!flag`                                        |
| Assignment                        | one space each side: `x = 1`, `total += 2`                     |
| Member access, index, call        | tight: `a.b.c(1, 2)[0]`                                        |
| Argument and parameter separators | `,` then a space                                               |
| Named arguments                   | `label: value`                                                 |
| Type annotations                  | `name: Type`, `-> Type`                                        |
| Statement terminator              | a line break; `;` is never printed                             |
| Trailing commas                   | never printed (the grammar permits them, so they are accepted) |
| Enum members                      | separated by commas, one per line                              |

## 6. Layout of declarations

```vs
import "std/math" as math

export const LIMIT: Int = 10

export struct Point {
  x: Int
  y: Int

  fn length() -> Int {
    return self.x + self.y
  }
}

enum Direction {
  North,
  South
}

export fn main() {
  let start: Int = 1
  var total = 0
  for step in start..=LIMIT {
    total += step
  }
  if total > 5 {
    println("large")
  } else {
    println("small")
  }
}
```

- `if`, `while` and `for` put `{` on the same line as the condition.
- `else` and `catch` stay on the closing brace's line: `} else {`, `} catch (e: Error) {`.
- `catch` always prints parentheses, because the grammar requires them: `catch ()` when there is no
  binding.
- A function body, struct body and enum body indent one level; the closing brace returns to the
  opening line's indentation.

## 7. Comments

- A comment that stood on its own line stays on its own line, before the same construct.
- A comment at the end of a line stays at the end of that line.
- Blank lines around a comment are preserved, at most one.
- A block comment keeps its interior text; continuation lines lose the indentation they shared and
  are re-indented to the comment's column, so relative alignment survives and a second pass changes
  nothing.
- A comment before a closing brace or at the end of a file is kept where it was.

## 8. Before and after

```vs
// before
import   "std/math" as math
fn  area( r:Float )->Float{
        return math.PI*r*r   // π r²
}
struct  Circle{radius:Float
fn twice()->Float{return self.radius*2}}
```

```vs
// after
import "std/math" as math

fn area(r: Float) -> Float {
  return math.PI * r * r // π r²
}

struct Circle {
  radius: Float

  fn twice() -> Float {
    return self.radius * 2
  }
}
```

## 9. What the formatter refuses

Invalid source is returned unchanged with the diagnostics the lexer and parser produced, so the
command can report a real error instead of damaging a file. Formatting is not a syntax fixer.
