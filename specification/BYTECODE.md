# VScript Bytecode, version 1

**Normative for the compiler and the virtual machine.** Design rationale: ADR 0016.

## 1. Model

A stack machine. `code` is a flat array of 32-bit words: one opcode followed by its fixed operands.
Locals are a per-frame slot array; parameters occupy slots `0..n-1`, and a method's receiver is
slot 0. Jump operands are absolute instruction indices.

## 2. Instruction set

| Opcode                        | Value     | Operands           | Effect                                      |
| ----------------------------- | --------- | ------------------ | ------------------------------------------- |
| `Nop`                         | 0x00      | 0                  | nothing                                     |
| `LoadConst`                   | 0x01      | const              | push constant                               |
| `LoadLocal`                   | 0x02      | slot               | push local                                  |
| `StoreLocal`                  | 0x03      | slot               | pop into local                              |
| `Pop`                         | 0x04      | 0                  | drop top                                    |
| `Dup`                         | 0x05      | 0                  | duplicate top                               |
| `Add` `Sub` `Mul` `Div` `Mod` | 0x06-0x0a | 0                  | pop two, push result                        |
| `Neg` `Not`                   | 0x0b-0x0c | 0                  | replace top                                 |
| `Eq` `Ne` `Lt` `Le` `Gt` `Ge` | 0x0d-0x12 | 0                  | pop two, push Bool                          |
| `Jump`                        | 0x13      | target             | continue at target                          |
| `JumpIfFalse` `JumpIfTrue`    | 0x14-0x15 | target             | pop Bool, jump if it matches                |
| `JumpIfNil` `JumpIfNotNil`    | 0x16-0x17 | target             | pop, jump if nil (or not)                   |
| `Call`                        | 0x18      | const, argc        | call the function in the pool               |
| `CallValue`                   | 0x19      | argc               | call the function value below the arguments |
| `CallBuiltin`                 | 0x1a      | const, argc        | call a prelude function or method           |
| `Return` `ReturnUnit`         | 0x1b-0x1c | 0                  | return with a value, or without             |
| `NewList`                     | 0x1d      | count              | pop count, push list                        |
| `NewMap`                      | 0x1e      | pairs              | pop 2×pairs, push map                       |
| `NewStruct`                   | 0x1f      | const, count       | pop count, push struct                      |
| `GetField` `SetField`         | 0x20-0x21 | index              | read a field, or pop value and object       |
| `IndexGet` `IndexSet`         | 0x22-0x23 | 0                  | list/map read, or pop value, index, object  |
| `LoadEnum`                    | 0x24      | const              | push an enum member                         |
| `MakeRange`                   | 0x25      | inclusive          | pop end and start, push range               |
| `Convert`                     | 0x26      | kind               | 0 Int, 1 Float, 2 String                    |
| `Throw`                       | 0x27      | 0                  | pop and raise                               |
| `TryBegin` `TryEnd`           | 0x28-0x29 | target / 0         | open a handler, close it                    |
| `IterInit` `IterNext`         | 0x2a-0x2b | slot / slot,target | start iterating, or advance                 |
| `Halt`                        | 0x2c      | 0                  | stop the frame                              |

## 3. Module and program

```
Program := { formatVersion, modules[], entryModule? }
Module  := { formatVersion, moduleId, path, imports[], structs[], enums[], constants[], functions[], entry? }
Function := { name, symbolId, parameterCount, localCount, maxStack, isMethod, code[], sourceMap[] }
```

`sourceMap` entries map an instruction index to the line, column and offset of the syntax that
produced it.

## 4. Validation requirements

A loader MUST reject: an unsupported `formatVersion` (`VSC5010`); an unknown opcode, a truncated
operand, or a jump that is not an instruction boundary (`VSC5011`); a constant, function, struct or
enum reference that does not exist; a local slot outside `localCount`; an operand stack that can
underflow, merge at inconsistent depths, or exceed `maxStack`; and a function whose last instruction
can fall off the end.

## 5. Execution semantics

These are normative for the virtual machine (ADR 0017).

- **Integers are 64-bit.** `Add`, `Sub`, `Mul`, `Div`, `Mod` and `Neg` report `VSC5001` when the
  result leaves the signed 64-bit range. Division or remainder by zero reports `VSC5002`.
- **Floats are IEEE doubles.** Division by zero reports `VSC5002`. An integral Float prints with a
  decimal point so its text never reads back as an Int.
- **Equality is structural.** `Eq` and `Ne` compare lists, maps and structs by content, enums by
  identity, and `nil` only to `nil`. An Int never equals a Float.
- **Indexing.** A list index outside the list reports `VSC5003`. A missing map key yields `nil`,
  which is why `Map.get` and `map[k]` have type `V?`.
- **Iteration.** `IterInit` accepts a `List`, a `Map` (yielding `MapEntry` values) or a range. A
  collection that is mutated while being iterated reports `VSC5005`.
- **Throws are catchable, faults are not.** `Throw` carries a VScript value to the nearest
  `TryBegin` handler in the current frame, unwinding to the caller if there is none. A runtime
  fault ends execution and is never delivered to a handler.
- **Limits.** Instruction count and call depth report `VSC5006`; allocation count reports
  `VSC5009`. The host may lower them.
- **Entry point.** Execution starts at the module's `entry` function, or at a function named `main`
  in the entry module. A module without one reports `VSC6002` and nothing runs.
- **Uncaught errors.** A program that ends on an uncaught `throw` reports status `threw` with the
  error value; a fault reports status `faulted` with a code, a message and a source location.
