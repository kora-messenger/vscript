# 0012. Symbols, modules and resolver as separate packages

**Status:** accepted (Milestone 3)
**Date:** 2026-12-25

## Context

Milestone 3 adds semantic analysis: what a name means, which module a file is, and what may be
reached from where. The type checker in Milestone 4 and the language server later need the same
answers, and the parser must not grow dependencies on either.

## Decision

Three packages, each with one job:

- `@vscript/symbols` holds the symbol table: `Symbol`, `Scope`, lexical lookup. It knows nothing
  about the AST beyond a span, so it can be tested on its own.
- `@vscript/modules` builds the module graph: specifier validation, resolution, import bindings,
  cycle detection. It depends on the parser because it parses the modules it loads.
- `@vscript/resolver` walks the AST of every module in dependency order and links each reference to
  a symbol. It is the only stage that reports name and visibility errors.

Dependencies run one way: lexer → ast → parser → modules → resolver. The resolver never imports the
parser; it receives a `ModuleGraph` whose modules already contain programs.

## Consequences

- The type checker can take `AnalysisResult` (graph, symbol table, bindings) and add types without
  re-resolving names or re-reading files.
- Diagnostic _codes_ stay in `@vscript/lexer` rather than moving to a `diagnostics` package. They
  are one shared vocabulary, and the lexer is the first stage that emits them; a separate package
  would add a dependency hop without adding a boundary. Every stage imports the same `Diagnostic`
  type, so ordering and formatting stay uniform.
- Name resolution and type checking stay apart by construction: the resolver reports only
  VSC3005, VSC3006, VSC3101, VSC3103 and the VSC4xxx codes. Everything about types is Milestone 4.
