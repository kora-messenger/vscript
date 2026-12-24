# The VScript Language Specification

**Version:** 0.1 (normative)
**Status:** Frozen for implementation of Milestone 1 (lexer) and Milestone 2 (parser)
**Editors:** Veltravia Technologies
**Source extension:** `.vs`

This document is normative. Where it conflicts with any other document in this repository, this
document wins. Where this document is silent, the feature does not exist in VScript 0.1 and a
conforming compiler must reject it.

The key words MUST, MUST NOT, SHOULD, SHOULD NOT and MAY are used as described in RFC 2119.

---

## 0. Conformance

A **conforming implementation** of VScript 0.1:

1. MUST accept every program in `conformance/valid/` without error.
2. MUST reject every program in `conformance/invalid/` with a diagnostic whose code matches the
   code declared in that file's `EXPECT-ERROR` comment.
3. MUST report at least one diagnostic, and MUST NOT execute the program, if any stage of
   compilation fails.
4. MUST NOT accept a program it cannot execute correctly. Rejecting a valid program is a bug;
   silently accepting an invalid program is a more serious bug.

A **conforming program** is one that a conforming implementation accepts.

---

## 1. Design principles

1. **Explicit over implicit.** No truthiness, no implicit numeric conversion, no implicit
   nullability, no implicit string conversion.
2. **Readable by default.** The canonical formatting in `docs/STYLE.md` is the formatting most
   programs should use, and the formatter enforces it.
3. **Static by default.** Types are checked before execution. Type inference removes ceremony, not
   safety.
4. **No hidden runtime.** A VScript program requires the VScript runtime and nothing else. It MUST
   NOT require Python, JavaScript, TypeScript, or any interpreter of another language.
5. **Defined or absent.** Every construct in this specification has defined semantics. Constructs
   without defined semantics are absent, and are listed in §17 as future work.
6. **Fail loudly.** Undefined behaviour is not permitted in the language design. Conditions that
   cannot be given a defined result (integer overflow, division by zero, out-of-range indexing)
   are runtime errors, not undefined behaviour.

---

## 2. Source text

### 2.1 Encoding

Source files are UTF-8. A leading byte order mark (U+FEFF) MUST be accepted and ignored.

### 2.2 Line endings

`\n` (LF), `\r\n` (CRLF) and a lone `\r` (CR) are each a single line terminator. Line and column
positions reported in diagnostics MUST be computed against these rules: a CRLF pair advances the
line once.

### 2.3 Characters

The source alphabet is Unicode. Identifiers and keywords are restricted to ASCII in 0.1 (§4).
Characters outside strings and comments that are not part of any token are lexical errors
(`VSC1009`).

### 2.4 Files

A program is one or more `.vs` files. The file that declares `main` is the **entry module**
(§12). Files are read as UTF-8; a file that is not valid UTF-8 is rejected with `VSC1001`.

---

## 3. Lexical structure

### 3.1 Whitespace

Space (U+0020), tab (U+0009), form feed (U+000C), vertical tab (U+000B) and the line terminators of
§2.2 are whitespace. Whitespace separates tokens and is otherwise insignificant. Indentation is
**not** significant: VScript uses braces, not layout.

Tabs advance the reported column by one. Diagnostics are not required to align tab stops.

### 3.2 Comments

```
// line comment, to the end of the line
/* block comment, may span lines */
/// documentation comment
```

- A line comment ends at the next line terminator or at end of file.
- A block comment ends at the first `*/`. **Block comments do not nest.** A `/*` inside a block
  comment is ordinary text. An unterminated block comment is a lexical error (`VSC1005`).
- A documentation comment `///` is a line comment that a tool MAY attach to the following
  declaration. It has no effect on program semantics in 0.1.
- Comments are not tokens in the grammar except that a newline inside a block comment counts as a
  line terminator for §3.7 purposes only if it separates two statements; the lexer therefore
  tracks line breaks inside block comments for position reporting but does not emit statement
  terminators for them.

### 3.3 Tokens

The token classes are: **keyword**, **identifier**, **integer literal**, **float literal**,
**string literal**, **operator**, **punctuation**, **statement terminator**, and **end of file**.

A token carries: its kind, its exact source lexeme, its literal value where applicable, and its
source span (start and end offset, line, column).

### 3.4 Identifiers

```
identifier := ( 'A'..'Z' | 'a'..'z' | '_' ) ( 'A'..'Z' | 'a'..'z' | '0'..'9' | '_' )*
```

ASCII only in 0.1. An identifier MUST NOT be a keyword or a reserved word (§4). A non-ASCII
letter, or any character in the Unicode letter category, appearing in identifier position is a
lexical error (`VSC1007`), not an identifier. `_` alone is a valid identifier but a compiler MUST
report `VSC3001` if it is bound by a declaration, because it can never be referenced meaningfully;
`_` in a parameter position is a valid "unused" marker and MUST be accepted there.

Identifiers are case sensitive.

### 3.5 Integer literals

```
decimal     := '0' | ( '1'..'9' ) ( digit | '_' )*
hexadecimal := '0' ( 'x' | 'X' ) hexdigit ( hexdigit | '_' )*
binary      := '0' ( 'b' | 'B' ) ( '0' | '1' ) ( '0' | '1' | '_' )*
octal       := '0' ( 'o' | 'O' ) ( '0'..'7' ) ( '0'..'7' | '_' )*
```

- A single `_` MUST separate two digits; leading, trailing and doubled underscores are lexical
  errors (`VSC1003`).
- `0` alone is decimal zero. `00` is a lexical error (`VSC1003`): VScript does not accept legacy
  C-style octal.
- A base prefix with no digits after it is a lexical error (`VSC1002`).
- An integer literal that does not fit in a signed 64-bit integer is a lexical error (`VSC1004`).
- Integers denote values of type `Int` (§6.2).

### 3.6 Float literals

```
float := digits '.' digits exponent?
       | digits exponent
exponent := ( 'e' | 'E' ) ( '+' | '-' )? digits
```

- A float literal MUST contain a digit before and after the decimal point. `.5` and `5.` are not
  float literals; `.5` is a lexical error (`VSC1006`) and `5.` is the integer `5` followed by the
  member-access operator, which the parser rejects in that position.
- Underscore rules of §3.5 apply to each digit run.
- Floats denote values of type `Float` (§6.3), IEEE 754 binary64. A literal that overflows to
  infinity is a lexical error (`VSC1004`).

### 3.7 Statement terminators and line breaks

VScript statements are terminated by a line break, and `;` is accepted as an explicit terminator
with identical meaning.

The lexer MUST emit a single **statement terminator** token for a run of one or more terminators
and MUST NOT emit one at the start of a file or immediately after another terminator. A `;`
followed by a line break produces exactly one terminator token.

A line break does **not** terminate a statement, and no terminator token is emitted, when either:

1. **Bracket continuation.** The break occurs while the lexer is inside an unclosed `(` or `[`.
   Braces do not suppress terminators: `{` and `}` delimit blocks, and statements inside a block
   are still newline-terminated.
2. **Trailing operator continuation.** The last significant token before the break is an operator
   (any token of §3.9), `,`, `:`, or the keyword `else`.

Both rules are decided by the lexer from tokens already seen; no lookahead beyond the break is
required. Consequently a statement may not be continued on the next line by starting that line
with an operator, and `docs/STYLE.md` requires the operator to be placed at the end of the
continued line. This rule is normative and MUST be tested (`conformance/valid/newlines_*.vs`).

### 3.8 String literals

```
string  := '"' ( char | escape )* '"'
char    := any character except '"' , '\' , and line terminators
escape  := '\' ( 'n' | 't' | 'r' | '0' | '\\' | '"' | 'u' '{' hexdigit{1,6} '}' )
```

- `\n` U+000A, `\t` U+0009, `\r` U+000D, `\0` U+0000, `\\` U+005C, `\"` U+0022.
- `\u{...}` denotes a Unicode scalar value. A value above U+10FFFF or in the surrogate range
  U+D800..U+DFFF is a lexical error (`VSC1008`).
- Any other escape sequence is a lexical error (`VSC1008`).
- A raw line terminator inside a string is a lexical error (`VSC1005`): strings are single-line,
  and a newline in a string is reported as an unterminated string literal.
- Single-quoted text is not a string literal. `'` in source is a lexical error (`VSC1010`) whose
  message MUST suggest double quotes. VScript 0.1 has no character type.
- String literals denote values of type `String` (§6.4). Their value is the sequence of Unicode
  scalar values after escape processing.
- String literals are not interpolated in 0.1. `$` has no special meaning inside a string.

### 3.9 Operators and punctuation

Longest match wins. The operator set is fixed:

| Category    | Tokens                                       |
| ----------- | -------------------------------------------- |
| Arithmetic  | `+` `-` `*` `/` `%`                          |
| Comparison  | `==` `!=` `<` `<=` `>` `>=`                  |
| Logical     | `&&` `\|\|` `!`                              |
| Assignment  | `=` `+=` `-=` `*=` `/=` `%=`                 |
| Range       | `..` `..=`                                   |
| Member      | `.`                                          |
| Arrow       | `->`                                         |
| Nullable    | `?` (type position only, `LANGUAGE.md` §6.8) |
| Punctuation | `(` `)` `{` `}` `[` `]` `,` `:` `;`          |

A character that could begin an operator but does not form one of the above is a lexical error
(`VSC1009`). In particular `&`, `|`, `^`, `~`, `@`, `#`, `$`, `\`, `` ` `` are not operators in 0.1. `?` is
a token but is meaningful only as the nullable type suffix; the parser rejects it in every other
position (`VSC2008`).

### 3.10 Lexical errors

A lexer MUST report the errors of §3 in the code range `VSC1xxx` (see `specification/ERRORS.md`).
After a lexical error the lexer MUST NOT silently discard the offending text and continue as if
nothing happened: it records a diagnostic, emits an error token, and resumes at a point from which
it can make progress. Lexing MUST terminate on every input, including truncated and malformed
input, and MUST NOT loop forever on a character it cannot consume.

---

## 4. Keywords and reserved words

`specification/KEYWORDS.md` is normative and lists every keyword. The 0.1 keywords are:

`let` `var` `const` `fn` `return` `if` `else` `while` `for` `in` `break` `continue`
`struct` `enum` `module` `import` `export` `try` `catch` `throw` `nil` `true` `false`

Additionally a set of **reserved words** is defined for future use and MUST be rejected with
`VSC1011` if used as an identifier or a declaration name: `match` `defer` `async` `await` `yield`
`spawn` `impl` `trait` `interface` `pub` `package` `type` `unsafe` `where` `loop` `do` `until`
`from` `mut` `static`.

Reserving them now is deliberate: adding a keyword later would break existing programs.

---

## 5. Variables and constants

### 5.1 Declarations

```
let name: Type = expression      // immutable binding
var name: Type = expression      // mutable binding
const NAME: Type = expression    // compile-time constant
```

- The type annotation is optional for `let` and `var` when an initializer is present, in which
  case the binding's type is inferred (§7.3). A declaration without an initializer MUST have an
  annotation and MUST be `var`.
- The initializer is evaluated once, at the point of declaration.
- A binding is visible from the end of its declaring statement to the end of the enclosing block.
  It MUST NOT be referenced before its declaration completes (`VSC3006`).
- Redeclaring a name in the same block is an error (`VSC3005`). Shadowing a binding from an
  enclosing block is permitted and is a distinct binding.

### 5.2 Immutability

- `let` and `const` bindings MUST NOT be assigned after declaration (`VSC3004`). This applies to
  the binding, not to the value: a `let` list may still be mutated through its methods, because
  mutating a value is not assigning a binding.
- `var` bindings may be assigned any value of the binding's declared type, and MUST NOT be
  assigned a value of another type (`VSC3002`).

### 5.3 Constants

A `const` initializer MUST be a compile-time constant expression: a literal, another `const`, a
unary or binary operation on compile-time constants, a list or map literal of compile-time
constants, or a struct literal whose fields are compile-time constants. `const` declarations are
evaluated during compilation and their values are embedded in the bytecode. A `const` that is not
a compile-time constant is an error (`VSC3007`).

`const` names SHOULD be `UPPER_SNAKE_CASE` (`docs/STYLE.md`).

---

## 6. Types

VScript 0.1 has the following types. `specification/TYPES.md` defines the typing rules.

### 6.1 Type syntax

```
type    := name typeArgs? '?'?
name    := 'Int' | 'Float' | 'Bool' | 'String' | 'Unit' | 'List' | 'Map' | identifier
typeArgs:= '<' type (',' type)* '>'
```

A trailing `?` makes a type **nullable** (§6.8).

### 6.2 `Int`

Signed 64-bit two's complement integer. Arithmetic is defined modulo 2^64 with the result
interpreted as signed; a result outside the range −2^63..2^63−1 is a runtime error (`VSC5001`),
not undefined behaviour and not silent wrapping. Wrapping operations are future work (§17).

### 6.3 `Float`

IEEE 754 binary64. Division by zero produces infinity or NaN as IEEE 754 defines, except that
`Float`/`Int` division by integer zero is a runtime error (`VSC5002`). NaN is not equal to itself
(`VSC5004` documents the comparison semantics).

### 6.4 `String`

An immutable sequence of Unicode scalar values. Strings are UTF-8 encoded in memory. Equality is
by value. `String` has no index operator in 0.1; character access is provided by the standard
library (§17). String length is measured in Unicode scalar values, not bytes.

### 6.5 `Bool`

`true` and `false`. No other value converts to `Bool`, and `Bool` converts to nothing implicitly.

### 6.6 `Unit`

The type of an expression with no useful value: the result of a function declared without a return
type, of an assignment, and of a block that ends in a statement. `Unit` has exactly one value,
written `unit` in this specification; it cannot be named in source and no literal produces it.

### 6.7 Composite types

- `List<T>`: ordered, growable, mutable sequence. `List<T>` is invariant in `T`.
- `Map<K, V>`: unordered associative container. `K` MUST be `Int`, `Float`, `Bool`, or `String`
  (`VSC3008`); `V` is unrestricted.
- **Struct**: a named product type with named, typed fields (§9).
- **Enum**: a named type with a fixed set of tags and no payloads in 0.1 (§9.3).
- **Function type**: `fn(T1, T2) -> R` denotes a function value (§8.5).

### 6.8 Nullable types

`T?` is the type whose values are `nil` or a value of `T`. `nil` has type `T?` for any `T`, and
`T` is assignable to `T?` but not the reverse. Using a `T?` where `T` is required is an error
(`VSC3003`). A `T?` may be used as `T` only after the type checker can prove it is not `nil`, by
narrowing (§10.4). `T??` is an error (`VSC3009`).

---

## 7. Expressions

### 7.1 Literals

`Int`, `Float`, `String`, `Bool` literals, `nil`, list literals `[e1, e2]`, map literals
`Map { "k": v }`, and struct literals `Point { x: 1, y: 2 }`.

An empty list literal needs a type from context: `let xs: List<Int> = []`. A list literal whose
element type cannot be inferred from context or from a non-empty element list is an error
(`VSC3010`).

Map literals use the built-in type name `Map` explicitly so that `{` at the start of a statement is
unambiguously a block. `Map {}` is the empty map.

### 7.2 Operators and precedence

From highest to lowest:

| Level | Operators                           | Associativity               |
| ----- | ----------------------------------- | --------------------------- |
| 1     | `()` `[]` `.` (call, index, member) | left                        |
| 2     | unary `-` `!`                       | right                       |
| 3     | `*` `/` `%`                         | left                        |
| 4     | `+` `-`                             | left                        |
| 5     | `..` `..=`                          | non-associative             |
| 6     | `<` `<=` `>` `>=`                   | non-associative             |
| 7     | `==` `!=`                           | non-associative             |
| 8     | `&&`                                | left                        |
| 9     | `\|\|`                              | left                        |
| 10    | `=` `+=` `-=` `*=` `/=` `%=`        | right, statement-level only |

- `&&` and `||` short-circuit: the right operand is not evaluated when the result is determined by
  the left. They require `Bool` operands and produce `Bool`.
- `!` requires `Bool`. `-` requires `Int` or `Float`; `+` as a unary operator does not exist
  (`VSC3011`).
- Arithmetic and comparison operators require both operands to have the same numeric type. There
  is no implicit `Int`↔`Float` conversion (`VSC3012`); use `Float(x)` or `Int(x)`, which are
  conversions defined in `TYPES.md` §5.
- `%` is defined for `Int` only in 0.1. The sign of the result follows the dividend. `Int` `%` by
  zero is a runtime error (`VSC5002`).
- `==` and `!=` compare by value for all types. Comparing values of different types is an error
  (`VSC3013`), except against `nil`.
- `<` `<=` `>` `>=` are defined for `Int`, `Float`, and `String` (lexicographic by scalar value)
  only.
- Assignment is an expression of type `Unit` and MUST NOT be used where a value is required. It
  appears only as a statement or as the initializer of a `for` clause (which 0.1 does not have).
- Chained comparison `a < b < c` is a syntax error, because level 6 is non-associative.

### 7.3 Type inference

- A `let`/`var` without an annotation takes the type of its initializer exactly. Inference does
  not widen: `let x = 1` is `Int`, `let x = 1.0` is `Float`.
- An empty list literal or empty map literal takes its type from the annotation or from the
  context in which it is used.
- Function return types are never inferred in 0.1. Every `fn` that returns a value MUST declare
  `-> Type`.
- Inference is local. A compiler MUST NOT infer a type from a use that appears later in the
  program (`VSC3014`).

### 7.4 Calls and member access

- `f(a, b)` calls a function value. Argument count and types MUST match exactly; there are no
  default arguments and no variadic calls in 0.1 (`VSC3015`).
- `x.field` reads a struct field; `x.method(args)` calls a method. Methods exist only on built-in
  types and structs that declare them in 0.1 (§8.6).
- `x[i]` indexes a `List<T>` or reads a `Map<K,V>` value. Indexing a list with an out-of-range
  index is a runtime error (`VSC5003`). Indexing a map with an absent key is a runtime error
  (`VSC5003`) unless the `get` method is used, which returns `V?`.
- Assigning through `x[i] = v` and `x.field = v` is allowed when the container or struct is
  reachable through a `var` binding, a parameter, or another mutable path.

---

## 8. Functions

### 8.1 Declaration

```
fn name(a: Int, b: String) -> Bool { ... }
fn sideEffect(x: Int) { ... }          // returns Unit
```

- Parameters are always typed; there is no parameter inference and no default value.
- A parameter is a `let` binding: it MUST NOT be assigned (`VSC3004`).
- A function with a `-> T` clause MUST return a value of type `T` on every reachable path
  (`VSC3016`). A function without a `->` clause returns `Unit` and MUST NOT return a value
  (`VSC3017`).
- `return expression` exits the enclosing function. `return` without an expression is allowed only
  in a `Unit` function.
- Functions are declared, not hoisted: a function MUST be declared before it is referenced
  (`VSC3006`). Mutual recursion inside one module is permitted only through a forward
  declaration, which 0.1 does not have; therefore direct recursion is supported and mutual
  recursion is not (§17).
- A function name MUST NOT collide with another declaration in the same scope (`VSC3005`).

### 8.2 Recursion

Direct recursion is supported. Recursion depth is bounded by the implementation; exceeding the
bound is a runtime error (`VSC5006`), never a crash.

### 8.3 Closures

Functions capture nothing implicitly in 0.1: a nested function may not reference a binding from an
enclosing function (`VSC3018`). Closures are future work (§17). This restriction is explicit so
that no program depends on capture semantics that are not yet defined.

### 8.4 Methods

A struct may declare methods inside its body:

```
struct Counter {
  value: Int
  fn increment(by: Int) { self.value += by }
}
```

`self` is an implicit `let` binding of the struct type and is available in every method body. It is
not a keyword and is not available outside a method.

### 8.5 Function values

A function name used without a call is a value of type `fn(P...) -> R`. Function values may be
passed, stored in a `let`, and called.

---

## 9. Structs and enums

### 9.1 Struct declaration

```
struct Point {
  x: Int
  y: Int
  fn lengthSquared() -> Int { return self.x * self.x + self.y * self.y }
}
```

- Fields are declared one per line, `name: Type`, separated by terminators. The field order
  declared is the construction order.
- Every field MUST be initialized when a struct value is created. A struct literal that omits a
  field, or names an unknown field, or names a field twice, is an error (`VSC3019`).
- Structs are reference types: assignment copies the reference, and two bindings may observe the
  same struct value through a `var` path.
- A struct MUST NOT contain a field of its own type except through `T?` (`VSC3020`), which keeps
  value construction finite.

### 9.2 Struct methods

Methods are declared with `fn` inside the struct body, take `self` implicitly, and MUST NOT be
declared twice with the same name and parameter types (`VSC3005`). Method names and field names
share one namespace: a method and a field MUST NOT share a name (`VSC3005`).

### 9.3 Enums

```
enum Direction { North, South, East, West }
```

An enum value is written `Direction.North`. Enums are tags only: no payloads, no associated
values, and no pattern matching in 0.1 (`match` is reserved). An enum type is comparable with `==`
and `!=` only.

---

## 10. Statements and control flow

### 10.1 Blocks and scope

A block is `{ statement* }`. It introduces a scope. Bindings declared in a block are not visible
after it. A block used as an expression has the type `Unit`.

### 10.2 `if`

```
if condition { ... } else if condition { ... } else { ... }
```

The condition MUST have type `Bool` (`VSC3021`). There is no truthiness: `if 1 { }` is an error.
`else if` is `else` followed by an `if` statement. An `if` is a statement, not an expression; it
has no value.

### 10.3 `while`

```
while condition { ... }
```

The condition MUST have type `Bool` and is re-evaluated before each iteration. `break` exits the
innermost enclosing loop; `continue` starts its next iteration. `break` and `continue` outside a
loop are errors (`VSC3022`).

### 10.4 Narrowing

Inside `if x != nil { ... }`, `x` has type `T` in the then-branch, where `x: T?`. Inside
`if x == nil { ... } else { ... }`, `x` has type `T` in the else-branch. Narrowing applies to a
binding or field expression, to the branches of the `if` only, and MUST NOT survive assignment to
`x` or to any part of the narrowed expression. Narrowing does not apply through `&&` or `||` in
0.1.

### 10.5 `for`

```
for item in iterable { ... }
for i in 0..n { ... }
for i in 0..=n { ... }
for entry in map.entries() { ... }
```

- `item` is a `let` binding scoped to the loop body, retyped on each iteration.
- The iterable MUST be a `List<T>` (yielding `T`), a range (yielding `Int`), or the result of
  `Map.entries()` (yielding a struct with `key` and `value` fields).
- `a..b` yields `a, a+1, ..., b-1`. `a..=b` yields `a, ..., b`. If the end is not greater than the
  start, the loop body does not execute. A range step is always 1 in 0.1.
- The bounds are evaluated once, before the first iteration.
- Mutating the list being iterated is a runtime error (`VSC5005`) rather than a defined
  behaviour.

---

## 11. Error handling

### 11.1 The `Error` type

`Error` is a built-in struct declared as if by:

```
export struct Error { message: String, code: Int }
```

`Error` values are constructed with a struct literal: `Error { message: "bad input", code: 2 }`.

### 11.2 `throw`

`throw expression` requires an `Error` (`VSC3023`) and aborts the current operation, unwinding to
the nearest enclosing `try` in the same call or in a caller.

### 11.3 `try` / `catch`

```
try {
  ...
} catch (e: Error) {
  ...
}
```

- `catch` requires exactly one binding of type `Error`; the annotation may be omitted and the type
  is then `Error`.
- There is no `finally` in 0.1.
- An error that no `try` catches terminates the program with a non-zero exit status and a message
  on standard error (§12.4). It is never silently ignored.
- `catch` catches `throw`n errors only. It does not catch runtime errors (`VSC5xxx`) such as
  integer overflow or out-of-range indexing; those terminate the program. This is deliberate:
  programming errors are not recoverable conditions, and 0.1 has no way to distinguish them from
  data errors.

---

## 12. Programs, entry point and execution

### 12.1 Entry point

An executable program MUST declare exactly one `fn main` in its entry module, with either
signature:

```
fn main() { ... }            // exit status 0 on normal completion
fn main() -> Int { ... }     // exit status is the returned value, modulo 256
```

Any other `main` signature is an error (`VSC3024`). `main` MUST NOT take parameters in 0.1.

### 12.2 Top-level statements

A module contains declarations only: `import`, `export`-prefixed declarations, `fn`, `struct`,
`enum`, `const`. Top-level executable statements are a syntax error (`VSC2001`). Code that should
run at startup belongs in `main`.

### 12.3 Compilation and execution

`vsc run file.vs` compiles the entry module and everything it imports, then executes the resulting
bytecode on the VScript virtual machine. `vsc build` writes a bytecode module that `vsc` can run
without the compiler. `specification/EXECUTION.md` defines the pipeline, the bytecode format
requirements, and the VM's obligations.

Compilation MUST complete all lexical, syntactic, module-resolution and type checks before any
part of the program executes. A program with a type error MUST NOT run.

### 12.4 Exit status and streams

- Exit status 0 means the program completed without an uncaught error.
- A non-zero status means `main` returned that value (modulo 256), or an uncaught error or runtime
  error terminated the program (status 1, with a diagnostic on standard error).
- A compilation failure exits with status 2 and writes diagnostics to standard error.
- `print` and `println` write to standard output; `eprintln` writes to standard error.

---

## 13. Modules and visibility

`specification/MODULES.md` is normative. Summary:

- A file is a module. `module` declarations are not required and not permitted in 0.1.
- `import "path" as name` binds the imported module to `name`. The path is a module specifier
  (§MODULES 2), not a filesystem path in the language.
- Only `export`ed declarations are visible to importers (`VSC4001`).
- A module's declarations are private by default.
- Import cycles are an error (`VSC4002`).

---

## 14. Memory management

VScript manages memory automatically with **reference counting and deterministic destruction**:
a value is destroyed when its last reference is released, so a struct's resources are freed at a
defined point rather than at a garbage-collection pause.

- Programs cannot free memory manually and cannot obtain a raw pointer.
- Reference cycles between structs are not collected in 0.1. They leak. This is a known,
  documented limitation, not undefined behaviour: the program remains correct, and the memory is
  reclaimed at process exit. A cycle collector is future work (§17).
- Values of built-in types (`Int`, `Float`, `Bool`) are stored inline and never reference counted.
- The runtime MUST report a clear runtime error rather than corrupting memory if an internal
  invariant fails.

Direction beyond 0.1: a tracing collector for cycles, then an ownership analysis for the native
backend, without changing source-level semantics.

---

## 15. Concurrency

VScript 0.1 is single-threaded. It has no threads, tasks, channels, locks or `async`. A program
MUST NOT be able to observe concurrency, because none exists.

The designed direction, which 0.1 programs must not depend on:

1. **Structured concurrency.** Concurrent work is scoped: a scope does not exit until its tasks
   finish or are cancelled, and cancellation propagates outward.
2. **Message passing first.** Communication between tasks is by channels carrying owned values.
   Shared mutable state is not the default model.
3. **No data races by construction.** Values sent between tasks are moved or immutable, so a data
   race cannot be expressed.
4. **`async`/`await` and `spawn` are reserved** (§4) so that programs written today will not
   silently change meaning when they are introduced.

---

## 16. Comments and formatting

- Comments: §3.2.
- The canonical style is `docs/STYLE.md`: 2-space indentation, one statement per line, braces on
  the same line as the construct that opens them, a space after `,` and around binary operators,
  `UPPER_SNAKE_CASE` constants, `PascalCase` types, `camelCase` functions and variables.
- Formatting is not semantic. The formatter is a separate tool (Milestone 8) and MUST be
  idempotent: formatting formatted code changes nothing.

---

## 17. Not in VScript 0.1

The following are explicitly absent. A conforming 0.1 implementation MUST reject them, and
documentation MUST NOT describe them as available: generics declared by users, traits or
interfaces, pattern matching, closures, default and named arguments, operator overloading,
exceptions with typed hierarchies, `finally`, string interpolation, character literals, byte
arrays, sets, tuples, unions, `Any`/dynamic typing, reflection, macros, modules with `module`
headers, package-level visibility, async/concurrency, FFI, inline assembly, native compilation,
and garbage collection of cycles.

The standard library, package manager, registry, formatter, debugger and language server are
separate milestones with their own acceptance criteria (`phase-1/IMPLEMENTATION_PLAN.md`). Their
existence is planned, not claimed.

---

## 18. Versioning

The language version is `0.1`. A change to this document that alters the meaning of an accepted
program requires a version bump and an entry in `design/decisions/`. Editorial changes do not.
