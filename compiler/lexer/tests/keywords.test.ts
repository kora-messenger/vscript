/**
 * The keyword and reserved-word tables are part of the language specification. These tests fail
 * if the implementation and specification/KEYWORDS.md disagree, so the two cannot drift apart.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { KEYWORDS, RESERVED_WORDS, TokenKind, describeToken } from '../src/tokens.js';
import { codes, lex } from './helpers.js';

const KEYWORDS_DOC = readFileSync(
  new URL('../../../specification/KEYWORDS.md', import.meta.url),
  'utf8',
);

function tableNames(section: string): string[] {
  const start = KEYWORDS_DOC.indexOf(section);
  const rest = KEYWORDS_DOC.slice(start + section.length);
  const end = rest.indexOf('\n## ');
  const body = end === -1 ? rest : rest.slice(0, end);
  const names: string[] = [];
  for (const line of body.split('\n')) {
    const match = /^\|\s*`([A-Za-z_]+)`\s*\|/.exec(line);
    if (match?.[1] !== undefined) {
      names.push(match[1]);
    }
  }
  return names;
}

describe('keyword table', () => {
  it('matches specification/KEYWORDS.md section 1 exactly', () => {
    const documented = tableNames('## 1. Keywords');
    expect(documented.length).toBe(22);
    expect([...KEYWORDS.keys()].sort()).toEqual([...documented].sort());
  });

  it('matches specification/KEYWORDS.md section 2 exactly', () => {
    const documented = tableNames('## 2. Reserved words');
    expect([...RESERVED_WORDS].sort()).toEqual([...documented].sort());
  });

  it('has no word that is both a keyword and a reserved word', () => {
    for (const word of KEYWORDS.keys()) {
      expect(RESERVED_WORDS.has(word)).toBe(false);
    }
  });

  it('recognises every keyword as its own token kind', () => {
    for (const [word, kind] of KEYWORDS) {
      const result = lex(word);
      expect(result.diagnostics, `keyword ${word}`).toEqual([]);
      expect(result.tokens[0]?.kind).toBe(kind);
      expect(result.tokens[0]?.lexeme).toBe(word);
    }
  });

  it('gives every keyword kind a readable name', () => {
    for (const word of KEYWORDS.keys()) {
      expect(describeToken(KEYWORDS.get(word) ?? TokenKind.Eof)).toBe(`'${word}'`);
    }
  });

  it('rejects every reserved word with VSC1011', () => {
    for (const word of RESERVED_WORDS) {
      const result = lex(`let ${word} = 1`);
      expect(codes(`let ${word} = 1`), `reserved word ${word}`).toContain('VSC1011');
      expect(result.tokens[1]?.kind).toBe(TokenKind.ReservedWord);
    }
  });

  it('does not reserve words that are valid identifiers', () => {
    for (const word of ['and', 'or', 'not', 'is', 'as', 'class', 'new', 'null', 'None', 'True']) {
      expect(codes(`let ${word} = 1`), word).toEqual([]);
    }
  });
});
