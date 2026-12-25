/** Local name resolution: scopes, shadowing, duplicates, visibility and self. */

import { describe, expect, it } from 'vitest';

import {
  analyzeFiles,
  boundSymbols,
  errorCodes,
  main,
  symbolsNamed,
  warningCodes,
} from './helpers.js';

describe('local references', () => {
  it('resolves a variable and links the use to its declaration', () => {
    const result = analyzeFiles({
      'main.vs': main('  let x = 1\n  println(String(x))\n'),
    });
    expect(errorCodes(result)).toEqual([]);
    const uses = result.modules[0]?.references.filter((reference) => reference.name === 'x') ?? [];
    expect(uses).toHaveLength(1);
    const declaration = symbolsNamed(result, 'x')[0];
    expect(declaration?.kind).toBe('Variable');
    expect(uses[0]?.symbolId).toBe(declaration?.id);
  });

  it('resolves prelude names', () => {
    const result = analyzeFiles({ 'main.vs': main('  println(String(1))\n') });
    expect(errorCodes(result)).toEqual([]);
    expect(symbolsNamed(result, 'println')[0]?.kind).toBe('BuiltinFunction');
    expect(symbolsNamed(result, 'String')[0]?.kind).toBe('BuiltinType');
  });

  it('reports an undeclared name', () => {
    const result = analyzeFiles({ 'main.vs': main('  println(missing)\n') });
    expect(errorCodes(result)).toEqual(['VSC3006']);
    expect(result.diagnostics[0]?.message).toContain("'missing' is not declared");
  });

  it('resolves function parameters', () => {
    const result = analyzeFiles({
      'main.vs':
        'fn double(n: Int) -> Int {\n  return n * 2\n}\n' + main('  println(String(double(2)))\n'),
    });
    expect(errorCodes(result)).toEqual([]);
    expect(symbolsNamed(result, 'n')[0]?.kind).toBe('Parameter');
  });

  it('resolves constants', () => {
    const result = analyzeFiles({
      'main.vs': 'const LIMIT: Int = 10\n' + main('  println(String(LIMIT))\n'),
    });
    expect(errorCodes(result)).toEqual([]);
    expect(symbolsNamed(result, 'LIMIT')[0]?.kind).toBe('Constant');
  });
});

describe('scopes and shadowing', () => {
  it('allows shadowing in a nested block', () => {
    const result = analyzeFiles({
      'main.vs': main('  let x = 1\n  {\n    let x = 2\n    println(String(x))\n  }\n'),
    });
    expect(errorCodes(result)).toEqual([]);
    expect(symbolsNamed(result, 'x')).toHaveLength(2);
  });

  it('rejects a duplicate in one scope', () => {
    const result = analyzeFiles({ 'main.vs': main('  let x = 1\n  let x = 2\n') });
    expect(errorCodes(result)).toEqual(['VSC3005']);
    expect(result.diagnostics[0]?.message).toContain('already declared');
  });

  it('rejects a use before the declaration completes', () => {
    const result = analyzeFiles({
      'main.vs': main('  println(String(later))\n  let later = 1\n'),
    });
    expect(errorCodes(result)).toEqual(['VSC3006']);
    expect(result.diagnostics[0]?.message).toContain('before its declaration completes');
  });

  it('keeps a loop binding inside the loop', () => {
    const result = analyzeFiles({
      'main.vs': main('  for i in 0..3 {\n    println(String(i))\n  }\n'),
    });
    expect(errorCodes(result)).toEqual([]);
    expect(symbolsNamed(result, 'i')[0]?.kind).toBe('Variable');
  });

  it('reports a loop binding used after the loop', () => {
    const result = analyzeFiles({
      'main.vs': main('  for i in 0..3 {\n    println(String(i))\n  }\n  println(String(i))\n'),
    });
    expect(errorCodes(result)).toEqual(['VSC3006']);
  });

  it('scopes a catch parameter to the catch block', () => {
    const result = analyzeFiles({
      'main.vs': main(
        '  try {\n    println("a")\n  } catch (e: Error) {\n    println(e.message)\n  }\n',
      ),
    });
    expect(errorCodes(result)).toEqual([]);
    expect(symbolsNamed(result, 'e')[0]?.kind).toBe('Variable');
  });
});

describe('functions', () => {
  it('allows direct recursion', () => {
    const result = analyzeFiles({
      'main.vs':
        'fn fact(n: Int) -> Int {\n  if n <= 1 {\n    return 1\n  }\n  return n * fact(n - 1)\n}\n' +
        main('  println(String(fact(5)))\n'),
    });
    expect(errorCodes(result)).toEqual([]);
  });

  it('reports mutual recursion, which 0.1 does not allow', () => {
    const result = analyzeFiles({
      'main.vs':
        'fn even(n: Int) -> Bool {\n  return odd(n - 1)\n}\n\nfn odd(n: Int) -> Bool {\n  return even(n - 1)\n}\n' +
        main('  println(String(even(2)))\n'),
    });
    expect(errorCodes(result)).toEqual(['VSC3006']);
  });

  it('binds a function value used without a call', () => {
    const result = analyzeFiles({
      'main.vs':
        'fn square(n: Int) -> Int {\n  return n * n\n}\n' +
        main('  let f = square\n  println(String(f(3)))\n'),
    });
    expect(errorCodes(result)).toEqual([]);
  });
});

describe('types, structs and enums', () => {
  it('resolves type annotations, struct literals and enum members', () => {
    const result = analyzeFiles({
      'main.vs':
        'struct Point {\n  x: Int\n  y: Int\n}\n\nenum Direction {\n  North,\n  South,\n}\n' +
        main(
          '  let p: Point = Point { x: 1, y: 2 }\n  let d = Direction.North\n  println(String(p.x))\n',
        ),
    });
    expect(errorCodes(result)).toEqual([]);
    expect(symbolsNamed(result, 'Point')[0]?.kind).toBe('Struct');
    expect(symbolsNamed(result, 'North')[0]?.kind).toBe('EnumMember');
    const bound = boundSymbols(result).map((symbol) => symbol.name);
    expect(bound).toContain('Direction');
    expect(bound).toContain('North');
  });

  it('allows a struct to refer to its own type', () => {
    const result = analyzeFiles({
      'main.vs': 'struct Node {\n  next: Node?\n}\n' + main(''),
    });
    expect(errorCodes(result)).toEqual([]);
  });

  it('binds self inside a method and rejects it outside', () => {
    const withSelf = analyzeFiles({
      'main.vs':
        'struct Counter {\n  value: Int\n  fn bump() {\n    self.value += 1\n  }\n}\n' + main(''),
    });
    expect(errorCodes(withSelf)).toEqual([]);
    expect(symbolsNamed(withSelf, 'self')[0]?.kind).toBe('Self');

    const withoutSelf = analyzeFiles({ 'main.vs': main('  self.value = 1\n') });
    expect(errorCodes(withoutSelf)).toEqual(['VSC3006']);
  });

  it('reports an unknown type', () => {
    const result = analyzeFiles({ 'main.vs': main('  let x: Missing = nil\n') });
    expect(errorCodes(result)).toEqual(['VSC3006']);
    expect(result.diagnostics[0]?.message).toContain('unknown type');
  });

  it('reports a value used where a type is expected', () => {
    const result = analyzeFiles({ 'main.vs': main('  let n = 1\n  let x: n = nil\n') });
    expect(errorCodes(result)).toEqual(['VSC3006']);
  });

  it('reports a field and a method sharing a name', () => {
    const result = analyzeFiles({
      'main.vs':
        'struct S {\n  value: Int\n  fn value() -> Int {\n    return 1\n  }\n}\n' + main(''),
    });
    expect(errorCodes(result)).toEqual(['VSC3005']);
  });

  it('warns when a declaration shadows a prelude type', () => {
    const result = analyzeFiles({ 'main.vs': main('  let String = 1\n') });
    expect(warningCodes(result)).toEqual(['VSC3101']);
  });
});

describe('determinism', () => {
  it('produces the same diagnostics and symbol ids on every run', () => {
    const source = main('  let x = 1\n  println(String(y))\n');
    const first = analyzeFiles({ 'main.vs': source });
    const second = analyzeFiles({ 'main.vs': source });
    expect(second.diagnostics.map((d) => `${d.code}@${d.span.start.offset}`)).toEqual(
      first.diagnostics.map((d) => `${d.code}@${d.span.start.offset}`),
    );
    expect(second.symbols.all().map((s) => `${s.id}:${s.name}`)).toEqual(
      first.symbols.all().map((s) => `${s.id}:${s.name}`),
    );
  });
});
