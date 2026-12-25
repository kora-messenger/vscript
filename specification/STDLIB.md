# VScript 0.1 Standard Library Type Contracts

**Normative for the type checker.** This document defines the built-in types, functions and methods
that exist in VScript 0.1 and are known to the compiler without an import. Everything here is part
of the language's prelude: it is in scope in every module, it cannot be redefined, and it does not
depend on a module being imported.

Standard-library _modules_ (`std/...`) are a later milestone. This document covers only what the
prelude provides, because the type checker cannot check a single real program without it.

## 1. Built-in types

| Type             | Kind                    | Values                                  |
| ---------------- | ----------------------- | --------------------------------------- |
| `Int`            | primitive               | 64-bit signed integer                   |
| `Float`          | primitive               | IEEE 754 binary64                       |
| `String`         | primitive               | immutable UTF-8 text, indexed by scalar |
| `Bool`           | primitive               | `true`, `false`                         |
| `Unit`           | primitive               | the absence of a value                  |
| `Error`          | built-in struct         | `message: String`, `code: Int`          |
| `List<T>`        | built-in generic        | ordered, growable, mutable sequence     |
| `Map<K, V>`      | built-in generic        | hash map with unique keys               |
| `MapEntry<K, V>` | built-in generic struct | `key: K`, `value: V`                    |

`List` and `Map` are the only generic types in 0.1. User-declared generic types are not part of the
language yet, and the checker MUST reject a type argument on a user struct or enum (`VSC3006`).

### 1.1 Type arguments

- `List<T>` has exactly one type argument. `List` without an argument is `VSC3006`.
- `Map<K, V>` has exactly two. `Map<K>` or `Map` alone is `VSC3006`.
- `MapEntry<K, V>` has exactly two and is not constructible by a struct literal in 0.1; it is
  produced by `Map.entries()`.

### 1.2 Valid map keys

A map key type MUST be `Int`, `Float`, `String`, `Bool`, or an enum type. A struct, list, map or
function key is `VSC3008`. A nullable key type is `VSC3008`.

## 2. Conversions

`Int`, `Float` and `String` are also callable as conversions. They are the only built-in names that
are callable and are not functions.

| Call        | Accepted argument | Result   | Failure                                          |
| ----------- | ----------------- | -------- | ------------------------------------------------ |
| `Int(x)`    | `Float`           | `Int`    | truncates toward zero; out of range is `VSC5007` |
| `Int(x)`    | `String`          | `Int`    | not a valid integer is `VSC5008`                 |
| `Float(x)`  | `Int`             | `Float`  | exact for all `Int` values                       |
| `Float(x)`  | `String`          | `Float`  | not a valid float is `VSC5008`                   |
| `String(x)` | any type `T`      | `String` | never fails; uses the formatting of §5           |
| `Bool(x)`   | none              | n/a      | there is no `Bool` conversion; `VSC3015`         |

There is no implicit numeric conversion in either direction. `Int` where `Float` is expected is
`VSC3012`, and `Float` where `Int` is expected is `VSC3012`.

## 3. Prelude functions

```
print(value: T) -> Unit
println(value: T) -> Unit
eprintln(value: T) -> Unit
```

`T` is any type. Each writes the value formatted per §5. They are free functions, not methods.

## 4. Methods

Methods are called on a receiver with `.` and are not first-class: `x.length()` is a call, `x.length`
without parentheses is `VSC3031` unless the member is a field.

### 4.1 `String`

| Method                               | Returns  | Notes                           |
| ------------------------------------ | -------- | ------------------------------- |
| `length() -> Int`                    | `Int`    | number of Unicode scalar values |
| `isEmpty() -> Bool`                  | `Bool`   | true when length is zero        |
| `contains(needle: String) -> Bool`   | `Bool`   | substring test                  |
| `startsWith(prefix: String) -> Bool` | `Bool`   | prefix test                     |
| `endsWith(suffix: String) -> Bool`   | `Bool`   | suffix test                     |
| `toString() -> String`               | `String` | identity                        |

`String` has no index operator in 0.1 (`VSC3030`), and no character type exists.

### 4.2 `Int`

| Method                   | Returns  | Notes                      |
| ------------------------ | -------- | -------------------------- |
| `toString() -> String`   | `String` | decimal, no separators     |
| `abs() -> Int`           | `Int`    | `VSC5001` on `Int` minimum |
| `min(other: Int) -> Int` | `Int`    |                            |
| `max(other: Int) -> Int` | `Int`    |                            |
| `toFloat() -> Float`     | `Float`  | exact                      |

### 4.3 `Float`

| Method                 | Returns  | Notes                                         |
| ---------------------- | -------- | --------------------------------------------- |
| `toString() -> String` | `String` | shortest round-trip representation            |
| `abs() -> Float`       | `Float`  |                                               |
| `toInt() -> Int`       | `Int`    | truncates toward zero; `VSC5007` out of range |

### 4.4 `Bool`

| Method                 | Returns  | Notes          |
| ---------------------- | -------- | -------------- |
| `toString() -> String` | `String` | `true`/`false` |

### 4.5 `List<T>`

| Method                              | Returns | Mutates |
| ----------------------------------- | ------- | ------- |
| `length() -> Int`                   | `Int`   | no      |
| `isEmpty() -> Bool`                 | `Bool`  | no      |
| `get(index: Int) -> T?`             | `T?`    | no      |
| `contains(value: T) -> Bool`        | `Bool`  | no      |
| `append(value: T) -> Unit`          | `Unit`  | **yes** |
| `set(index: Int, value: T) -> Unit` | `Unit`  | **yes** |
| `removeAt(index: Int) -> T?`        | `T?`    | **yes** |

`T` is the receiver's element type, and every parameter that mentions `T` is checked against it.
`append` and `set` reject a value of the wrong element type with `VSC3015`.

Indexing: `list[i]` where `i: Int` has type `T`. A non-`Int` index is `VSC3002`. Out of range is
`VSC5003` at run time.

### 4.6 `Map<K, V>`

| Method                              | Returns               | Mutates |
| ----------------------------------- | --------------------- | ------- |
| `size() -> Int`                     | `Int`                 | no      |
| `isEmpty() -> Bool`                 | `Bool`                | no      |
| `get(key: K) -> V?`                 | `V?`                  | no      |
| `containsKey(key: K) -> Bool`       | `Bool`                | no      |
| `entries() -> List<MapEntry<K, V>>` | `List<MapEntry<K,V>>` | no      |
| `keys() -> List<K>`                 | `List<K>`             | no      |
| `values() -> List<V>`               | `List<V>`             | no      |
| `set(key: K, value: V) -> Unit`     | `Unit`                | **yes** |
| `remove(key: K) -> V?`              | `V?`                  | **yes** |

Indexing: `map[k]` where `k: K` has type `V?`.

### 4.7 Mutating methods and mutability

A binding and the value it refers to are two different things:

- `let` makes the **binding** immutable: the name cannot be rebound (`VSC3004`). The value it refers
  to may still be mutated, so `let xs = [1]` followed by `xs.append(2)` is legal, and a method may
  change its receiver through `self`.
- `var` allows rebinding as well as mutation.
- `const` freezes both: the name cannot be rebound and the value cannot be changed, so a mutating
  method on a `const` receiver is `VSC3004`.

Rebinding a parameter or `self` is `VSC3004`, because neither is declared with `var`.

## 5. Formatting

`String(x)`, `print` and string interpolation do not exist, but `String(x)` and the print functions
format as follows, and the checker treats these as total:

- `Int`: decimal digits with a leading `-` when negative.
- `Float`: shortest representation that round-trips; `1.0` prints as `1.0`.
- `Bool`: `true` or `false`.
- `String`: unchanged.
- `List<T>`: `[a, b, c]`, elements formatted recursively.
- `Map<K, V>`: `{k: v, ...}` in iteration order.
- Struct: `Name { field: value, ... }` in declaration order.
- Enum: the member name.
- `nil`: `nil`.

## 6. What is deliberately absent

`String.split`, regular expressions, file and network access, `std/*` modules, iterators other than
`List`, `Map` and ranges, and any form of user-defined generic type or operator overloading. They
are future work and are not silently accepted: an unknown method is `VSC3029`, an unknown module is
`VSC4003`.
