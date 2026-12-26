/** Specifier validation, resolution, ordering and cycle detection (MODULES.md). */

import { describe, expect, it } from 'vitest';

import {
  buildModuleGraph,
  createCompositeFileSystem,
  createMemoryFileSystem,
  validateSpecifier,
} from '../src/index.js';

const main = (body: string): string => `fn main() {\n${body}}\n`;

function codes(files: Record<string, string>, entry = 'main.vs'): string[] {
  const graph = buildModuleGraph(entry, createMemoryFileSystem(files));
  return graph.diagnostics.filter((d) => d.severity === 'error').map((d) => d.code);
}

describe('specifier validation', () => {
  it('accepts well formed specifiers', () => {
    for (const specifier of ['geometry', 'std/math', 'a/b/c', 'shapes2', 'a-b_c']) {
      expect(validateSpecifier(specifier), specifier).toBeUndefined();
    }
  });

  it('rejects malformed specifiers with a reason', () => {
    for (const specifier of [
      '',
      '..',
      '../x',
      'a/../b',
      '/abs',
      'a//b',
      'a\\b',
      'x.vs',
      'C:drive',
      './a',
    ]) {
      expect(validateSpecifier(specifier), specifier).toBeDefined();
    }
  });
});

describe('module graph', () => {
  it('links an import to its target module and reports dependency order', () => {
    const graph = buildModuleGraph(
      'main.vs',
      createMemoryFileSystem({
        'main.vs': 'import "shapes" as shapes\n' + main(''),
        'shapes.vs': 'export fn origin() -> Int {\n  return 0\n}\n',
      }),
    );
    expect(graph.hasErrors).toBe(false);
    expect(graph.entryId).toBe('main');
    expect(graph.order).toEqual(['shapes', 'main']);
    expect(graph.modules.get('main')?.imports[0]?.targetId).toBe('shapes');
  });

  it('resolves nested specifiers relative to the importing module', () => {
    const graph = buildModuleGraph(
      'app/main.vs',
      createMemoryFileSystem({
        'app/main.vs': 'import "util/text" as text\n' + main(''),
        'app/util/text.vs': 'export fn trim(s: String) -> String {\n  return s\n}\n',
      }),
    );
    expect(graph.hasErrors).toBe(false);
    expect([...graph.modules.keys()].sort()).toEqual(['main', 'util/text']);
    expect(graph.order[0]).toBe('util/text');
  });

  it('reports a module that does not resolve', () => {
    expect(codes({ 'main.vs': 'import "nowhere" as nowhere\n' + main('') })).toEqual(['VSC4003']);
  });

  it('resolves a standard library module through the standard-library root', () => {
    const graph = buildModuleGraph(
      'main.vs',
      createCompositeFileSystem(
        createMemoryFileSystem({ 'main.vs': 'import "std/math" as math\n' + main('') }),
        createMemoryFileSystem({ 'std/math.vs': 'export fn half(x: Int) -> Int { return x }\n' }),
      ),
    );
    expect(graph.diagnostics).toEqual([]);
    expect([...graph.modules.keys()].sort()).toEqual(['main', 'std/math']);
  });

  it('reports a standard library module that does not exist', () => {
    const graph = buildModuleGraph(
      'main.vs',
      createCompositeFileSystem(
        createMemoryFileSystem({ 'main.vs': 'import "std/quantum" as quantum\n' + main('') }),
        createMemoryFileSystem({ 'std/math.vs': 'export fn half(x: Int) -> Int { return x }\n' }),
      ),
    );
    expect(graph.diagnostics[0]?.code).toBe('VSC4003');
    expect(graph.diagnostics[0]?.message).toContain('does not exist');
  });

  it('reports a malformed specifier', () => {
    expect(codes({ 'main.vs': 'import "../outside" as outside\n' + main('') })).toEqual([
      'VSC4005',
    ]);
  });

  it('reports duplicate import aliases', () => {
    expect(
      codes({
        'main.vs': 'import "helper" as helper\nimport "helper" as helper\n' + main(''),
        'helper.vs': 'export fn one() -> Int {\n  return 1\n}\n',
      }),
    ).toEqual(['VSC4004']);
  });

  it('detects a self import', () => {
    const graph = buildModuleGraph(
      'main.vs',
      createMemoryFileSystem({ 'main.vs': 'import "main" as self\n' + main('') }),
    );
    expect(graph.diagnostics.map((d) => d.code)).toEqual(['VSC4002']);
  });

  it('detects a two module cycle and reports both imports', () => {
    const graph = buildModuleGraph(
      'a.vs',
      createMemoryFileSystem({
        'a.vs': 'import "b" as b\n' + main(''),
        'b.vs': 'import "a" as a\n' + main(''),
      }),
    );
    expect(graph.diagnostics.filter((d) => d.code === 'VSC4002')).toHaveLength(2);
  });

  it('detects a three module cycle', () => {
    const graph = buildModuleGraph(
      'a.vs',
      createMemoryFileSystem({
        'a.vs': 'import "b" as b\n' + main(''),
        'b.vs': 'import "c" as c\n' + main(''),
        'c.vs': 'import "a" as a\n' + main(''),
      }),
    );
    expect(graph.diagnostics.filter((d) => d.code === 'VSC4002').length).toBeGreaterThanOrEqual(3);
  });

  it('loads a shared dependency once', () => {
    const graph = buildModuleGraph(
      'main.vs',
      createMemoryFileSystem({
        'main.vs': 'import "a" as a\nimport "b" as b\n' + main(''),
        'a.vs': 'import "shared" as shared\n' + main(''),
        'b.vs': 'import "shared" as shared\n' + main(''),
        'shared.vs': 'export fn x() -> Int {\n  return 0\n}\n',
      }),
    );
    expect(graph.hasErrors).toBe(false);
    expect([...graph.modules.keys()]).toHaveLength(4);
    expect(graph.order.filter((id) => id === 'shared')).toHaveLength(1);
  });

  it('reports a missing entry module', () => {
    const graph = buildModuleGraph('nope.vs', createMemoryFileSystem({}));
    expect(graph.hasErrors).toBe(true);
    expect(graph.diagnostics[0]?.code).toBe('VSC4003');
  });

  it('is deterministic across runs', () => {
    const files = {
      'main.vs': 'import "b" as b\nimport "a" as a\n' + main(''),
      'a.vs': 'import "shared" as s\n' + main(''),
      'b.vs': 'import "shared" as s\n' + main(''),
      'shared.vs': 'export fn x() -> Int {\n  return 0\n}\n',
    };
    const first = buildModuleGraph('main.vs', createMemoryFileSystem(files));
    const second = buildModuleGraph('main.vs', createMemoryFileSystem(files));
    expect(second.order).toEqual(first.order);
    expect(second.diagnostics.map((d) => `${d.code}@${d.span.start.offset}`)).toEqual(
      first.diagnostics.map((d) => `${d.code}@${d.span.start.offset}`),
    );
  });

  it('keeps syntax diagnostics of every module in the graph', () => {
    const graph = buildModuleGraph(
      'main.vs',
      createMemoryFileSystem({
        'main.vs': 'import "broken" as broken\n' + main(''),
        'broken.vs': 'fn oops( {\n',
      }),
    );
    expect(graph.diagnostics.some((d) => d.code.startsWith('VSC2'))).toBe(true);
  });
});
