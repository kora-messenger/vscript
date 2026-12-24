/** Source positions, line and column tracking, encodings and line endings. */

import { describe, expect, it } from 'vitest';

import { SourceFile } from '../src/source.js';
import { lex } from './helpers.js';

describe('positions', () => {
  it('reports 1-based line and column', () => {
    const tokens = lex('let x = 1\nlet y = 2').tokens;
    expect(tokens[0]?.span.start).toMatchObject({ line: 1, column: 1, offset: 0 });
    expect(tokens[5]?.kind).toBe('KwLet');
    expect(tokens[5]?.span.start).toMatchObject({ line: 2, column: 1 });
    expect(tokens[6]?.lexeme).toBe('y');
    expect(tokens[6]?.span.start).toMatchObject({ line: 2, column: 5 });
  });

  it('handles CRLF as a single line break', () => {
    const tokens = lex('a\r\nb').tokens;
    expect(tokens[1]?.kind).toBe('Newline');
    expect(tokens[2]?.span.start).toMatchObject({ line: 2, column: 1 });
  });

  it('handles a lone CR as a line break', () => {
    const tokens = lex('a\rb').tokens;
    expect(tokens[2]?.span.start).toMatchObject({ line: 2, column: 1 });
  });

  it('handles LF', () => {
    const tokens = lex('a\nb').tokens;
    expect(tokens[2]?.span.start).toMatchObject({ line: 2, column: 1 });
  });

  it('counts columns in Unicode scalar values, not UTF-16 code units', () => {
    // "😀" is 3 scalar values (quote, emoji, quote) but 4 UTF-16 code units.
    const tokens = lex('"😀" x').tokens;
    expect(tokens[0]?.kind).toBe('StringLiteral');
    expect(tokens[0]?.value).toBe('😀');
    expect(tokens[1]?.span.start).toMatchObject({ line: 1, column: 5 });
  });

  it('strips a leading byte order mark', () => {
    const tokens = lex('\uFEFFa').tokens;
    expect(tokens[0]?.lexeme).toBe('a');
    expect(tokens[0]?.span.start).toMatchObject({ line: 1, column: 1, offset: 0 });
  });

  it('keeps spans half-open and consistent with the lexeme', () => {
    const source = new SourceFile('test.vs', 'let value = 42');
    const token = lex('let value = 42').tokens[1];
    expect(token?.lexeme).toBe('value');
    expect(token?.span.end.offset).toBe((token?.span.start.offset ?? 0) + 'value'.length);
    expect(source.text.slice(token?.span.start.offset, token?.span.end.offset)).toBe('value');
  });

  it('reports the line text without its terminator', () => {
    const source = new SourceFile('test.vs', 'one\r\ntwo\nthree');
    expect(source.lineText(1)).toBe('one');
    expect(source.lineText(2)).toBe('two');
    expect(source.lineText(3)).toBe('three');
    expect(source.lineText(99)).toBe('');
    expect(source.lineCount).toBe(3);
  });

  it('rejects invalid UTF-8 instead of substituting replacement characters', () => {
    const invalid = new Uint8Array([0x66, 0x6e, 0x20, 0xff, 0xfe, 0x00]);
    expect(() => SourceFile.fromBytes('bad.vs', invalid)).toThrow(/not valid UTF-8/);
  });

  it('decodes valid UTF-8 including multi-byte characters', () => {
    const bytes = new TextEncoder().encode('let arrow = "→"');
    const source = SourceFile.fromBytes('ok.vs', bytes);
    expect(lex(source.text).diagnostics).toEqual([]);
    expect(source.text).toContain('→');
  });
});
