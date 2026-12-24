# ADR 0009: Structured concurrency by message passing; absent in 0.1

**Status:** accepted (2026-12-24)

## Context

The brief asks for a concurrency design direction. Shipping half a concurrency model is worse than
shipping none: programs would depend on semantics that later change.

## Decision

0.1 is single-threaded and has no concurrency constructs. The direction, which 0.1 programs must
not depend on:

1. Structured concurrency: scopes do not outlive their tasks; cancellation propagates.
2. Message passing between tasks over channels carrying owned values.
3. No expressible data races: values cross task boundaries by move or as immutable data.
4. `async`, `await` and `spawn` are reserved words so today's programs cannot silently change
   meaning.

## Consequences

- No concurrency bugs are possible in 0.1, and no concurrency performance either.
- The reservation of `async`/`await`/`spawn` is a promise about syntax, not about schedule.
- Libraries needing parallelism in 0.1 must use a process or defer to the host.
