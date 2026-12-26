# ADR 0017: A frame-per-call virtual machine with no host access

**Status:** accepted, Milestone 6.

## Context

Bytecode version 1 is a stack machine (ADR 0016) whose jumps are instruction indices and whose
operand stack depth is statically validated. The VM must execute exactly that, report failures with
source locations, and be safe against malformed input.

## Decisions

1. **One frame per call, each with its own operand stack and slot array.** A shared operand stack
   with base pointers is faster, but a per-frame stack makes the validated depth bound a per-frame
   invariant, so a corrupt frame cannot reach another function's operands. Recursion depth is
   bounded by `maxCallDepth`, well inside the host's own stack.

2. **Decode once per prototype.** Jump operands are already instruction indices, so dispatch is an
   indexed array lookup with no word-offset arithmetic at run time. The decoded list is cached per
   prototype and reused across calls.

3. **Int is a bigint, Float is a double.** The specification makes Int 64-bit and overflow a
   runtime error (`VSC5001`), which a JavaScript number cannot detect above 2^53. Strings are
   immutable JavaScript strings and aggregates are plain objects owned by the VM.

4. **Faults and throws are different.** A `throw` carries a VScript value and is caught by the
   nearest `TryBegin` handler in the current frame, unwinding to the caller only if the frame has
   none. A fault (`VSC5001`, `VSC5002`, `VSC5003`, `VSC5005`, `VSC5006`, `VSC5009`) ends execution
   and is not catchable, so a program cannot swallow a division by zero and continue with a
   meaningless value. An uncaught `throw` is reported as status `threw` with the error value, which
   is distinct from a fault.

5. **The built-ins are a name-keyed table.** `CallBuiltin` carries a name, so the VM looks the
   implementation up in one table that mirrors `specification/STDLIB.md`. A test parses that
   document and fails if the table and the document disagree in either direction, which is what
   keeps "documented" and "implemented" the same thing.

6. **Nothing reaches the host.** There is no `eval`, no `Function`, no filesystem, no network and
   no process access. The only host interaction is the output callbacks, and those are supplied by
   the caller. Every operand is range-checked before use even though validation already ran.

7. **Limits are explicit and configurable.** Instruction count (`VSC5006`), call depth
   (`VSC5006`) and allocation count (`VSC5009`) are enforced by the VM, not by the caller, so a
   hostile program cannot run forever by construction.

## Consequences

Execution is slower than a shared-stack design and than machine integers, and a `bigint` per
arithmetic operation costs more than a number. That is the price of detecting overflow honestly.
The frame-per-call model also makes a future tail-call or coroutine design a deliberate change
rather than an accident.
