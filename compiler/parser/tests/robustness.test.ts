/**
 * Robustness: the parser must terminate and must not throw on any input.
 *
 * An editor parses half-typed files constantly, so "no crash, no hang" is a requirement, not a
 * nicety.
 */

import { describe, expect, it } from 'vitest';

import { SourceFile } from '@vscript/lexer';
import { parse } from '@vscript/parser';

const SAMPLE = `import "geometry" as geo

/// A documented function.
export fn area(r: Float) -> Float {
  let pi = 3.14159
  return pi * r * r
}

struct Point {
  x: Int
  y: Int

  fn scaled(by: Int) -> Point {
    return Point { x: self.x * by, y: self.y * by }
  }
}

enum Direction {
  North,
  South,
}

fn main() -> Int {
  let values = [1, 2, 3]
  let counts = Map { "a": 1 }
  for v in values {
    if v > 1 {
      println(String(v))
    } else {
      continue
    }
  }
  let s = "tab\\there"
  try {
    throw Error { message: "boom", code: 1 }
  } catch (e: Error) {
    eprintln(e.message)
  }
  return 0
}
`;

function expectWellFormed(text: string): void {
  const result = parse(new SourceFile('fuzz.vs', text));
  expect(result.program.kind).toBe('Program');
  expect(result.hasErrors).toBe(result.diagnostics.length > 0);
}

describe('robustness', () => {
  it('parses the sample program cleanly', () => {
    const result = parse(new SourceFile('sample.vs', SAMPLE));
    expect(result.diagnostics).toEqual([]);
  });

  it('terminates on every truncation of the sample program', () => {
    for (let length = 0; length <= SAMPLE.length; length += 1) {
      expectWellFormed(SAMPLE.slice(0, length));
    }
  });

  it('terminates on adversarial fragments', () => {
    const fragments = [
      '',
      ' ',
      'fn',
      'fn main',
      'fn main(',
      'fn main()',
      'fn main() ->',
      'fn main() {',
      'struct',
      'struct S {',
      'enum E {',
      'const',
      'import',
      'import "x"',
      'import "x" as',
      'if',
      'if {',
      'while',
      'for',
      'for x',
      'for x in',
      'try',
      'try {',
      'try { } catch',
      'try { } catch (',
      'let',
      'let x',
      'let x =',
      'return',
      'throw',
      'break',
      'continue',
      '{',
      '}',
      '(',
      ')',
      '[',
      ']',
      'Map',
      'Map {',
      'a {',
      'a.b',
      'a.b(',
      'a[',
      '1 ? 2',
      'a = = b',
      'x: Int',
      'match',
      'export',
      'export fn',
      '/// doc',
    ];
    for (const fragment of fragments) {
      expectWellFormed(fragment);
    }
  });

  it('terminates on deterministic pseudo-random input', () => {
    const pool = 'fn main(){}[]<>:,.?=+-*/%!&|"\\ \n\r\tlet var if else while for in return 01abc_';
    let seed = 0x1234567;
    const next = (): number => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return seed;
    };
    for (let iteration = 0; iteration < 300; iteration += 1) {
      const length = next() % 60;
      let text = '';
      for (let i = 0; i < length; i += 1) {
        text += pool.charAt(next() % pool.length);
      }
      expectWellFormed(text);
    }
  });

  it('parses deeply nested blocks up to the limit without crashing', () => {
    // Two depth levels per block (statement plus block), so 100 blocks stays inside the limit.
    const depth = 100;
    const text = `fn main() {\n${'{\n'.repeat(depth)}${'}\n'.repeat(depth)}}\n`;
    expectWellFormed(text);
    expect(parse(new SourceFile('deep.vs', text)).diagnostics).toEqual([]);
  });

  it('reports a nesting limit instead of overflowing the stack', () => {
    const text = `fn main() {\n  let x = ${'['.repeat(5000)}1${']'.repeat(5000)}\n}\n`;
    const result = parse(new SourceFile('deep.vs', text));
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['VSC2011']);
  });

  it('parses a large program', () => {
    const body = '  let value = compute(1, 2) + 3\n';
    const text = `fn main() {\n${body.repeat(2000)}}\n`;
    const result = parse(new SourceFile('large.vs', text));
    expect(result.diagnostics).toEqual([]);
  });
});
