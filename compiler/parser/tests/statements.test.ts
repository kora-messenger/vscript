/** Statements: blocks, control flow, error handling (SYNTAX.md 2.4). */

import { describe, expect, it } from 'vitest';

import type { Block, FunctionDeclaration, IfStatement } from '@vscript/ast';
import { codes, parseText } from './helpers.js';

function bodyOf(source: string): readonly import('@vscript/ast').Statement[] {
  const declaration = parseText(source).program.declarations[0];
  if (declaration?.kind !== 'FunctionDeclaration') {
    throw new Error('expected a function declaration');
  }
  return (declaration as FunctionDeclaration).body.statements;
}

describe('blocks', () => {
  it('parses nested blocks', () => {
    const statements = bodyOf('fn main() {\n  {\n    let a = 1\n  }\n}\n');
    expect(statements).toHaveLength(1);
    expect(statements[0]?.kind).toBe('Block');
  });

  it('allows a statement without a terminator before the closing brace', () => {
    expect(codes('fn main() { let a = 1 }\n')).toEqual([]);
  });

  it('parses declarations inside a block', () => {
    const statements = bodyOf(
      'fn main() {\n  fn helper() -> Int {\n    return 1\n  }\n  struct Local {\n    x: Int\n  }\n  enum Kind { A }\n  const LIMIT: Int = 1\n  let value = helper()\n}\n',
    );
    expect(statements.map((statement) => statement.kind)).toEqual([
      'FunctionDeclaration',
      'StructDeclaration',
      'EnumDeclaration',
      'ConstantDeclaration',
      'VariableDeclaration',
    ]);
  });
});

describe('variables', () => {
  it('parses let and var, with and without annotations and initializers', () => {
    const statements = bodyOf(
      'fn main() {\n  let a = 1\n  var b: Int = 2\n  var c: Int\n  let d: List<Int> = []\n}\n',
    );
    expect(statements.map((statement) => statement.kind)).toEqual([
      'VariableDeclaration',
      'VariableDeclaration',
      'VariableDeclaration',
      'VariableDeclaration',
    ]);
    const [first, second, third] = statements;
    if (
      first?.kind === 'VariableDeclaration' &&
      second?.kind === 'VariableDeclaration' &&
      third?.kind === 'VariableDeclaration'
    ) {
      expect(first.keyword).toBe('let');
      expect(first.typeAnnotation).toBeUndefined();
      expect(second.keyword).toBe('var');
      expect(third.initializer).toBeUndefined();
    }
  });

  it('parses semicolons as terminators', () => {
    expect(codes('fn main() {\n  let a = 1;\n  let b = 2;\n}\n')).toEqual([]);
  });
});

describe('conditionals', () => {
  it('parses if, else if and else', () => {
    const statements = bodyOf(
      'fn main() {\n  if a {\n    x()\n  } else if b {\n    y()\n  } else {\n    z()\n  }\n}\n',
    );
    const statement = statements[0];
    expect(statement?.kind).toBe('IfStatement');
    if (statement?.kind !== 'IfStatement') {
      return;
    }
    const chained = (statement as IfStatement).elseBranch;
    expect(chained?.kind).toBe('IfStatement');
    if (chained?.kind === 'IfStatement') {
      expect((chained as IfStatement).elseBranch?.kind).toBe('Block');
    }
  });

  it('accepts else on the line after the closing brace', () => {
    expect(codes('fn main() {\n  if a {\n  }\n  else {\n  }\n}\n')).toEqual([]);
  });

  it('treats an identifier condition followed by a brace as a condition, not a struct literal', () => {
    const statements = bodyOf('fn main() {\n  if flag {\n    x()\n  }\n}\n');
    const statement = statements[0];
    if (statement?.kind !== 'IfStatement') {
      throw new Error('expected an if statement');
    }
    expect((statement as IfStatement).condition.kind).toBe('Identifier');
    expect((statement as IfStatement).thenBlock.statements).toHaveLength(1);
  });

  it('parses a parenthesized struct literal in a condition', () => {
    const statements = bodyOf('fn main() {\n  if (Point { x: 1 }).x > 0 {\n    x()\n  }\n}\n');
    const statement = statements[0];
    if (statement?.kind !== 'IfStatement') {
      throw new Error('expected an if statement');
    }
    expect((statement as IfStatement).condition.kind).toBe('BinaryExpression');
  });
});

describe('loops', () => {
  it('parses while', () => {
    expect(bodyOf('fn main() {\n  while n < 5 {\n    n += 1\n  }\n}\n')[0]?.kind).toBe(
      'WhileStatement',
    );
  });

  it('parses for over a range and over an identifier', () => {
    const statements = bodyOf(
      'fn main() {\n  for i in 0..10 {\n  }\n  for item in items {\n  }\n}\n',
    );
    expect(statements.map((statement) => statement.kind)).toEqual(['ForStatement', 'ForStatement']);
    const first = statements[0];
    if (first?.kind === 'ForStatement') {
      expect(first.bindingName).toBe('i');
      expect(first.iterable.kind).toBe('BinaryExpression');
    }
  });

  it('parses break and continue', () => {
    expect(bodyOf('fn main() {\n  while true {\n    break\n    continue\n  }\n}\n')[0]?.kind).toBe(
      'WhileStatement',
    );
    expect(codes('fn main() {\n  while true {\n    break\n  }\n}\n')).toEqual([]);
  });
});

describe('returns and throws', () => {
  it('parses return with and without a value', () => {
    const statements = bodyOf('fn f() -> Int {\n  return 1\n}\nfn g() {\n  return\n}\n');
    expect(statements).toHaveLength(1);
    const withValue = statements[0];
    if (withValue?.kind === 'ReturnStatement') {
      expect(withValue.value?.kind).toBe('IntLiteral');
    }
  });

  it('parses throw with a struct literal', () => {
    expect(codes('fn main() {\n  throw Error { message: "x", code: 1 }\n}\n')).toEqual([]);
  });
});

describe('error handling', () => {
  it('parses try/catch with a typed parameter', () => {
    const statements = bodyOf(
      'fn main() {\n  try {\n    risky()\n  } catch (e: Error) {\n    eprintln(e.message)\n  }\n}\n',
    );
    const statement = statements[0];
    expect(statement?.kind).toBe('TryStatement');
    if (statement?.kind !== 'TryStatement') {
      return;
    }
    expect(statement.catchParameter?.name).toBe('e');
    expect(statement.catchParameter?.type?.kind).toBe('NamedType');
    expect(statement.catchBlock.statements).toHaveLength(1);
  });

  it('parses try/catch without a parameter', () => {
    const statements = bodyOf('fn main() {\n  try {\n    x()\n  } catch {\n    y()\n  }\n}\n');
    const statement = statements[0];
    if (statement?.kind !== 'TryStatement') {
      throw new Error('expected try');
    }
    expect(statement.catchParameter).toBeUndefined();
  });

  it('accepts catch on the line after the closing brace', () => {
    expect(codes('fn main() {\n  try {\n  }\n  catch (e: Error) {\n  }\n}\n')).toEqual([]);
  });

  it('requires a catch block', () => {
    expect(codes('fn main() {\n  try {\n  }\n}\n')).toContain('VSC2008');
  });
});

describe('expression statements', () => {
  it('parses calls, assignments and increments', () => {
    const statements = bodyOf(
      'fn main() {\n  println("x")\n  a = 1\n  b += 2\n  c.d(3)\n  e[0] = 4\n}\n',
    );
    expect(statements.map((statement) => statement.kind)).toEqual([
      'ExpressionStatement',
      'ExpressionStatement',
      'ExpressionStatement',
      'ExpressionStatement',
      'ExpressionStatement',
    ]);
    const assignment = statements[1];
    if (assignment?.kind === 'ExpressionStatement') {
      expect(assignment.expression.kind).toBe('AssignmentExpression');
    }
  });

  it('parses a block as a statement', () => {
    expect(bodyOf('fn main() {\n  {\n  }\n}\n')[0]?.kind).toBe('Block');
  });

  it('accepts a statement with a missing terminator before a closing brace', () => {
    const block = bodyOf('fn main() { println("x") }\n');
    expect((block[0] as Block | undefined)?.kind).toBe('ExpressionStatement');
  });
});

describe('multi-line constructs', () => {
  it('parses arguments and literals across lines', () => {
    expect(
      codes(
        'fn main() {\n  let a = add(\n    1,\n    2,\n  )\n  let b = [\n    1,\n    2,\n  ]\n  let c = Map {\n    "a": 1,\n  }\n  let d = Point {\n    x: 1,\n    y: 2,\n  }\n}\n',
      ),
    ).toEqual([]);
  });

  it('parses a chained call across lines after a dot', () => {
    expect(codes('fn main() {\n  let a = value.\n    toString()\n}\n')).toEqual([]);
  });

  it('parses a multi-line condition', () => {
    expect(codes('fn main() {\n  if a &&\n     b {\n    x()\n  }\n}\n')).toEqual([]);
  });
});

describe('parse of a full program', () => {
  it('parses a program with imports, structs, enums, errors and loops', () => {
    const source = `import "geometry" as geo

export struct Point {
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

const LIMIT: Int = 10

fn classify(n: Int) -> String {
  if n % 15 == 0 {
    return "FizzBuzz"
  } else if n % 3 == 0 {
    return "Fizz"
  }
  return String(n)
}

fn main() -> Int {
  let p = Point { x: 3, y: 4 }.scaled(by: 2)
  let names: List<String> = ["ada", "grace"]
  for name in names {
    println(name)
  }
  for i in 0..LIMIT {
    if i == 3 {
      continue
    }
    println(classify(i))
  }
  try {
    println(String(geo.squareArea(p.x)))
  } catch (e: Error) {
    eprintln(e.message)
    return 1
  }
  return 0
}
`;
    const result = parseText(source);
    expect(result.diagnostics).toEqual([]);
    expect(result.program.imports).toHaveLength(1);
    expect(result.program.declarations.map((declaration) => declaration.kind)).toEqual([
      'StructDeclaration',
      'EnumDeclaration',
      'ConstantDeclaration',
      'FunctionDeclaration',
      'FunctionDeclaration',
    ]);
  });
});
