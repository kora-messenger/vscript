# VScript 0.1 Modules

**Normative.**

## 1. A file is a module

Every `.vs` file is a module. There is no `module` header declaration in 0.1 (`module` is a
keyword, reserved for a future explicit-module form; using it in 0.1 is `VSC2004`). A module's
identity is its resolved module specifier, not its filesystem path.

## 2. Module specifiers

```
import "geometry" as geo
import "std/math" as math
```

- A specifier is a non-empty string literal. It MUST use `/` as its separator and MUST NOT
  contain `..`, a leading `/`, a drive letter, a backslash, or a trailing `.vs`
  (`VSC4005`). Specifiers are not filesystem paths: an implementation maps them to files under its
  module roots, and MUST refuse to escape those roots.
- A specifier starting with `std/` names a standard-library module.
- Any other specifier names a module relative to the importing file's directory.
- Resolution order: standard library (for `std/...`), then the importing module's directory, then
  the project's module roots configured by the package manifest. The first match wins, and a
  specifier that matches nothing is `VSC4003`.

## 3. Import declarations

- `import` declarations MUST appear before any other declaration in a module (`VSC2005`).
- The alias is required: `as name`. There are no implicit bindings, so a module's contents are
  always reachable through a name the reader can see.
- Two imports in one module MUST NOT use the same alias (`VSC4004`).
- A module that is imported but whose exported names are never used is a warning (`VSC3103`).
- There are no re-exports in 0.1.

## 4. Visibility

- Every top-level declaration is **private** to its module unless prefixed with `export`.
- `export` is allowed on `fn`, `struct`, `enum` and `const` (`VSC2006` otherwise). It is not
  allowed on `import`.
- Exporting a struct does not export its methods' visibility: methods are part of the struct and
  are visible wherever the struct is. Fields are public; 0.1 has no private fields.
- Importing a module gives access only to its exported names. Referencing a private name through
  a module alias is `VSC4001`.
- Inside its own module, a declaration is visible by its bare name.

## 5. Cycles

The module graph MUST be acyclic. A cycle, including a module importing itself, is `VSC4002`
reported at every import declaration that participates in the cycle.

## 6. Initialization order

- `const` declarations are evaluated at compile time, so they have no runtime order.
- There is no module-level mutable state in 0.1, therefore no initialization order question and no
  initialization cycle. Module loading is complete before `main` runs.

## 7. Standard library naming

Standard-library modules live under `std/`. **Implemented in 0.1:** `std/math`, `std/string` and
`std/collections`, documented in `STDLIB.md` §6 and shipped as source in `stdlib/`. They are
imported like any other module and are not part of the prelude.

**Planned, not implemented:** `std/io`, `std/fs`, `std/time`, `std/json`. Importing one of these
reports `VSC4003`, because no such file exists. Filesystem, network and time access need a
permission model that 0.1 does not have.

### 7.1 Resolution precedence

For a specifier `std/<name>`, an implementation resolves `<name>.vs` under its standard-library root
**first**. A project file cannot shadow a standard-library module, and a standard-library module
cannot see a project's private declarations. For any other specifier the importing file's directory
is the only root in 0.1 (`VSC4003` when nothing matches).

A standard-library module is compiled from source like project code: it is checked, lowered and
compiled with the same rules, and its exports are the only names a project can reach.

## 8. Packages (future)

A package is a directory with a manifest declaring its name, version, module roots and
dependencies. The package manager and registry are Milestone 9 and are not implemented. 0.1
programs are compiled from source trees, and the compiler MUST NOT claim to resolve packages.
