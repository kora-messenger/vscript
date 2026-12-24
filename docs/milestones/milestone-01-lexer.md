# Milestone 1 Report: Lexer

**Date:** 2026-12-24
**Commit:** `59d1c1e` (implementation), corrected by `a4e1b2f` and `2bb6200`
**Repository:** `kora-messenger/vscript`, branch `main`, private

## 1. What was implemented

- The v0.1 language specification, audited (Milestone 0, delivered with this milestone).
- A production lexer for `.vs` source in `compiler/lexer`: tokens with spans and typed literal
  values, source positions counted in Unicode scalar values, the `VSC1xxx` diagnostics, statement
  terminator rules, and error recovery.
- `vsc-lex`, a token dumper for inspection.
- The conformance suite's lexical category, checked automatically.

## 2. Files created

```
specification/{LANGUAGE,SYNTAX,TYPES,KEYWORDS,EXECUTION,MODULES,ERRORS}.md
design/decisions/0001..0011 + README
phase-1/IMPLEMENTATION_PLAN.md
docs/{STYLE,AUDIT-v0.1}.md
compiler/lexer/src/{tokens,source,diagnostics,lexer,index,dump}.ts
compiler/lexer/tests/{helpers,keywords,literals,identifiers,operators,comments,terminators,positions,errors,robustness,conformance}.test.ts
conformance/ (55 programs) + examples/ (7 programs)
.github/workflows/ci.yml, README.md, package.json, tsconfig*.json, eslint.config.js
```

## 3. Tests executed

`npm run test` (Vitest), 10 files, 136 tests, including:

- every keyword and reserved word, cross-checked against `KEYWORDS.md` so the table cannot drift;
- every literal form and every literal error condition;
- every operator, longest-match, and every rejected character;
- comment forms, non-nesting, unterminated comments;
- 16 terminator and continuation cases;
- positions across LF, CRLF, lone CR, BOM and astral characters;
- error recovery, diagnostic caps, caret rendering;
- robustness: every truncation of a sample program (both LF and CRLF), 34 adversarial inputs,
  500 deterministic pseudo-random inputs, 20 000-deep nesting, a 5 000-line file;
- the conformance runner: 14 valid programs lex clean, 17 lexical programs report their declared
  code, 7 examples lex clean.

## 4. Test results

```
Test Files  10 passed (10)
     Tests  136 passed (136)
```

## 5. Build and type-check results

```
npm run typecheck   tsc -p tsconfig.json      clean (strict, noUncheckedIndexedAccess, exactOptionalPropertyTypes)
npm run lint        eslint .                  clean
npm run format:check prettier --check .        clean
npm run build       tsc -p tsconfig.build.json clean, emits compiler/lexer/dist
npm run verify      all of the above + tests  exit 0
```

CI (GitHub Actions, Node 20 and Node 22): green, including a step that lexes every example and
valid conformance program.

Two CI failures were found and fixed rather than reported as passing: `npm ci` rejected a lockfile
that predated the lexer workspace, and `tsc -b` built the no-emit project so `dist` was never
produced.

## 6. Known limitations

- There is no parser, so nothing can be executed. No VScript program runs yet.
- The conformance categories `invalid/syntax` (9 programs) and `invalid/type` (15 programs) are
  declared and cannot be checked; the runner reports them as pending.
- The standard-library method surface used by examples (`String.length`, `List.append`, `Map.get`,
  `Int.toString`, ...) is not yet specified; it is Milestone 8 and blocks Milestone 4.
- Identifiers are ASCII-only in 0.1 by decision; Unicode identifiers are future work.
- ESLint resolves to 9.39.5, which npm reports as no longer supported. A major upgrade is a
  maintenance task, deliberately not mixed into this milestone.

## 7. Commit SHAs

```
11d9082 chore: initialise the VScript repository
e864a48 docs(spec): VScript 0.1 language specification
dd84c81 test(conformance): valid and invalid programs with expected diagnostics
59d1c1e feat(lexer): production lexer for VScript 0.1
e3782f3 docs: repository README and v0.1 specification audit
a4e1b2f fix(ci): sync the lockfile with the lexer workspace
2bb6200 fix(build): emit the lexer with tsconfig.build.json
```

## 8. Next milestone

**Milestone 2: parser and AST.** Acceptance criteria: the full grammar of `specification/SYNTAX.md`
parsed with spans preserved, error recovery at statement boundaries, no AST produced for a file with
syntax errors, and all 9 `conformance/invalid/syntax` programs reporting their declared `VSC2xxx`
code.
