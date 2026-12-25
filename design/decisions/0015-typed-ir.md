# ADR 0015: A typed, lowered IR between analysis and code generation

**Status:** accepted, Milestone 5.

## Context

The AST is shaped for parsing and analysis: a `for` loop is a loop, a compound assignment is one
node, a method call is a member access wrapped in a call. Code generation needs the opposite: one
canonical form per construct, explicit slots, and the type of every subexpression already decided.

## Decision

`compiler/ir` defines the IR, and `lower()` is the only function that consumes checker results.

- Every node keeps its `SourceSpan`; every declaration keeps the resolver `symbolId`.
- Types are the checker's `Type`. There is no second type model.
- The IR is lowered: `for` carries an iterator slot and a binding slot, compound assignment carries
  an operator instead of being rewritten, method calls carry the receiver as argument zero, and
  constant declarations are folded to values.
- Lowering refuses to run when analysis reported an error, so no IR exists for a broken program.

## Consequences

Code generation contains no type questions and no name lookups. The cost is that lowering is the
one place that knows both representations, so it is the place to look when a construct misbehaves.
Aggregate constants (list, map, struct) are materialized at each use site, which is documented as a
limitation rather than pretending they have identity.
