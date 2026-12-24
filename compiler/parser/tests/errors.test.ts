/**
 * Syntax diagnostics: every VSC2xxx code, its span, and recovery.
 *
 * Each case asserts the exact code set, not just that "an error" happened: a parser that reports
 * the wrong code, or reports five codes for one mistake, is not conforming.
 */

import { describe, expect, it } from 'vitest';

import { SourceFile } from '@vscript/lexer';
import { parse } from '@vscript/parser';
import { bodyCodes, codes, parseInFunction, parseText } from './helpers.js';

/** Every `kind` in a tree, for structural assertions that do not care about order. */
function kindsInTree(value: unknown, found: string[] = []): string[] {
  if (Array.isArray(value)) {
    for (const item of value) {
      kindsInTree(item, found);
    }
    return found;
  }
  if (typeof value !== 'object' || value === null) {
    return found;
  }
  const record = value as Record<string, unknown>;
  if (typeof record['kind'] === 'string') {
    found.push(record['kind']);
  }
  for (const item of Object.values(record)) {
    kindsInTree(item, found);
  }
  return found;
}

function diagnosticCodesOf(text: string): string[] {
  return parseText(text).diagnostics.map((diagnostic) => diagnostic.code);
}

describe('VSC2001 statement at module top level', () => {
  it('reports an executable statement', () => {
    expect(diagnosticCodesOf('println("hello")\n')).toEqual(['VSC2001']);
  });

  it('points at the statement', () => {
    const result = parseText('println("hello")\n');
    expect(result.diagnostics[0]?.span.start).toMatchObject({ line: 1, column: 1 });
    expect(result.hasErrors).toBe(true);
  });

  it('recovers and still parses the declarations that follow', () => {
    const result = parseText('println("hello")\nfn main() {\n}\n');
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['VSC2001']);
    expect(result.program.declarations).toHaveLength(1);
  });
});

describe('VSC2002 non-associative operator chained', () => {
  it('reports a chained comparison once', () => {
    expect(bodyCodes('  let ok = 1 < 2 < 3')).toEqual(['VSC2002']);
  });

  it('reports each extra operator in a longer chain', () => {
    expect(bodyCodes('  let ok = 1 < 2 < 3 < 4')).toEqual(['VSC2002', 'VSC2002']);
  });

  it('does not report a parenthesized chain', () => {
    expect(bodyCodes('  let ok = (1 < 2) == (3 < 4)')).toEqual([]);
  });
});

describe('VSC2003 statement begins with a literal', () => {
  it('reports a struct literal statement', () => {
    expect(bodyCodes('  Point { x: 1 }')).toEqual(['VSC2003']);
  });

  it('reports a map literal statement', () => {
    expect(bodyCodes('  Map { "a": 1 }')).toEqual(['VSC2003']);
  });

  it('does not report a struct literal in an initializer', () => {
    expect(bodyCodes('  let p = Point { x: 1 }')).toEqual([]);
  });
});

describe('VSC2004 reserved construct', () => {
  it('reports a reserved word used as a construct, once', () => {
    expect(bodyCodes('  let x = match 1 { }')).toEqual(['VSC2004']);
  });

  it('names the reserved word', () => {
    const result = parseInFunction('  let x = async 1');
    expect(result.diagnostics).toHaveLength(1);
    expect(result.diagnostics[0]?.message).toContain('async');
  });

  it('keeps VSC1011 when a reserved word is used as a name', () => {
    expect(diagnosticCodesOf('fn main() {\n  let match = 1\n}\n')).toContain('VSC1011');
  });
});

describe('VSC2005 import after a declaration', () => {
  it('reports the misplaced import once', () => {
    expect(
      diagnosticCodesOf('fn helper() {\n}\n\nimport "geometry" as geo\n\nfn main() {\n}\n'),
    ).toEqual(['VSC2005']);
  });

  it('points at the import', () => {
    const result = parseText('fn helper() {\n}\nimport "geo" as geo\n');
    expect(result.diagnostics[0]?.span.start).toMatchObject({ line: 3, column: 1 });
  });
});

describe('VSC2006 export on an unsupported target', () => {
  it('reports export on an import', () => {
    expect(diagnosticCodesOf('export import "geometry" as geo\n')).toEqual(['VSC2006']);
  });

  it('reports export inside a block', () => {
    expect(bodyCodes('  export fn helper() {\n  }')).toEqual(['VSC2006']);
  });
});

describe('VSC2007 missing statement terminator', () => {
  it('reports two statements on one line', () => {
    expect(bodyCodes('  let a = 1 let b = 2')).toEqual(['VSC2007']);
  });

  it('recovers and parses the second statement', () => {
    const result = parseInFunction('  let a = 1 let b = 2');
    const declaration = result.program.declarations[0];
    if (declaration?.kind === 'FunctionDeclaration') {
      expect(declaration.body.statements).toHaveLength(2);
    }
  });

  it('points at the token that should have started a new line', () => {
    const result = parseInFunction('  let a = 1 let b = 2');
    expect(result.diagnostics[0]?.span.start.column).toBe(13);
  });
});

describe('VSC2008 unexpected token', () => {
  it('reports a question mark in expression position', () => {
    expect(bodyCodes('  let x = 1 ? 2')).toEqual(['VSC2008']);
  });

  it('reports a missing expression after an operator', () => {
    expect(bodyCodes('  let x = 1 +')).toEqual(['VSC2010']);
  });

  it('reports a bad member access', () => {
    expect(bodyCodes('  let x = a.\n')).toEqual(['VSC2008']);
  });
});

describe('VSC2009 unclosed delimiter', () => {
  it('reports an unclosed parenthesis at the opening token', () => {
    const result = parseInFunction('  println(String(1 + 2)');
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['VSC2009']);
    expect(result.diagnostics[0]?.span.start.column).toBe(10);
  });

  it('reports an unclosed list, map and struct literal', () => {
    expect(bodyCodes('  let xs = [1, 2')).toEqual(['VSC2009']);
    expect(bodyCodes('  let m = Map { "a": 1')).toEqual(['VSC2009']);
    expect(bodyCodes('  let p = Point { x: 1')).toEqual(['VSC2009']);
  });

  it('reports an unclosed block', () => {
    expect(codes('fn main() {\n  let a = 1\n')).toEqual(['VSC2009']);
  });
});

describe('VSC2010 missing expression', () => {
  it('reports a missing initializer value', () => {
    expect(bodyCodes('  let x =')).toEqual(['VSC2010']);
  });

  it('reports a missing condition', () => {
    expect(bodyCodes('  if {\n  }')).toEqual(['VSC2010']);
  });

  it('reports a missing throw value', () => {
    expect(bodyCodes('  throw')).toEqual(['VSC2010']);
  });
});

describe('VSC2011 nesting limit', () => {
  it('reports deep nesting instead of crashing', () => {
    const deep = `fn main() {\n  let x = ${'('.repeat(2000)}1${')'.repeat(2000)}\n}\n`;
    const result = parseText(deep);
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['VSC2011']);
    expect(result.hasErrors).toBe(true);
  });
});

describe('recovery', () => {
  it('reports several independent errors in one file', () => {
    const result = parseText(
      'fn a() {\n  let x = 1 ? 2\n}\nfn b() {\n  let y = 1 < 2 < 3\n}\nfn c() {\n  let z = $\n}\n',
    );
    expect(result.diagnostics.map((diagnostic) => diagnostic.code)).toEqual([
      'VSC2008',
      'VSC2002',
      'VSC1009',
    ]);
  });

  it('keeps parsing declarations after a broken one', () => {
    const result = parseText('fn broken( {\n}\n\nfn good() -> Int {\n  return 1\n}\n');
    expect(result.hasErrors).toBe(true);
    expect(result.program.declarations.length).toBeGreaterThanOrEqual(1);
    const last = result.program.declarations.at(-1);
    expect(last?.kind).toBe('FunctionDeclaration');
    if (last?.kind === 'FunctionDeclaration') {
      expect(last.name).toBe('good');
    }
  });

  it('never loops forever on a token it cannot use', () => {
    for (const text of ['fn', 'fn main', 'fn main(', 'struct', 'let', '}', ')', ':::', 'a b c']) {
      const result = parseText(text);
      expect(result.hasErrors, text).toBe(true);
    }
  });

  it('caps the number of diagnostics and still finishes', () => {
    const source = `fn main() {\n${'  let x = 1 ? 2\n'.repeat(60)}}\n`;
    const result = parse(new SourceFile('test.vs', source), { maxDiagnostics: 5 });
    expect(result.diagnostics).toHaveLength(5);
  });

  it('marks error nodes only when there were errors', () => {
    const clean = parseText('fn main() {\n  let x = 1\n}\n');
    expect(kindsInTree(clean.program)).not.toContain('ErrorExpression');
    expect(kindsInTree(clean.program)).not.toContain('ErrorStatement');
    // A missing expression produces an ErrorExpression; a reserved construct produces an
    // ErrorStatement. Both exist only so recovery can continue, and both mean the parse failed.
    expect(kindsInTree(parseText('fn main() {\n  let x =\n}\n').program)).toContain(
      'ErrorExpression',
    );
    expect(kindsInTree(parseText('fn main() {\n  match\n}\n').program)).toContain('ErrorStatement');
  });
});

describe('spans', () => {
  it('keeps every span inside the source text', () => {
    const source = 'fn main() -> Int {\n  let a = [1, 2]\n  return a[0]\n}\n';
    const result = parseText(source);
    const file = new SourceFile('test.vs', source);
    const visit = (value: unknown): void => {
      if (Array.isArray(value)) {
        value.forEach(visit);
        return;
      }
      if (typeof value !== 'object' || value === null) {
        return;
      }
      const record = value as Record<string, unknown>;
      if (typeof record['kind'] === 'string' && record['span'] !== undefined) {
        const span = record['span'] as { start: { offset: number }; end: { offset: number } };
        expect(span.start.offset).toBeGreaterThanOrEqual(0);
        expect(span.end.offset).toBeLessThanOrEqual(file.length);
        expect(span.start.offset).toBeLessThanOrEqual(span.end.offset);
      }
      Object.values(record).forEach(visit);
    };
    visit(result.program);
  });

  it('reports the line and column of a syntax error', () => {
    const result = parseText('fn main() {\n  let a = 1\n  let b = 1 ? 2\n}\n');
    expect(result.diagnostics[0]?.span.start).toMatchObject({ line: 3, column: 13 });
  });

  it('widens a parenthesized expression span to include the parentheses', () => {
    const result = parseInFunction('  let x = (1)');
    const declaration = result.program.declarations[0];
    if (declaration?.kind !== 'FunctionDeclaration') {
      throw new Error('expected a function');
    }
    const statement = declaration.body.statements[0];
    if (statement?.kind !== 'VariableDeclaration') {
      throw new Error('expected a variable');
    }
    expect(statement.initializer?.span.end.column).toBe(14);
  });
});
