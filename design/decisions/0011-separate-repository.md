# ADR 0011: VScript lives in its own repository

**Status:** accepted (2026-12-24)

## Context

Veltravia AI is a separate product with its own history and release cadence. The brief requires
that VScript not be merged into it.

## Decision

- VScript is developed in `vscript/` as an independent git repository with its own history,
  versioning and CI.
- Veltravia AI may depend on VScript only through stable interfaces: the `vsc` CLI, the bytecode
  format, and later the language server protocol. It must not import compiler internals.
- No code is pushed to a remote that does not exist. Until a VScript remote is created and
  configured, commits stay local and this is stated in the status report.

## Consequences

- Two release lifecycles, no accidental coupling.
- Integration work is explicit and versioned.
