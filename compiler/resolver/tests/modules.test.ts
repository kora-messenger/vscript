/** Cross-module resolution: exports, visibility, qualified types and import failures. */

import { describe, expect, it } from 'vitest';

import { analyzeFiles, errorCodes, main, warningCodes } from './helpers.js';

const helper = 'export fn one() -> Int {\n  return 1\n}\n\nfn hidden() -> Int {\n  return 2\n}\n';

describe('imports', () => {
  it('resolves an exported function through the alias and links it to the other module', () => {
    const result = analyzeFiles({
      'main.vs': 'import "helper" as helper\n' + main('  println(String(helper.one()))\n'),
      'helper.vs': helper,
    });
    expect(errorCodes(result)).toEqual([]);
    const bound = [...result.bindings.values()].find((symbol) => symbol.name === 'one');
    expect(bound?.moduleId).toBe('helper');
    expect(bound?.isExported).toBe(true);
  });

  it('reports a private declaration reached through an alias', () => {
    const result = analyzeFiles({
      'main.vs': 'import "helper" as helper\n' + main('  println(String(helper.hidden()))\n'),
      'helper.vs': helper,
    });
    expect(errorCodes(result)).toEqual(['VSC4001']);
    expect(result.diagnostics[0]?.message).toContain('private');
  });

  it('reports a name the module does not declare', () => {
    const result = analyzeFiles({
      'main.vs': 'import "helper" as helper\n' + main('  println(String(helper.nope()))\n'),
      'helper.vs': helper,
    });
    expect(errorCodes(result)).toEqual(['VSC4006']);
  });

  it('reports a module alias used as a value', () => {
    const result = analyzeFiles({
      'main.vs': 'import "helper" as helper\n' + main('  let m = helper\n'),
      'helper.vs': helper,
    });
    expect(errorCodes(result)).toEqual(['VSC4007']);
  });

  it('warns about an import that is never used', () => {
    const result = analyzeFiles({
      'main.vs': 'import "helper" as helper\n' + main('  println("hi")\n'),
      'helper.vs': helper,
    });
    expect(errorCodes(result)).toEqual([]);
    expect(warningCodes(result)).toEqual(['VSC3103']);
  });

  it('resolves a qualified type name and a qualified struct literal', () => {
    const result = analyzeFiles({
      'main.vs':
        'import "shapes" as shapes\n' +
        main('  let p: shapes.Point = shapes.Point { x: 1, y: 2 }\n  println(String(p.x))\n'),
      'shapes.vs': 'export struct Point {\n  x: Int\n  y: Int\n}\n',
    });
    expect(errorCodes(result)).toEqual([]);
    const bound = [...result.bindings.values()].filter((symbol) => symbol.name === 'Point');
    expect(bound.length).toBeGreaterThanOrEqual(2);
    expect(bound.every((symbol) => symbol.moduleId === 'shapes')).toBe(true);
  });

  it('rejects a qualified name whose prefix is not an import', () => {
    const result = analyzeFiles({
      'main.vs': main('  let p: shapes.Point = nil\n'),
    });
    expect(errorCodes(result)).toEqual(['VSC3006']);
  });

  it('reports a module that does not exist without crashing', () => {
    const result = analyzeFiles({
      'main.vs': 'import "nowhere" as nowhere\n' + main('  println(String(nowhere.one()))\n'),
    });
    expect(errorCodes(result)).toEqual(['VSC4003']);
  });

  it('reports an import cycle once per participating import', () => {
    const result = analyzeFiles({
      'main.vs': 'import "a" as a\n' + main('  println(String(a.ping()))\n'),
      'a.vs': 'import "b" as b\n\nexport fn ping() -> Int {\n  return 1\n}\n',
      'b.vs': 'import "a" as a\n\nexport fn pong() -> Int {\n  return 2\n}\n',
    });
    expect(errorCodes(result).filter((code) => code === 'VSC4002')).toHaveLength(2);
  });

  it('collects errors from several modules in one project', () => {
    const result = analyzeFiles({
      'main.vs': 'import "helper" as helper\n' + main('  println(missing)\n'),
      'helper.vs': 'export fn one() -> Int {\n  return unknown\n}\n',
    });
    expect(errorCodes(result).sort()).toEqual(['VSC3006', 'VSC3006']);
  });

  it('keeps one module table per analysed module', () => {
    const result = analyzeFiles({
      'main.vs': 'import "helper" as helper\n' + main('  println(String(helper.one()))\n'),
      'helper.vs': helper,
    });
    expect(result.modules.map((analysis) => analysis.module.id)).toEqual(['helper', 'main']);
    expect(result.modules[1]?.scope.parent?.kind).toBe('prelude');
  });
});
