# ADR 0004: Repository and module structure

**Status:** accepted (2026-12-24)

## Context

The brief proposes top-level `lexer/`, `parser/`, `ast/`, `types/`, `bytecode/`, `vm/`, `stdlib/`,
`cli/`, `packages/`. Flat top-level directories make the root a list of twenty peers with no
grouping, and they mix the compiler with the tools and the library.

## Decision

Group by role, and keep the root small:

```
specification/   normative language documents
design/          decisions and design notes
phase-1/         milestone plan and status
compiler/        lexer/ parser/ ast/ types/ bytecode/ vm/   (the pipeline)
runtime/         value representation, RC, builtins          (added in its milestone)
stdlib/          VScript source of the standard library       (added in its milestone)
cli/             the `vsc` command                            (added in its milestone)
tools/           formatter, lsp, debugger                     (added in their milestones)
examples/        runnable example programs
conformance/     valid and invalid programs with expected diagnostics
docs/            style guide, bytecode format, contributor docs
```

Each compiler stage is its own npm workspace with its own `src/` and `tests/`, so a stage can be
tested and versioned in isolation. A directory is created only when its milestone starts; empty
directories are not committed and no component is described as implemented before it is.

## Consequences

- The pipeline is visible as `compiler/<stage>` and the tools as `tools/<tool>`.
- Adding a stage does not require a new top-level name.
- Slightly deeper paths in imports; acceptable.
