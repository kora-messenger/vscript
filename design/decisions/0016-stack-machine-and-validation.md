# ADR 0016: A stack machine, and bytecode that is validated before it runs

**Status:** accepted, Milestone 5.

## Context

Milestone 6 executes this bytecode. Before that exists, the format has to be one that a validator
can check without trusting the producer, and one a reader can understand from the listing alone.

## Decision

Version 1 is a **stack machine**: expressions push and pop from an operand stack, locals live in a
per-frame slot array, and calls pass arguments on the stack.

- Code is a flat array of 32-bit words: an opcode word then its fixed operands.
- Jump operands are absolute **instruction indices**, not word offsets, so a jump target is a number
  a reader can check by counting instructions.
- Constants, functions, structs and enum members are all referenced through the module constant
  pool, so every cross-reference is range-checkable in one place.
- The format carries `formatVersion` in the program and in each module.

A register machine would execute fewer instructions, but it needs register allocation before the
first instruction runs, and its validation needs liveness analysis. A stack machine has one obvious
evaluation order, fixed operand counts, and a stack depth that can be proven statically, which is
what makes "never trust arbitrary bytecode" achievable in a first release.

## Validation

`validateProgram` decodes every function, rejects unknown opcodes and truncated operands, checks
every constant, function, struct and enum reference against the module it points into, requires
every jump to land on an instruction boundary, verifies local slots against the declared frame,
abstractly interprets the operand stack over every reachable path (catching underflow, inconsistent
merge depths and overflow past `maxStack`), and rejects a function whose last instruction can fall
off the end. The compiler computes `maxStack` by running the same analysis, so the two cannot drift.
