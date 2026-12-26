# ADR 0018: standard-library modules, intrinsics, and the CLI pipeline

Status: accepted (Milestone 7).

## Context

`MODULES.md` §7 reserved `std/math`, `std/string` and `std/collections` and said their existence was
planned. Milestone 7 had to make them real, without inventing syntax and without letting the
standard library drift from the specification.

Two questions had to be settled first.

1. Where do operations the language cannot express live? `sqrt`, `sin` and `toUpperCase` need host
   arithmetic and Unicode tables; no VScript program can compute them from the operators in
   `LANGUAGE.md`.
2. How does `import "std/math"` find a file, when a project's own files sit beside the entry point?

## Decision

### Intrinsics are methods on the built-in types

Operations the language cannot express are **methods** on `Float` and `String`, not prelude
functions: `x.sqrt()`, `x.pow(y)`, `s.toUpperCase()`, `s.split(",")`.

They are methods because a prelude function name collides with the module function that wraps it.
`std/math` wants to export `sqrt`; if the intrinsic were the prelude function `sqrt`, the wrapper
`export fn sqrt(x: Float) -> Float { return sqrt(x) }` would call itself forever. A method cannot
collide with a module-level name, so the wrapper is expressible in VScript:

```vs
export fn sqrt(value: Float) -> Float {
  return value.sqrt()
}
```

This keeps the promise that the standard library is ordinary VScript. `std/math` is not magic; it is
a documented surface over nine Float methods (`sqrt`, `pow`, `sin`, `cos`, `tan`, `floor`, `ceil`,
`round`, `trunc`) and pure VScript for the rest (`abs`, `min`, `max`, `clamp`, `sign`, `hypot`,
`toRadians`, `toDegrees`, the constants).

`String.compareTo` was added for the same reason in a different direction: `std/collections`
cannot sort strings without an ordering, and `LANGUAGE.md` gives `<` no meaning for `String`
(`VSC3027`). Rather than widen the operator, the ordering became a method.

Everything else in the three modules is written in VScript: sums, averages, sorting, reversing,
uniqueness, `take`/`drop`, `join`, `repeat`, `reverse`, `padStart`.

### The standard library is a file system, not a special case

`compiler/modules` gained `createStandardLibraryFileSystem()` and `createCompositeFileSystem()`. A
`std/<name>` specifier maps to `<stdlib>/<name>.vs`; everything else goes to the project. The
resolver therefore needed one change, in `linkImport`, and no knowledge of individual modules: it
resolves `std/x` to the module path `std/x.vs` and reports `VSC4003` when that file is absent.

Precedence follows `MODULES.md` §2: `std/...` is answered by the standard library first, so a project
file named `std/math.vs` cannot shadow it.

The modules are shipped in `stdlib/` at the repository root and resolved from the installed package
by `defaultStandardLibraryDirectory()`.

### `runProgram` gained a stage, not a switch

`vsc check` and `vsc build` must analyse without executing. The pipeline returns `stage: 'checked'`
and `execution: undefined` when `execute: false`, so a caller cannot confuse "validated" with "ran".
Suppressing output would have been a lie: a program with a side effect other than printing would
still have run it.

## Consequences

- Adding a standard-library module is adding a file plus a row in `STDLIB.md` §7.
- A standard-library function cannot be generic until user-defined generics exist, so
  `std/collections` offers per-element-type helpers (`sum`, `sumFloats`, `sortInts`, `sortStrings`).
  This is documented as a limitation, not hidden.
- The `Float` and `String` method tables are normative in `STDLIB.md` §4 and a test parses the
  document, so a method cannot exist in the VM without being documented, or the reverse.
- `vsc check` and `vsc build` are safe in scripts and CI: they cannot cause a program's side effects.
