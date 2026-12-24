# ADR 0008: Reference counting with deterministic destruction

**Status:** accepted (2026-12-24)

## Context

The brief asks for a memory-management direction, not an implementation. Options: tracing GC,
reference counting, ownership/borrowing, manual.

## Decision

Reference counting with deterministic destruction. Cycles are not collected in 0.1 and leak;
this is documented in `LANGUAGE.md` §14 and is the only known memory limitation.

## Consequences

- No GC pauses, no stop-the-world, predictable destruction points, which suits the eventual
  robotics and embedded targets.
- Cycles leak until a collector for cycles is added. Programs stay correct.
- The native backend can later replace RC with ownership analysis without changing source
  semantics, because the language never exposes destruction timing as observable behaviour except
  through resource release, which both schemes honour.
