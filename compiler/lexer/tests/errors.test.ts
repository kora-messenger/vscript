/** Error reporting, recovery, and the guarantee that no bad token is silently accepted. */

import { describe, expect, it } from 'vitest';

import { formatDiagnostic, sortDiagnostics } from '../src/diagnostics.js';
import { SourceFile } from '../src/source.js';
import { tokenize } from '../src/lexer.js';
import { TokenKind } from '../src/tokens.js';
import { lex } from './helpers.js';

describe('error reporting', () => {
  it('reports several independent errors in one run', () => {
    const result = lex("let a = $1\nlet b = 'x'\nlet c = 0x");
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'VSC1009',
      'VSC1010',
      'VSC1002',
    ]);
  });

  it('recovers and keeps lexing after an error', () => {
    const result = lex('let a = $ \nlet b = 2');
    expect(result.diagnostics).toHaveLength(1);
    const identifiers = result.tokens.filter((token) => token.kind === TokenKind.Identifier);
    expect(identifiers.map((token) => token.lexeme)).toEqual(['a', 'b']);
  });

  it('never emits an Error token without a diagnostic', () => {
    const inputs = [
      '$',
      "'a'",
      '.5',
      '0x',
      '0b1021',
      '1__0',
      '007',
      '"abc',
      'café',
      '1.2.3',
      '123abc',
    ];
    for (const input of inputs) {
      const result = lex(input);
      const errorTokens = result.tokens.filter((token) => token.kind === TokenKind.Error);
      if (errorTokens.length > 0) {
        expect(result.diagnostics.length, `input ${input}`).toBeGreaterThan(0);
      }
    }
  });

  it('marks the result as failed when any error is present', () => {
    expect(lex('1').hasErrors).toBe(false);
    expect(lex('$').hasErrors).toBe(true);
  });

  it('caps the number of recorded diagnostics but still finishes lexing', () => {
    const text = '$'.repeat(50);
    const result = tokenize(new SourceFile('test.vs', text), { maxDiagnostics: 5 });
    expect(result.diagnostics).toHaveLength(5);
    expect(result.tokens.at(-1)?.kind).toBe(TokenKind.Eof);
  });

  it('sorts diagnostics by position', () => {
    const result = lex("$ 'x'");
    const sorted = sortDiagnostics(result.diagnostics);
    expect(sorted.map((diagnostic) => diagnostic.span.start.offset)).toEqual([0, 2]);
  });

  it('formats a diagnostic with path, line, column, code and a caret', () => {
    const source = new SourceFile('example.vs', 'let n = 1__0');
    const result = tokenize(source);
    const formatted = formatDiagnostic(result.diagnostics[0]!, source);
    expect(formatted).toContain('example.vs:1:11: error[VSC1003]');
    expect(formatted).toContain('let n = 1__0');
    expect(formatted).toContain('^');
  });

  it('reports an unexpected control character by name', () => {
    const result = lex('a \u0007 b');
    expect(result.diagnostics[0]?.code).toBe('VSC1009');
    expect(result.diagnostics[0]?.message).toContain('\\u{7}');
  });

  it('always ends the stream with exactly one EOF token', () => {
    for (const input of ['', ' ', '1', '$', '"a', '/*', 'let']) {
      const tokens = lex(input).tokens;
      expect(tokens.at(-1)?.kind, `input ${JSON.stringify(input)}`).toBe(TokenKind.Eof);
      expect(tokens.filter((token) => token.kind === TokenKind.Eof)).toHaveLength(1);
    }
  });
});
