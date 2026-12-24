/** Comments: line, block, documentation, unterminated, and non-nesting. */

import { describe, expect, it } from 'vitest';

import { TokenKind } from '../src/tokens.js';
import { codes, kinds, lex } from './helpers.js';

describe('comments', () => {
  it('skips a line comment to end of line', () => {
    expect(kinds('// nothing here\n1')).toEqual([TokenKind.IntLiteral]);
  });

  it('skips a trailing line comment', () => {
    expect(kinds('1 // one')).toEqual([TokenKind.IntLiteral]);
  });

  it('skips block comments, including across lines', () => {
    expect(kinds('/* a */ 1')).toEqual([TokenKind.IntLiteral]);
    expect(kinds('/* a\nb\nc */ 1')).toEqual([TokenKind.IntLiteral]);
    expect(kinds('1 /* between */ 2')).toEqual([TokenKind.IntLiteral, TokenKind.IntLiteral]);
  });

  it('does not nest block comments: the first close ends them', () => {
    // '/* a /* b */ 1' closes at the first '*/', so '1' is code.
    expect(kinds('/* a /* b */ 1')).toEqual([TokenKind.IntLiteral]);
    expect(codes('/* a /* b */ 1')).toEqual([]);
  });

  it('treats a documentation comment as a comment', () => {
    expect(kinds('/// doc\nfn')).toEqual([TokenKind.KwFn]);
    expect(kinds('//// four slashes\nfn')).toEqual([TokenKind.KwFn]);
  });

  it('reports an unterminated block comment with VSC1005', () => {
    expect(codes('/* never closed')).toEqual(['VSC1005']);
    expect(codes('1 /* never closed\n2')).toEqual(['VSC1005']);
  });

  it('does not turn a comment into a statement terminator', () => {
    // The comment sits between two tokens on one logical line, so there is no terminator.
    expect(kinds('1 /* c */ 2')).toEqual([TokenKind.IntLiteral, TokenKind.IntLiteral]);
    // A comment on its own line does not create an extra terminator either.
    expect(kinds('1\n// c\n2')).toEqual([
      TokenKind.IntLiteral,
      TokenKind.Newline,
      TokenKind.IntLiteral,
    ]);
  });

  it('keeps a line comment from swallowing the next line', () => {
    const result = lex('// a\n// b\nlet x = 1');
    expect(result.diagnostics).toEqual([]);
    expect(result.tokens[0]?.kind).toBe(TokenKind.KwLet);
  });
});
