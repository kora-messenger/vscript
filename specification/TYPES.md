# VScript 0.1 Type System

**Normative.** Defines types, assignability, inference and the checks a compiler must perform.
`LANGUAGE.md` §6 introduces the types; this document states the rules precisely.

## 1. The type universe

| Type         | Kind                    | Values                           | Mutability       |
| ------------ | ----------------------- | -------------------------------- | ---------------- |
| `Int`        | primitive               | −2^63 … 2^63−1                   | value            |
| `Float`      | primitive               | IEEE 754 binary64                | value            |
| `Bool`       | primitive               | `true`, `false`                  | value            |
| `String`     | built-in                | Unicode scalar sequences         | immutable        |
| `Unit`       | built-in                | the single unit value            | value            |
| `List<T>`    | built-in, parameterised | sequences of `T`                 | mutable contents |
| `Map<K,V>`   | built-in, parameterised | finite maps `K → V`              | mutable contents |
| `Error`      | built-in struct         | `{ message: String, code: Int }` | reference        |
| `struct S`   | nominal                 | instances of `S`                 | reference        |
| `enum E`     | nominal                 | the tags of `E`                  | value            |
| `fn(A) -> R` | function                | functions with that signature    | value            |
| `T?`         | nullable                | `nil` or a `T`                   | as `T`           |

There is no top type, no bottom type, no union, no intersection, no `Any`, and no implicit
interface. Nominal types are distinct even when structurally identical.

## 2. Assignability

`A` is assignable to `B` (`A <: B`) exactly when one of the following holds:

1. `A` and `B` are the same type.
2. `B` is `T?` and `A <: T`.
3. `A` and `B` are the same parameterised type with identical arguments (`List<Int>` to
   `List<Int>`). There is no covariance or contravariance: `List<Int>` is not assignable to
   `List<Int?>`.
4. `A` is `nil` and `B` is nullable.

Nothing else is assignable. In particular:

- `Int` is not assignable to `Float`, and `Float` is not assignable to `Int` (`VSC3012`).
- `T` is not assignable to `T?` where the target is later narrowed without a check.
- `Bool` is not assignable to `Int`.
- A function type is assignable to another function type only with identical parameter and return
  types. Function parameters are invariant in 0.1.

## 3. Inference

Inference runs only for:

1. `let`/`var` without an annotation: the binding's type is the type of the initializer,
   unchanged.
2. The element type of a non-empty list literal: the type of the first element, after which every
   other element must be assignable to it (`VSC3025`). An empty list literal takes its type from
   its context and is an error if the context does not supply one (`VSC3010`).
3. The key and value types of a non-empty map literal, by the same rule.
4. The loop variable of `for` (`LANGUAGE.md` §10.5).
5. The `catch` binding when its annotation is omitted: `Error`.

Nothing else is inferred. Return types, parameter types, field types, `const` types and generic
arguments in declarations are always written.

Inference is a single left-to-right pass over the initializer. There is no unification across
statements and no inference from later uses (`VSC3014`).

## 4. Numeric rules

- `+ - * / %` require both operands to be `Int` (result `Int`) or both `Float` (result `Float`).
  `%` is `Int`-only (`VSC3026`).
- Unary `-` applies to `Int` and `Float`. Unary `+` does not exist (`VSC3011`).
- Comparisons `< <= > >=` accept `Int` with `Int`, `Float` with `Float`, `String` with `String`
  (`VSC3027`).
- `==`/`!=` accept operands of the same type, or a nullable and `nil` (`VSC3013`).
- Integer division truncates toward zero. `7 / 2 == 3`, `-7 / 2 == -3`.
- Integer overflow is a runtime error `VSC5001`. `Int` `/` or `%` by zero is `VSC5002`.
- `Float` `/` by `0.0` follows IEEE 754: `+inf`, `-inf` or `NaN`. Float comparison with `NaN` is
  false for `<`, `<=`, `>`, `>=`, `==`, and true for `!=`, as IEEE 754 defines.

## 5. Conversions

Conversions are explicit calls of prelude functions. They are total in the sense that they either
produce a defined value or throw a runtime error; they never produce undefined behaviour.

| Call        | Result                                                                    |
| ----------- | ------------------------------------------------------------------------- |
| `Float(i)`  | nearest representable binary64 value; may lose precision for large `Int`  |
| `Int(f)`    | truncates toward zero; `VSC5007` if `f` is NaN or outside the `Int` range |
| `Int(s)`    | parses a decimal integer; `VSC5008` if `s` is not a valid integer literal |
| `String(x)` | the canonical text form of `x` (see §6)                                   |
| `Bool(x)`   | does not exist; there is no truthiness conversion                         |

## 6. Canonical text form

Used by `print`, `println`, `eprintln`, `String(x)` and the debugger:

| Value      | Text                                                                                  |
| ---------- | ------------------------------------------------------------------------------------- |
| `Int`      | decimal digits, `-` for negatives                                                     |
| `Float`    | shortest text that round-trips to the same binary64 value; always contains `.` or `e` |
| `Bool`     | `true` / `false`                                                                      |
| `String`   | the value itself, unquoted                                                            |
| `nil`      | `nil`                                                                                 |
| `List<T>`  | `[a, b, c]`, elements in canonical form                                               |
| `Map<K,V>` | `{k: v, ...}` in unspecified order, keys and values in canonical form                 |
| struct     | `Name { field: value, ... }` in declaration order                                     |
| enum tag   | `EnumName.TagName`                                                                    |
| function   | `<fn name>`                                                                           |

## 7. Scope and name resolution

1. The prelude scope contains the built-in types, `Error`, and the prelude functions of §5 plus
   `print`, `println`, `eprintln`.
2. Module scope contains the module's own declarations and its imports' exported names.
3. Block scopes nest inside functions and methods.
4. Lookup proceeds outward from the innermost scope. An inner declaration shadows an outer one.
5. Two declarations of the same name in one scope is `VSC3005`. A declaration may not shadow a
   prelude type name without warning `VSC3101`.
6. A name used before its declaration completes is `VSC3006`.
7. Struct fields and methods share one namespace per struct; a field and a method may not share a
   name.
8. `self` is bound only in method bodies.

## 8. Definitive assignment

A `var` declared without an initializer is **uninitialized** until assigned. Reading an
uninitialized binding is `VSC3028`. The checker MUST prove, by a simple flow analysis over
statements (sequence, `if`/`else` where both branches assign, loops not counted), that a binding
is assigned on every path to a read. A loop body that assigns does not make the binding assigned
after the loop.

## 9. Exhaustiveness

`if`/`else` on a `Bool` is exhaustive when an `else` is present. A function with a declared return
type MUST return on every path that reaches the end of its body (`VSC3016`); the checker accepts a
block that ends in `return`, `throw`, or an exhaustive `if`/`else` whose branches all return or
throw.

## 10. What the checker must not do

- It must not accept a program whose runtime behaviour depends on a type it could not determine.
- It must not insert implicit conversions, implicit `nil` checks, or implicit string formatting.
- It must not infer a type from a use that appears after the declaration.
- It must not report a type error as a warning. Warnings (`VSC3101`, unused binding `VSC3102`) do
  not affect execution.
