# Milestone 6 Report: Virtual Machine and Runtime Execution

**Date:** 2026-12-26
**Starting commit:** `d446369`

## 1. VM architecture and value model

`compiler/vm` executes bytecode version 1 exactly as `specification/BYTECODE.md` defines it
(ADR 0017).

- One frame per call, each with its own operand stack, slot array and handler stack. The validated
  stack bound therefore applies per frame, and a corrupt frame cannot reach another function's
  operands.
- Instructions are decoded once per prototype and cached, so dispatch is an indexed lookup and
  jump operands are used as instruction indices with no arithmetic.
- Values are tagged objects: `Int` is a `bigint` so 64-bit overflow is detectable, `Float` is a
  double, `String` is an immutable string, and lists, maps, ranges, structs, enum values, function
  values and map entries are VM-owned objects. No host object is reachable from a program.

## 2. Opcodes executed

All 45 opcodes of version 1 execute: `Nop`, `LoadConst`, `LoadLocal`, `StoreLocal`, `Pop`, `Dup`,
`Add`, `Sub`, `Mul`, `Div`, `Mod`, `Neg`, `Not`, `Eq`, `Ne`, `Lt`, `Le`, `Gt`, `Ge`, `Jump`,
`JumpIfFalse`, `JumpIfTrue`, `JumpIfNil`, `JumpIfNotNil`, `Call`, `CallValue`, `CallBuiltin`,
`Return`, `ReturnUnit`, `NewList`, `NewMap`, `NewStruct`, `GetField`, `SetField`, `IndexGet`,
`IndexSet`, `LoadEnum`, `MakeRange`, `Convert`, `Throw`, `TryBegin`, `TryEnd`, `IterInit`,
`IterNext`, `Halt`.

`JumpIfNil` and `JumpIfNotNil` are implemented and tested directly even though the compiler does not
emit them yet, because nullability is narrowed statically.

## 3. Functions, modules, collections and exceptions

Functions, parameters, locals, direct calls, calls through function values, recursion and returns
work. Modules are executed through their own function tables; a call to a function in another module
resolves through the constant pool's module and function indices. Lists, maps, ranges, structs,
enums, fields, indexing and compound assignment all execute. `throw` unwinds to the nearest handler
in the current frame and to the caller only when the frame has none. Faults are not catchable.

## 4. Standard library coverage

Every method in `specification/STDLIB.md` is implemented: 6 `String`, 5 `Int`, 3 `Float`, 1 `Bool`,
7 `List` and 9 `Map` methods, plus `print`, `println` and `eprintln`. A test parses the
specification and fails if the runtime and the document disagree in either direction.

## 5. Limits and security

Validation runs before execution and nothing executes when it fails. Instruction count and call
depth report `VSC5006`; allocation count reports `VSC5009`; all three are configurable. Every
operand, local slot and constant index is re-checked at run time. There is no `eval`, no `Function`
constructor, no filesystem, network or process access; the only host interaction is the output
callbacks the caller supplies.

## 6. Execution API and CLI

`execute(program, options)` returns status, value, thrown value, stdout, stderr, failure with a
source location, and step, call-depth and allocation statistics. `runProgram(entry, fs, options)`
runs the whole pipeline and reports which stage it reached, so a program that fails analysis never
executes. `runSource` and `runFile` wrap it, and `vsc-run <file.vs>` is the CLI.

## 7. Tests and programs executed

654 tests pass, 72 of them new in `compiler/vm`: arithmetic, comparisons, short-circuiting,
functions, recursion, locals, branches, loops, break and continue, collections, structs, enums,
exceptions, every standard-library method, source-map accuracy, the three limits, determinism,
tampered bytecode, and the pipeline. All 21 files in `examples/` and `conformance/valid/` run
through the complete pipeline: the 19 with a `main` return normally with asserted output, and the 2
library modules report `VSC6002` instead of being claimed as executed.

## 8. Quality gates

| Gate                              | Result                                |
| --------------------------------- | ------------------------------------- |
| Full test suite                   | 654 passed                            |
| TypeScript type checking          | clean                                 |
| ESLint                            | clean                                 |
| Prettier format check             | clean                                 |
| Production build (10 packages)    | clean                                 |
| `npm run verify`                  | exit 0                                |
| Clean install (`npm ci`) + verify | exit 0                                |
| GitHub Actions, Node 20 and 22    | see the push that follows this report |

## 9. Commit SHAs

```
  c09195e feat(vm): a virtual machine that executes bytecode version 1
  28cbea2 fix(compiler): what the VM exposed in the stages before it
  604105e docs: the VM ADR, execution semantics, status and the milestone report
```

## 10. Remaining limitations

- Float division by zero is treated as `VSC5002` for consistency with the integer rule, which the
  specification states for integers only.
- `Int.toFloat` loses precision beyond 2^53; the specification calls the conversion exact.
- Iteration is ascending only: a descending range yields nothing.
- Struct display prints positional fields, because `StructDescriptor` carries no field names.
- No garbage collector or memory accounting beyond an allocation count.
- Nested type declarations are still not type-checked (carried over from Milestone 4).

## 11. Next milestone

Milestone 7: the `vsc` command-line toolchain and the standard library as real modules, followed by
native or bytecode optimisation work only after that.
