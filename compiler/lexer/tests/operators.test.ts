/** Operators, punctuation, longest-match behaviour, and rejected characters. */

import { describe, expect, it } from 'vitest';

import { TokenKind } from '../src/tokens.js';
import { codes, kinds, lex, significantTokens } from './helpers.js';

describe('operators', () => {
  it('lexes every single-character operator', () => {
    expect(kinds('+ - * / % < > ! = ?')).toEqual([
      TokenKind.Plus,
      TokenKind.Minus,
      TokenKind.Star,
      TokenKind.Slash,
      TokenKind.Percent,
      TokenKind.Lt,
      TokenKind.Gt,
      TokenKind.Bang,
      TokenKind.Eq,
      TokenKind.Question,
    ]);
  });

  it('lexes every multi-character operator', () => {
    expect(kinds('== != <= >= && || += -= *= /= %= .. ..= ->')).toEqual([
      TokenKind.EqEq,
      TokenKind.BangEq,
      TokenKind.LtEq,
      TokenKind.GtEq,
      TokenKind.AmpAmp,
      TokenKind.PipePipe,
      TokenKind.PlusEq,
      TokenKind.MinusEq,
      TokenKind.StarEq,
      TokenKind.SlashEq,
      TokenKind.PercentEq,
      TokenKind.DotDot,
      TokenKind.DotDotEq,
      TokenKind.Arrow,
    ]);
  });

  it('prefers the longest match', () => {
    // '..=' must not become '..' + '='; '==' must not become '=' + '='; '->' must not become '-' '>'
    expect(kinds('a..=b')).toEqual([
      TokenKind.Identifier,
      TokenKind.DotDotEq,
      TokenKind.Identifier,
    ]);
    expect(kinds('a==b')).toEqual([TokenKind.Identifier, TokenKind.EqEq, TokenKind.Identifier]);
    expect(kinds('a->b')).toEqual([TokenKind.Identifier, TokenKind.Arrow, TokenKind.Identifier]);
    expect(kinds('a..b')).toEqual([TokenKind.Identifier, TokenKind.DotDot, TokenKind.Identifier]);
    expect(kinds('a.b')).toEqual([TokenKind.Identifier, TokenKind.Dot, TokenKind.Identifier]);
  });

  it('lexes punctuation', () => {
    expect(kinds('( ) { } [ ] , :')).toEqual([
      TokenKind.LParen,
      TokenKind.RParen,
      TokenKind.LBrace,
      TokenKind.RBrace,
      TokenKind.LBracket,
      TokenKind.RBracket,
      TokenKind.Comma,
      TokenKind.Colon,
    ]);
  });

  it('keeps the exact lexeme of every operator', () => {
    const lexemes = significantTokens('a..=b .. c -> d').map((token) => token.lexeme);
    expect(lexemes).toEqual(['a', '..=', 'b', '..', 'c', '->', 'd']);
  });

  it('rejects characters that are not operators, naming them', () => {
    expect(codes('1 & 2')).toEqual(['VSC1009']);
    expect(codes('1 | 2')).toEqual(['VSC1009']);
    expect(codes('~1')).toEqual(['VSC1009']);
    expect(codes('1 ^ 2')).toEqual(['VSC1009']);
    expect(codes('$x')).toEqual(['VSC1009']);
    expect(codes('@x')).toEqual(['VSC1009']);
    expect(codes('#x')).toEqual(['VSC1009']);
    expect(codes('`x')).toEqual(['VSC1009']);
    expect(codes('`x`')).toEqual(['VSC1009', 'VSC1009']);
    expect(codes('a \\ b')).toEqual(['VSC1009']);
  });

  it('suggests the right operator for a rejected character', () => {
    const result = lex('a & b');
    expect(result.diagnostics[0]?.message).toContain("'&&'");
  });

  it('accepts a lone question mark as a token (the parser decides where it belongs)', () => {
    expect(codes('Int?')).toEqual([]);
    expect(kinds('Int?')).toEqual([TokenKind.Identifier, TokenKind.Question]);
  });
});
