/** `collectComments`: the lexer's opt-in record of trivia, used by the formatter. */

import { describe, expect, it } from 'vitest';

import { SourceFile, tokenize, type LexResult } from '../src/index.js';

function lex(text: string, collectComments = true): LexResult {
  return tokenize(new SourceFile('test.vs', text), { collectComments });
}

describe('comment collection', () => {
  it('records nothing unless asked', () => {
    expect(lex('// one\n', false).comments).toEqual([]);
  });

  it('records a line comment with its exact text and offsets', () => {
    const result = lex('// hello\nfn main() {}\n');
    expect(result.comments).toHaveLength(1);
    expect(result.comments[0]).toEqual({ kind: 'line', text: '// hello', start: 0, end: 8 });
  });

  it('records a block comment', () => {
    const result = lex('/* a\nb */\n');
    expect(result.comments[0]).toMatchObject({ kind: 'block', text: '/* a\nb */' });
  });

  it('records comments in source order, including trailing ones', () => {
    const result = lex('// first\nlet a = 1 // second\n');
    expect(result.comments.map((comment) => comment.text)).toEqual(['// first', '// second']);
  });

  it('does not treat text inside a string as a comment', () => {
    const result = lex('let s = "// not a comment"\n');
    expect(result.comments).toEqual([]);
  });

  it('keeps the token stream unchanged', () => {
    const withComments = lex('// c\nfn main() {}\n').tokens.map((token) => token.kind);
    const without = lex('// c\nfn main() {}\n', false).tokens.map((token) => token.kind);
    expect(withComments).toEqual(without);
  });

  it('does not record an unterminated block comment as a comment', () => {
    const result = lex('/* never closed\n');
    expect(result.comments).toEqual([]);
    expect(result.hasErrors).toBe(true);
  });
});
