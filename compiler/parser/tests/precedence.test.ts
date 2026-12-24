/**
 * Operator precedence and associativity (specification/SYNTAX.md 2.5).
 *
 * These assertions compare tree shape, not source text: `expression` renders the parsed tree with
 * explicit parentheses, so the grouping is visible in the failure message.
 */

import { describe, expect, it } from 'vitest';

import { expression, parseInFunction } from './helpers.js';

describe('precedence', () => {
  it('binds * / % tighter than + -', () => {
    expect(expression('1 + 2 * 3')).toBe('(1 + (2 * 3))');
    expect(expression('2 * 3 + 4 * 5')).toBe('((2 * 3) + (4 * 5))');
    expect(expression('1 + 2 * 3 - 4 / 2 % 3')).toBe('((1 + (2 * 3)) - ((4 / 2) % 3))');
  });

  it('lets parentheses override precedence', () => {
    expect(expression('(1 + 2) * 3')).toBe('((1 + 2) * 3)');
    expect(expression('((1))')).toBe('1');
  });

  it('binds additive tighter than range', () => {
    expect(expression('1 + 2 .. 3 + 4')).toBe('((1 + 2) .. (3 + 4))');
    expect(expression('0..10')).toBe('(0 .. 10)');
    expect(expression('1 ..= 10')).toBe('(1 ..= 10)');
  });

  it('binds range tighter than comparison', () => {
    expect(expression('0 .. 9 < 10')).toBe('((0 .. 9) < 10)');
  });

  it('binds comparison tighter than equality', () => {
    expect(expression('1 < 2 == true')).toBe('((1 < 2) == true)');
  });

  it('binds equality tighter than && and && tighter than ||', () => {
    expect(expression('a == b && c != d')).toBe('((a == b) && (c != d))');
    expect(expression('a || b && c')).toBe('(a || (b && c))');
    expect(expression('a && b || c')).toBe('((a && b) || c)');
    expect(expression('a || b || c')).toBe('((a || b) || c)');
  });

  it('binds unary tighter than every binary operator', () => {
    expect(expression('-a * b')).toBe('((-a) * b)');
    expect(expression('!a && b')).toBe('((!a) && b)');
    expect(expression('- -a')).toBe('(-(-a))');
    expect(expression('!a == b')).toBe('((!a) == b)');
  });

  it('binds postfix tighter than unary', () => {
    expect(expression('-f(x)')).toBe('(-f(x))');
    expect(expression('-a.b')).toBe('(-a.b)');
  });

  it('binds assignment looser than everything else', () => {
    expect(expression('a = 1 + 2')).toBe('(a = (1 + 2))');
    expect(expression('a = b = c')).toBe('(a = (b = c))');
    expect(expression('a += 1 + 2')).toBe('(a += (1 + 2))');
  });
});

describe('associativity', () => {
  it('makes + - * / % left associative', () => {
    expect(expression('1 - 2 - 3')).toBe('((1 - 2) - 3)');
    expect(expression('1 + 2 + 3')).toBe('((1 + 2) + 3)');
    expect(expression('8 / 4 / 2')).toBe('((8 / 4) / 2)');
    expect(expression('8 % 4 % 2')).toBe('((8 % 4) % 2)');
  });

  it('makes assignment right associative', () => {
    expect(expression('a = b = c = d')).toBe('(a = (b = (c = d)))');
  });

  it('rejects chained equality, comparison and range as non-associative', () => {
    const comparison = parseInFunction('  let ok = 1 < 2 < 3');
    expect(comparison.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['VSC2002']);
    // The second operator is the reported one, not the first.
    expect(comparison.diagnostics[0]?.span.start.column).toBe(18);

    expect(parseInFunction('  let ok = a == b == c').diagnostics.map((d) => d.code)).toEqual([
      'VSC2002',
    ]);
    expect(parseInFunction('  let ok = a..b..c').diagnostics.map((d) => d.code)).toEqual([
      'VSC2002',
    ]);
  });

  it('still parses the chained expression so the rest of the statement is consumed', () => {
    const result = parseInFunction('  let ok = 1 < 2 < 3\n  let next = 4');
    expect(result.program.declarations[0]?.kind).toBe('FunctionDeclaration');
    const body = result.program.declarations[0];
    if (body?.kind === 'FunctionDeclaration') {
      expect(body.body.statements).toHaveLength(2);
    }
  });
});

describe('nested expressions', () => {
  it('parses deeply nested calls, indexing and members', () => {
    expect(expression('a.b(c).d[0](e)')).toBe('a.b(c).d[0](e)');
    expect(expression('f(g(h(1 + 2)))')).toBe('f(g(h((1 + 2))))');
  });

  it('parses nested collection literals', () => {
    expect(expression('[[1, 2], [3]]')).toBe('[[1, 2], [3]]');
    expect(expression('Map { "a": [1], "b": Map { "c": 2 } }')).toBe(
      'Map {"a": [1], "b": Map {"c": 2}}',
    );
    expect(expression('Point { x: 1, y: Point { x: 2, y: 3 } }')).toBe(
      'Point {x: 1, y: Point {x: 2, y: 3}}',
    );
  });

  it('keeps negation and calls distinct', () => {
    expect(expression('-a + -b')).toBe('((-a) + (-b))');
    expect(expression('f(-1, -2)')).toBe('f((-1), (-2))');
  });
});
