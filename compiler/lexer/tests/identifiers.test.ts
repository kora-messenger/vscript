/** Identifiers, non-ASCII rejection, and reserved words in identifier position. */

import { describe, expect, it } from 'vitest';

import { TokenKind } from '../src/tokens.js';
import { codes, kinds, lex } from './helpers.js';

describe('identifiers', () => {
  it('accepts ASCII letters, digits and underscores', () => {
    expect(codes('abc _abc a1_b2 _ x1 __init')).toEqual([]);
    expect(kinds('abc')).toEqual([TokenKind.Identifier]);
  });

  it('is case sensitive', () => {
    const upper = lex('Value').tokens[0];
    const lower = lex('value').tokens[0];
    expect(upper?.lexeme).toBe('Value');
    expect(lower?.lexeme).toBe('value');
    expect(upper?.kind).toBe(TokenKind.Identifier);
  });

  it('rejects a non-ASCII letter in identifier position with VSC1007', () => {
    const result = lex('let café = 1');
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['VSC1007']);
    expect(result.diagnostics[0]?.message).toContain("'é'");
    expect(result.diagnostics[0]?.message).toContain('identifiers are ASCII');
    expect(result.tokens[1]?.kind).toBe(TokenKind.Error);
  });

  it('rejects a non-ASCII identifier at the start of a statement with VSC1007', () => {
    expect(codes('é = 1')).toEqual(['VSC1007']);
  });

  it('does not treat a non-ASCII digit as an identifier', () => {
    expect(codes('٣')).toEqual(['VSC1009']);
  });

  it('keeps a keyword-looking prefix as one identifier', () => {
    const token = lex('lets').tokens[0];
    expect(token?.kind).toBe(TokenKind.Identifier);
    expect(token?.lexeme).toBe('lets');
  });

  it('rejects a reserved word with VSC1011', () => {
    const result = lex('match');
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['VSC1011']);
    expect(result.tokens[0]?.kind).toBe(TokenKind.ReservedWord);
  });
});
