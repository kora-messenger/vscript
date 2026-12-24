/**
 * Robustness: the lexer must terminate on any input and must never throw.
 *
 * Malformed, truncated and adversarial input is normal in an editor, where a file is half-typed
 * most of the time. These tests exist to make that a guarantee rather than a hope.
 */

import { describe, expect, it } from 'vitest';

import { SourceFile } from '../src/source.js';
import { tokenize } from '../src/lexer.js';
import { TokenKind } from '../src/tokens.js';

const SAMPLE = `import "std/math" as math

/// A documented function.
export fn area(r: Float) -> Float {
  let pi = 3.14159
  return pi * r * r
}

struct Point {
  x: Int
  y: Int
}

fn main() -> Int {
  let values = [1, 2, 3]
  let m = Map { "a": 1 }
  for v in values {
    println(String(v))
  }
  let s = "tab\\there \\u{2192}"
  try {
    throw Error { message: "boom", code: 1 }
  } catch (e: Error) {
    eprintln(e.message)
  }
  return 0
}
`;

function expectWellFormed(text: string): void {
  const result = tokenize(new SourceFile('fuzz.vs', text));
  expect(result.tokens.at(-1)?.kind).toBe(TokenKind.Eof);
  expect(result.tokens.filter((token) => token.kind === TokenKind.Eof)).toHaveLength(1);
  expect(result.hasErrors).toBe(result.diagnostics.length > 0);
}

describe('robustness', () => {
  it('terminates on every truncation of a complete program', () => {
    for (let length = 0; length <= SAMPLE.length; length += 1) {
      expectWellFormed(SAMPLE.slice(0, length));
    }
  });

  it('terminates on every truncation of a CRLF program', () => {
    const text = SAMPLE.replaceAll('\n', '\r\n');
    for (let length = 0; length <= text.length; length += 1) {
      expectWellFormed(text.slice(0, length));
    }
  });

  it('terminates on adversarial small inputs', () => {
    const inputs = [
      '',
      ' ',
      '\u0000',
      '\uFEFF',
      '"',
      '""',
      '"\\',
      '"\\u',
      '"\\u{',
      '"\\u{41',
      "'",
      "''",
      '/*',
      '/*/',
      '/**/',
      '/',
      '//',
      '..',
      '...',
      '..=',
      '->',
      '-',
      '0x',
      '0b',
      '0o',
      '0.',
      '.0',
      '1e',
      '1e+',
      '1.0e',
      '9'.repeat(40),
      '_',
      '__',
      'é',
      '😀',
      'a😀b',
      '\r',
      '\r\r\n\n',
      ';',
      ';;;',
    ];
    for (const input of inputs) {
      expectWellFormed(input);
    }
  });

  it('terminates on deterministic pseudo-random input', () => {
    const pool = 'abc_09"\'\\/*+-<>=!&|.,;:(){}[]?\n\r\t é😀$#@`~^';
    let seed = 0x2f6e2b1;
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed;
    };
    for (let iteration = 0; iteration < 500; iteration += 1) {
      const length = next() % 40;
      let text = '';
      for (let i = 0; i < length; i += 1) {
        text += pool.charAt(next() % pool.length);
      }
      expectWellFormed(text);
    }
  });

  it('handles deep nesting without recursing', () => {
    const depth = 20000;
    expectWellFormed('('.repeat(depth) + '1' + ')'.repeat(depth));
    expectWellFormed('['.repeat(depth));
  });

  it('handles a large file', () => {
    const line = 'let value = compute(1, 2) + 3\n';
    expectWellFormed(line.repeat(5000));
  });
});
