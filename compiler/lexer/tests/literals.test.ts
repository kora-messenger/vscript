/** Integer, float and string literals, and every literal error condition. */

import { describe, expect, it } from 'vitest';

import { TokenKind } from '../src/tokens.js';
import { codes, kinds, lex, literalValues } from './helpers.js';

describe('integer literals', () => {
  it('lexes decimal integers', () => {
    expect(literalValues('0 7 42 1234567890')).toEqual([0n, 7n, 42n, 1234567890n]);
  });

  it('lexes hexadecimal, binary and octal integers', () => {
    expect(literalValues('0xFF 0Xff 0b1010 0B11 0o755 0O7')).toEqual([
      255n,
      255n,
      10n,
      3n,
      493n,
      7n,
    ]);
  });

  it('accepts underscores between digits', () => {
    expect(literalValues('1_000_000 0xFF_FF 0b1010_0101 0o7_5_5')).toEqual([
      1000000n,
      65535n,
      165n,
      493n,
    ]);
  });

  it('accepts the largest and smallest-magnitude boundary values', () => {
    expect(codes('9223372036854775807')).toEqual([]);
    expect(literalValues('9223372036854775807')).toEqual([9223372036854775807n]);
  });

  it('rejects a value larger than Int with VSC1004', () => {
    expect(codes('9223372036854775808')).toEqual(['VSC1004']);
    expect(lex('9223372036854775808').tokens[0]?.kind).toBe(TokenKind.Error);
  });

  it('rejects leading zeros with VSC1003', () => {
    expect(codes('007')).toEqual(['VSC1003']);
    expect(codes('00')).toEqual(['VSC1003']);
    expect(codes('0')).toEqual([]);
  });

  it('rejects misplaced underscores with VSC1003', () => {
    expect(codes('1__0')).toEqual(['VSC1003']);
    expect(codes('10_')).toEqual(['VSC1003']);
  });

  it('rejects an empty base prefix with VSC1002', () => {
    expect(codes('0x')).toEqual(['VSC1002']);
    expect(codes('0b')).toEqual(['VSC1002']);
    expect(codes('0o')).toEqual(['VSC1002']);
  });

  it('rejects a digit invalid for the base with VSC1012', () => {
    expect(codes('0b1021')).toEqual(['VSC1012']);
    expect(codes('0o78')).toEqual(['VSC1012']);
  });

  it('rejects letters directly after a number with VSC1003', () => {
    expect(codes('123abc')).toEqual(['VSC1003']);
  });
});

describe('float literals', () => {
  it('lexes floats and exponents', () => {
    expect(literalValues('1.5 0.0 3.14159 1.0e10 2.5E-3 1e10 1_000.25')).toEqual([
      1.5, 0.0, 3.14159, 1e10, 0.0025, 1e10, 1000.25,
    ]);
  });

  it('distinguishes floats from integers', () => {
    expect(kinds('1')[0]).toBe(TokenKind.IntLiteral);
    expect(kinds('1.0')[0]).toBe(TokenKind.FloatLiteral);
    expect(kinds('1e10')[0]).toBe(TokenKind.FloatLiteral);
  });

  it('rejects a leading dot with VSC1006', () => {
    expect(codes('.5')).toEqual(['VSC1006']);
    expect(lex('.5').tokens[0]?.kind).toBe(TokenKind.Error);
  });

  it('rejects a second decimal point with VSC1006', () => {
    expect(codes('1.2.3')).toEqual(['VSC1006']);
  });

  it('rejects an empty exponent with VSC1006', () => {
    expect(codes('1e')).toEqual(['VSC1006']);
    expect(codes('1.0e')).toEqual(['VSC1006']);
    expect(codes('1.0e+')).toEqual(['VSC1006']);
  });
});

describe('string literals', () => {
  it('lexes plain strings', () => {
    expect(literalValues('"hello" ""')).toEqual(['hello', '']);
  });

  it('processes every escape sequence', () => {
    expect(literalValues('"a\\nb\\tc\\rd\\0e\\\\f\\"g"')).toEqual(['a\nb\tc\rd\0e\\f"g']);
  });

  it('processes unicode escapes', () => {
    expect(literalValues('"\\u{41}"')).toEqual(['A']);
    expect(literalValues('"\\u{2192}"')).toEqual(['→']);
    expect(literalValues('"\\u{1F600}"')).toEqual(['😀']);
    expect(literalValues('"\\u{10FFFF}"')).toEqual([String.fromCodePoint(0x10ffff)]);
  });

  it('rejects unknown escapes with VSC1008', () => {
    expect(codes('"\\q"')).toEqual(['VSC1008']);
    expect(codes('"\\x41"')).toEqual(['VSC1008']);
  });

  it('rejects malformed unicode escapes with VSC1008', () => {
    expect(codes('"\\u41"')).toEqual(['VSC1008']);
    expect(codes('"\\u{}"')).toEqual(['VSC1008']);
    expect(codes('"\\u{1234567}"')).toEqual(['VSC1008']);
    expect(codes('"\\u{D800}"')).toEqual(['VSC1008']);
    expect(codes('"\\u{110000}"')).toEqual(['VSC1008']);
  });

  it('rejects an unterminated string with VSC1005', () => {
    expect(codes('"abc')).toEqual(['VSC1005']);
    // Two unterminated strings on two lines are two separate errors, not one.
    expect(codes('"abc\ndef"')).toEqual(['VSC1005', 'VSC1005']);
    expect(lex('"abc').tokens[0]?.kind).toBe(TokenKind.Error);
  });

  it('rejects single quotes with VSC1010 and says what to do', () => {
    const result = lex("'a'");
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['VSC1010']);
    expect(result.diagnostics[0]?.message).toContain('double quotes');
    expect(result.tokens[0]?.kind).toBe(TokenKind.Error);
  });

  it('does not interpolate or give $ special meaning inside strings', () => {
    expect(codes('"cost: $5"')).toEqual([]);
    expect(literalValues('"a\\{b}"'.replace('\\{', '{'))).toEqual(['a{b}']);
  });
});
