/** Declarations: imports, functions, structs, enums, consts, types (SYNTAX.md 2.1 to 2.3). */

import { describe, expect, it } from 'vitest';

import { dumpProgram, typeText } from '@vscript/ast';
import { codes, firstDeclaration, parseText } from './helpers.js';

describe('imports', () => {
  it('parses a module import with an alias', () => {
    const program = parseText('import "geometry" as geo\n');
    expect(program.diagnostics).toEqual([]);
    expect(program.program.imports).toHaveLength(1);
    expect(program.program.imports[0]).toMatchObject({
      kind: 'ImportDeclaration',
      specifier: 'geometry',
      alias: 'geo',
    });
  });

  it('parses several imports before declarations', () => {
    const program = parseText('import "a" as a\nimport "b" as b\n\nfn main() {\n}\n');
    expect(program.diagnostics).toEqual([]);
    expect(program.program.imports.map((entry) => entry.alias)).toEqual(['a', 'b']);
    expect(program.program.declarations).toHaveLength(1);
  });

  it('rejects an import after a declaration with VSC2005', () => {
    const program = parseText('fn helper() {\n}\n\nimport "geometry" as geo\n');
    expect(program.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['VSC2005']);
  });

  it('rejects export on an import with VSC2006', () => {
    const program = parseText('export import "geometry" as geo\n');
    expect(program.diagnostics.map((diagnostic) => diagnostic.code)).toEqual(['VSC2006']);
  });
});

describe('functions', () => {
  it('parses parameters, return type and body', () => {
    const declaration = firstDeclaration('fn add(a: Int, b: Int) -> Int {\n  return a + b\n}\n');
    expect(declaration.kind).toBe('FunctionDeclaration');
    if (declaration.kind !== 'FunctionDeclaration') {
      return;
    }
    expect(declaration.name).toBe('add');
    expect(declaration.parameters.map((parameter) => parameter.name)).toEqual(['a', 'b']);
    expect(declaration.parameters.map((parameter) => typeText(parameter.type))).toEqual([
      'Int',
      'Int',
    ]);
    expect(declaration.returnType && typeText(declaration.returnType)).toBe('Int');
    expect(declaration.body.statements).toHaveLength(1);
    expect(declaration.isExported).toBe(false);
  });

  it('parses a function with no parameters and no return type', () => {
    const declaration = firstDeclaration('fn main() {\n}\n');
    expect(declaration.kind).toBe('FunctionDeclaration');
    if (declaration.kind !== 'FunctionDeclaration') {
      return;
    }
    expect(declaration.parameters).toEqual([]);
    expect(declaration.returnType).toBeUndefined();
  });

  it('parses export', () => {
    const declaration = firstDeclaration('export fn area(r: Float) -> Float {\n  return r\n}\n');
    expect(declaration.kind).toBe('FunctionDeclaration');
    if (declaration.kind === 'FunctionDeclaration') {
      expect(declaration.isExported).toBe(true);
    }
  });

  it('parses function types as parameters and return types', () => {
    const declaration = firstDeclaration(
      'fn apply(f: fn(Int) -> Int, value: Int) -> fn(Int) -> Int {\n  return f\n}\n',
    );
    expect(declaration.kind).toBe('FunctionDeclaration');
    if (declaration.kind !== 'FunctionDeclaration') {
      return;
    }
    expect(declaration.parameters.map((parameter) => typeText(parameter.type))).toEqual([
      'fn(Int) -> Int',
      'Int',
    ]);
    expect(declaration.returnType && typeText(declaration.returnType)).toBe('fn(Int) -> Int');
  });

  it('parses nullable and generic types', () => {
    const declaration = firstDeclaration(
      'fn find(n: String, haystack: List<String>) -> Int? {\n  return nil\n}\n',
    );
    if (declaration.kind !== 'FunctionDeclaration') {
      throw new Error('expected a function');
    }
    expect(typeText(declaration.parameters[1]?.type ?? declaration.parameters[0]!.type)).toBe(
      'List<String>',
    );
    expect(typeText(declaration.returnType!)).toBe('Int?');
  });

  it('parses nested generic type arguments', () => {
    const declaration = firstDeclaration('fn f(m: Map<String, List<Int>>) {\n}\n');
    if (declaration.kind !== 'FunctionDeclaration') {
      throw new Error('expected a function');
    }
    expect(typeText(declaration.parameters[0]!.type)).toBe('Map<String, List<Int>>');
  });

  it('parses a trailing comma in a parameter list', () => {
    expect(codes('fn f(\n  a: Int,\n  b: Int,\n) {\n}\n')).toEqual([]);
  });
});

describe('structs and enums', () => {
  it('parses fields and methods in any order', () => {
    const declaration = firstDeclaration(
      'struct Vector {\n  x: Int\n\n  fn plus(other: Vector) -> Vector {\n    return self\n  }\n\n  y: Int\n}\n',
    );
    expect(declaration.kind).toBe('StructDeclaration');
    if (declaration.kind !== 'StructDeclaration') {
      return;
    }
    expect(declaration.members.map((member) => member.kind)).toEqual([
      'FieldDeclaration',
      'FunctionDeclaration',
      'FieldDeclaration',
    ]);
    expect(declaration.members.map((member) => member.name)).toEqual(['x', 'plus', 'y']);
  });

  it('parses a single-line struct body', () => {
    expect(codes('struct P { x: Int }\n')).toEqual([]);
  });

  it('parses export struct', () => {
    const declaration = firstDeclaration('export struct P {\n  x: Int\n}\n');
    if (declaration.kind !== 'StructDeclaration') {
      throw new Error('expected a struct');
    }
    expect(declaration.isExported).toBe(true);
  });

  it('parses an enum with a trailing comma and a trailing terminator', () => {
    const declaration = firstDeclaration('enum Direction {\n  North,\n  South,\n  East,\n}\n');
    if (declaration.kind !== 'EnumDeclaration') {
      throw new Error('expected an enum');
    }
    expect(declaration.members.map((member) => member.name)).toEqual(['North', 'South', 'East']);
  });

  it('parses a single-line enum without a trailing comma', () => {
    const declaration = firstDeclaration('enum Flag { On, Off }\n');
    if (declaration.kind !== 'EnumDeclaration') {
      throw new Error('expected an enum');
    }
    expect(declaration.members.map((member) => member.name)).toEqual(['On', 'Off']);
  });
});

describe('constants', () => {
  it('parses a typed constant', () => {
    const declaration = firstDeclaration('const LIMIT: Int = 100\n');
    expect(declaration.kind).toBe('ConstantDeclaration');
    if (declaration.kind !== 'ConstantDeclaration') {
      return;
    }
    expect(declaration.name).toBe('LIMIT');
    expect(typeText(declaration.typeAnnotation)).toBe('Int');
    expect(declaration.value.kind).toBe('IntLiteral');
  });

  it('requires a type annotation', () => {
    expect(codes('const LIMIT = 100\n')).toContain('VSC2008');
  });

  it('parses export const', () => {
    const declaration = firstDeclaration('export const NAME: String = "vscript"\n');
    if (declaration.kind !== 'ConstantDeclaration') {
      throw new Error('expected a constant');
    }
    expect(declaration.isExported).toBe(true);
  });
});

describe('program shape', () => {
  it('dumps a program as a readable tree', () => {
    const tree = dumpProgram(
      parseText('fn main() -> Int {\n  let x = 1 + 2\n  return x\n}\n').program,
    );
    expect(tree.split('\n')[0]).toBe('Program');
    expect(tree).toContain('Fn main() -> Int');
    expect(tree).toContain('let x');
    expect(tree).toContain('Binary +');
    expect(tree).toContain('Return');
  });

  it('accepts an empty file', () => {
    const program = parseText('');
    expect(program.diagnostics).toEqual([]);
    expect(program.program.declarations).toEqual([]);
  });

  it('accepts a file of only imports', () => {
    expect(codes('import "a" as a\n')).toEqual([]);
  });

  it('accepts optional terminators after the last declaration', () => {
    expect(codes('fn main() {\n}\n\n\n')).toEqual([]);
  });
});
