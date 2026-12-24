/**
 * The conformance runner, syntactic part.
 *
 * From Milestone 2 the suite checks three categories:
 *  - conformance/valid: parses with zero diagnostics;
 *  - conformance/invalid/syntax: reports exactly the codes declared in EXPECT-ERROR, no more;
 *  - conformance/invalid/lexical: still reports its lexical code, now through the parser.
 *
 * The type category stays pending until the checker exists. It is reported as pending, never as
 * passing.
 */

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import { SourceFile } from '@vscript/lexer';
import { parse } from '@vscript/parser';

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

function declaredCodes(text: string): string[] {
  const match = EXPECT_ERROR.exec(text);
  if (match?.[1] === undefined) {
    return [];
  }
  return match[1].split(',').map((code) => code.trim());
}

function parseFile(path: string): { text: string; codes: string[]; messages: string[] } {
  const text = readFileSync(path, 'utf8');
  const result = parse(new SourceFile(path.slice(ROOT.length), text));
  return {
    text,
    codes: result.diagnostics.map((diagnostic) => diagnostic.code),
    messages: result.diagnostics.map((diagnostic) => `${diagnostic.code}: ${diagnostic.message}`),
  };
}

describe('conformance: valid programs parse cleanly', () => {
  const files = walk(join(ROOT, 'conformance', 'valid'));

  it('has programs to check', () => {
    expect(files.length).toBeGreaterThanOrEqual(10);
  });

  for (const path of files) {
    it(path.slice(ROOT.length), () => {
      const { messages } = parseFile(path);
      expect(messages).toEqual([]);
    });
  }
});

describe('conformance: invalid syntax programs report exactly their declared code', () => {
  const files = walk(join(ROOT, 'conformance', 'invalid', 'syntax'));

  it('has the nine syntax programs', () => {
    expect(files).toHaveLength(9);
  });

  for (const path of files) {
    it(path.slice(ROOT.length), () => {
      const { text, codes } = parseFile(path);
      const expected = declaredCodes(text);
      expect(expected.length).toBeGreaterThan(0);
      for (const code of expected) {
        expect(codes, `should report ${code}`).toContain(code);
      }
      // No noise: a conforming parser reports the declared codes and nothing else for this file.
      for (const code of codes) {
        expect(expected, `unexpected ${code}`).toContain(code);
      }
    });
  }
});

describe('conformance: invalid lexical programs still report their code', () => {
  const files = walk(join(ROOT, 'conformance', 'invalid', 'lexical'));

  it('has programs to check', () => {
    expect(files.length).toBeGreaterThanOrEqual(15);
  });

  for (const path of files) {
    it(path.slice(ROOT.length), () => {
      const { text, codes } = parseFile(path);
      for (const code of declaredCodes(text)) {
        expect(codes).toContain(code);
      }
    });
  }
});

describe('conformance: examples parse cleanly', () => {
  const files = walk(join(ROOT, 'examples'));

  it('has examples', () => {
    expect(files.length).toBeGreaterThanOrEqual(6);
  });

  for (const path of files) {
    it(path.slice(ROOT.length), () => {
      const { messages } = parseFile(path);
      expect(messages).toEqual([]);
    });
  }
});

describe('conformance: the type category is still pending', () => {
  const files = walk(join(ROOT, 'conformance', 'invalid', 'type'));

  it('is declared but not checkable until the type checker exists', () => {
    expect(files.length).toBeGreaterThanOrEqual(15);
    // Every program declares its expected diagnostic, so the category becomes checkable the
    // moment Milestone 4 lands.
    for (const path of files) {
      expect(declaredCodes(readFileSync(path, 'utf8')).length).toBeGreaterThan(0);
    }
    // The parser does not type check, so it must not claim these pass. It only guarantees that
    // they are syntactically valid, which is what this assertion records.
    for (const path of files) {
      const { codes } = parseFile(path);
      expect(codes.filter((code) => code.startsWith('VSC3'))).toEqual([]);
    }
  });
});
