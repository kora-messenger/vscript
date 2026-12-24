/**
 * The conformance runner, lexical part.
 *
 * From Milestone 1 the suite can check two categories: every program in conformance/valid must
 * lex with zero diagnostics, and every program in conformance/invalid/lexical must report the
 * code declared in its EXPECT-ERROR comment.
 *
 * The type category cannot be checked until the checker exists. It is counted and reported as
 * PENDING, never as passing. The syntax category is checked by the parser suite (Milestone 2).
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { SourceFile } from '../src/source.js';
import { tokenize } from '../src/lexer.js';
import { TokenKind } from '../src/tokens.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const EXPECT_ERROR = /EXPECT-ERROR:\s*((?:VSC\d{4})(?:\s*,\s*VSC\d{4})*)/;

function walk(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      found.push(...walk(full));
    } else if (entry.name.endsWith('.vs')) {
      found.push(full);
    }
  }
  return found.sort();
}

function readProgram(path: string): { text: string; source: SourceFile } {
  const text = readFileSync(path, 'utf8');
  return { text, source: new SourceFile(path.slice(ROOT.length), text) };
}

function declaredCodes(text: string): string[] {
  const match = EXPECT_ERROR.exec(text);
  if (match?.[1] === undefined) {
    return [];
  }
  return match[1].split(',').map((code) => code.trim());
}

describe('conformance: valid programs lex cleanly', () => {
  const files = walk(join(ROOT, 'conformance', 'valid'));

  it('has programs to check', () => {
    expect(files.length).toBeGreaterThanOrEqual(10);
  });

  for (const path of files) {
    const name = path.slice(ROOT.length);
    it(name, () => {
      const { source } = readProgram(path);
      const result = tokenize(source);
      const messages = result.diagnostics.map(
        (diagnostic) => `${diagnostic.code}: ${diagnostic.message}`,
      );
      expect(messages).toEqual([]);
      expect(result.tokens.some((token) => token.kind === TokenKind.Error)).toBe(false);
    });
  }
});

describe('conformance: invalid lexical programs report their declared code', () => {
  const files = walk(join(ROOT, 'conformance', 'invalid', 'lexical'));

  it('has programs to check', () => {
    expect(files.length).toBeGreaterThanOrEqual(15);
  });

  for (const path of files) {
    const name = path.slice(ROOT.length);
    it(name, () => {
      const { text, source } = readProgram(path);
      const expected = declaredCodes(text);
      expect(expected.length, `${name} must declare EXPECT-ERROR`).toBeGreaterThan(0);
      const reported = tokenize(source).diagnostics.map((diagnostic) => diagnostic.code);
      for (const code of expected) {
        expect(reported, `${name} should report ${code}`).toContain(code);
      }
    });
  }
});

describe('conformance: categories that cannot be checked yet are pending', () => {
  const pending: Array<{ category: string; files: number }> = [];

  // The syntax category became checkable in Milestone 2 and is asserted by the parser suite.
  for (const category of ['type']) {
    const files = walk(join(ROOT, 'conformance', 'invalid', category));
    pending.push({ category, files: files.length });
  }

  it('records the pending categories without claiming they pass', () => {
    // Every pending program must still declare its expected diagnostic, so the suite stays
    // honest and becomes checkable the moment the parser and checker land.
    for (const entry of pending) {
      expect(entry.files, `${entry.category} should have programs`).toBeGreaterThan(0);
    }
    const all = pending.flatMap((entry) =>
      walk(join(ROOT, 'conformance', 'invalid', entry.category)).map((path) => readProgram(path)),
    );
    for (const { text } of all) {
      expect(declaredCodes(text).length).toBeGreaterThan(0);
    }
    // Reported as pending on purpose: the lexer milestone does not type check.
    expect(pending.map((entry) => entry.category)).toEqual(['type']);
  });
});

describe('conformance: examples lex cleanly', () => {
  const files = walk(join(ROOT, 'examples'));

  it('has examples', () => {
    expect(files.length).toBeGreaterThanOrEqual(6);
  });

  for (const path of files) {
    const name = path.slice(ROOT.length);
    it(name, () => {
      const { source } = readProgram(path);
      const result = tokenize(source);
      expect(
        result.diagnostics.map((diagnostic) => `${diagnostic.code}: ${diagnostic.message}`),
      ).toEqual([]);
    });
  }
});
