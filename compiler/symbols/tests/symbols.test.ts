/** Scope chains, duplicate detection and per-binding visibility. */

import { describe, expect, it } from 'vitest';

import { SourceFile } from '@vscript/lexer';
import {
  Scope,
  SymbolKind,
  SymbolTable,
  isTypeSymbol,
  isValueSymbol,
  type Symbol,
} from '../src/index.js';

const source = new SourceFile('test.vs', 'fn main() {}\n');

function symbol(table: SymbolTable, name: string, kind: SymbolKind, visibleFrom = 0): Symbol {
  return table.createSymbol({
    name,
    kind,
    span: source.span(0, 2),
    moduleId: 'test',
    isExported: false,
    visibleFrom,
  });
}

describe('scopes', () => {
  it('finds names through the chain and reports the nearest one', () => {
    const table = new SymbolTable();
    const outer = table.createScope('module', undefined, source.span(0, 0), 'test');
    const inner = table.createScope('block', outer, source.span(0, 0), 'test');
    const outerX = symbol(table, 'x', SymbolKind.Variable);
    const innerX = symbol(table, 'x', SymbolKind.Variable);
    outer.define(outerX);
    inner.define(innerX);

    expect(inner.get('x')).toBe(innerX);
    expect(inner.lookup('x')?.symbol).toBe(innerX);
    expect(outer.lookup('x')?.symbol).toBe(outerX);
    expect(inner.lookup('missing')).toBeUndefined();
  });

  it('refuses a second declaration of one name in one scope', () => {
    const table = new SymbolTable();
    const scope = table.createScope('module', undefined, undefined, 'test');
    const first = symbol(table, 'x', SymbolKind.Variable);
    const second = symbol(table, 'x', SymbolKind.Variable);
    expect(scope.define(first)).toBeUndefined();
    expect(scope.define(second)).toBe(first);
    expect(scope.size).toBe(1);
  });

  it('reports a binding that exists but is not visible yet', () => {
    const table = new SymbolTable();
    const scope = table.createScope('module', undefined, undefined, 'test');
    scope.define(symbol(table, 'later', SymbolKind.Function, 100));
    expect(scope.lookupAt('later', 50)).toMatchObject({ visible: false });
    expect(scope.lookupAt('later', 100)).toMatchObject({ visible: true });
  });

  it('lets one symbol be bound twice with different visibility', () => {
    const table = new SymbolTable();
    const moduleScope = table.createScope('module', undefined, undefined, 'test');
    const fnScope = table.createScope('function', moduleScope, undefined, 'test');
    const fn = symbol(table, 'recurse', SymbolKind.Function, 100);
    moduleScope.define(fn);
    fnScope.define(fn, 0);

    expect(moduleScope.lookupAt('recurse', 10)).toMatchObject({ visible: false });
    expect(fnScope.lookupAt('recurse', 10)).toMatchObject({ visible: true });
  });

  it('classifies symbol kinds', () => {
    expect(isTypeSymbol(SymbolKind.Struct)).toBe(true);
    expect(isTypeSymbol(SymbolKind.BuiltinType)).toBe(true);
    expect(isTypeSymbol(SymbolKind.Variable)).toBe(false);
    expect(isValueSymbol(SymbolKind.Function)).toBe(true);
    expect(isValueSymbol(SymbolKind.Import)).toBe(false);
  });

  it('gives every symbol and scope a stable id', () => {
    const table = new SymbolTable();
    const a = symbol(table, 'a', SymbolKind.Variable);
    const b = symbol(table, 'b', SymbolKind.Variable);
    expect(b.id).toBe(a.id + 1);
    expect(table.get(a.id)).toBe(a);
    const scopeA = table.createScope('module', undefined, undefined, 'test');
    const scopeB: Scope = table.createScope('module', undefined, undefined, 'test');
    expect(scopeB.id).toBe(scopeA.id + 1);
  });
});
