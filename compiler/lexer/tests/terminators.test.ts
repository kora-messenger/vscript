/**
 * Statement terminator rules (specification/LANGUAGE.md section 3.7).
 *
 * These rules are the only grammatical decision the lexer makes, so they get their own suite.
 */

import { describe, expect, it } from 'vitest';

import { TokenKind } from '../src/tokens.js';
import { kinds } from './helpers.js';

const T = TokenKind;

describe('statement terminators', () => {
  it('emits one terminator per line break between statements', () => {
    expect(kinds('1\n2')).toEqual([T.IntLiteral, T.Newline, T.IntLiteral]);
  });

  it('collapses a run of line breaks into one terminator', () => {
    expect(kinds('1\n\n\n2')).toEqual([T.IntLiteral, T.Newline, T.IntLiteral]);
    expect(kinds('1\r\n\r\n2')).toEqual([T.IntLiteral, T.Newline, T.IntLiteral]);
  });

  it('does not emit a terminator at the start of a file', () => {
    expect(kinds('\n\n1')).toEqual([T.IntLiteral]);
  });

  it('does not emit a terminator at the end of a file', () => {
    expect(kinds('1\n')).toEqual([T.IntLiteral]);
    expect(kinds('1\n\n')).toEqual([T.IntLiteral]);
  });

  it('accepts ; as an equivalent terminator', () => {
    expect(kinds('1;2')).toEqual([T.IntLiteral, T.Semicolon, T.IntLiteral]);
  });

  it('collapses ; followed by a line break into one terminator', () => {
    expect(kinds('1;\n2')).toEqual([T.IntLiteral, T.Semicolon, T.IntLiteral]);
    expect(kinds('1;\n\n2')).toEqual([T.IntLiteral, T.Semicolon, T.IntLiteral]);
  });

  it('collapses repeated semicolons', () => {
    expect(kinds('1;;2')).toEqual([T.IntLiteral, T.Semicolon, T.IntLiteral]);
  });

  it('suppresses terminators inside parentheses', () => {
    expect(kinds('f(\n1\n)')).toEqual([T.Identifier, T.LParen, T.IntLiteral, T.RParen]);
    expect(kinds('f((1\n),2)')).toEqual([
      T.Identifier,
      T.LParen,
      T.LParen,
      T.IntLiteral,
      T.RParen,
      T.Comma,
      T.IntLiteral,
      T.RParen,
    ]);
  });

  it('suppresses terminators inside square brackets', () => {
    expect(kinds('[\n1,\n2,\n]')).toEqual([
      T.LBracket,
      T.IntLiteral,
      T.Comma,
      T.IntLiteral,
      T.Comma,
      T.RBracket,
    ]);
  });

  it('emits terminators inside braces, because braces are blocks', () => {
    expect(kinds('{\n1\n}')).toEqual([T.LBrace, T.Newline, T.IntLiteral, T.Newline, T.RBrace]);
  });

  it('continues after a trailing operator', () => {
    expect(kinds('1 +\n2')).toEqual([T.IntLiteral, T.Plus, T.IntLiteral]);
    expect(kinds('1 &&\n2')).toEqual([T.IntLiteral, T.AmpAmp, T.IntLiteral]);
    expect(kinds('a.\nb')).toEqual([T.Identifier, T.Dot, T.Identifier]);
  });

  it('continues after a trailing comma or colon', () => {
    expect(kinds('a,\nb')).toEqual([T.Identifier, T.Comma, T.Identifier]);
    expect(kinds('a:\nb')).toEqual([T.Identifier, T.Colon, T.Identifier]);
  });

  it('continues after else', () => {
    expect(kinds('else\n{')).toEqual([T.KwElse, T.LBrace]);
  });

  it('terminates a statement that ends with a closing brace, then else', () => {
    expect(kinds('if a {\n}\nelse {\n}')).toEqual([
      T.KwIf,
      T.Identifier,
      T.LBrace,
      T.Newline,
      T.RBrace,
      T.Newline,
      T.KwElse,
      T.LBrace,
      T.Newline,
      T.RBrace,
    ]);
  });

  it('does not continue after a value, so the next line starts a statement', () => {
    expect(kinds('a\nb')).toEqual([T.Identifier, T.Newline, T.Identifier]);
  });

  it('does not let an unclosed parenthesis swallow a terminator for a later statement', () => {
    // Once the ')' closes the paren, the following line break terminates normally.
    expect(kinds('f(1)\n2')).toEqual([
      T.Identifier,
      T.LParen,
      T.IntLiteral,
      T.RParen,
      T.Newline,
      T.IntLiteral,
    ]);
  });
});
