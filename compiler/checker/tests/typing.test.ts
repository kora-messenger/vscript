/** Type inference, annotations, operators, calls, returns, collections, structs and mutability. */

import { describe, expect, it } from 'vitest';

import { checkSource, errorCodes, main, messages, warningCodes } from './helpers.js';

describe('inference and annotations', () => {
  it('infers the type of a literal initialiser', () => {
    const result = checkSource(main('  let a = 1\n  let b = 1.5\n  let c = "x"\n  let d = true'));
    expect(errorCodes(result)).toEqual([]);
  });

  it('accepts an explicit annotation that matches the initialiser', () => {
    expect(errorCodes(checkSource(main('  let a: Int = 1')))).toEqual([]);
  });

  it('rejects a mismatched annotation with VSC3002', () => {
    expect(errorCodes(checkSource(main('  let a: Int = "x"')))).toEqual(['VSC3002']);
  });

  it('rejects an implicit Int to Float conversion with VSC3012', () => {
    expect(errorCodes(checkSource(main('  let a: Float = 1')))).toEqual(['VSC3012']);
  });

  it('requires an annotation when nothing can be inferred', () => {
    expect(errorCodes(checkSource(main('  var a: Int')))).toEqual([]);
    expect(errorCodes(checkSource(main('  let xs = []')))).toEqual(['VSC3010']);
  });
});

describe('mutability', () => {
  it('allows reassigning a var', () => {
    expect(errorCodes(checkSource(main('  var a = 1\n  a = 2')))).toEqual([]);
  });

  it('rejects reassigning a let with VSC3004', () => {
    expect(errorCodes(checkSource(main('  let a = 1\n  a = 2')))).toEqual(['VSC3004']);
  });

  it('rejects reassigning a parameter with VSC3004', () => {
    expect(errorCodes(checkSource('fn f(n: Int) {\n  n = 2\n}\n'))).toEqual(['VSC3004']);
  });

  it('allows mutating a list through a let binding but not through a const', () => {
    expect(errorCodes(checkSource(main('  let xs: List<Int> = [1]\n  xs.append(2)')))).toEqual([]);
    expect(
      errorCodes(checkSource('const xs: List<Int> = [1]\nfn main() {\n  xs.append(2)\n}\n')),
    ).toEqual(['VSC3004']);
  });

  it('allows a method to mutate its receiver through self', () => {
    const source = [
      'struct Counter {',
      '  value: Int',
      '  fn increment(by: Int) { self.value += by }',
      '}',
      'fn main() {',
      '  let c = Counter { value: 0 }',
      '  c.increment(by: 2)',
      '}',
      '',
    ].join('\n');
    expect(errorCodes(checkSource(source))).toEqual([]);
  });

  it('rejects assigning to a constant with VSC3004', () => {
    expect(
      errorCodes(checkSource('const LIMIT: Int = 10\nfn main() {\n  LIMIT = 11\n}\n')),
    ).toEqual(['VSC3004']);
  });

  it('rejects a const whose value is not constant with VSC3007', () => {
    expect(
      errorCodes(
        checkSource('fn f() -> Int {\n  return 1\n}\nconst N: Int = f()\nfn main() {\n}\n'),
      ),
    ).toEqual(['VSC3007']);
  });
});

describe('operators', () => {
  it('accepts same-type arithmetic', () => {
    expect(
      errorCodes(checkSource(main('  let a = 1 + 2 * 3 - 4 / 2 % 3\n  let b = 1.5 + 2.5'))),
    ).toEqual([]);
  });

  it('rejects adding a String to an Int with VSC3032', () => {
    expect(errorCodes(checkSource(main('  let a = 1 + "x"')))).toEqual(['VSC3032']);
  });

  it('rejects mixing Int and Float with VSC3012', () => {
    expect(errorCodes(checkSource(main('  let a = 1 + 1.5')))).toEqual(['VSC3012']);
  });

  it('rejects remainder on Float with VSC3026', () => {
    expect(errorCodes(checkSource(main('  let a = 1.5 % 2.0')))).toEqual(['VSC3026']);
  });

  it('rejects ordering on String with VSC3027', () => {
    expect(errorCodes(checkSource(main('  let a = "x" < "y"')))).toEqual(['VSC3027']);
  });

  it('rejects comparing unrelated types with VSC3013', () => {
    expect(errorCodes(checkSource(main('  let a = 1 < "x"')))).toEqual(['VSC3013']);
    expect(errorCodes(checkSource(main('  let a = 1 == "x"')))).toEqual(['VSC3013']);
  });

  it('requires Bool for logical operators and negation', () => {
    expect(errorCodes(checkSource(main('  let a = !1')))).toEqual(['VSC3011']);
    expect(errorCodes(checkSource(main('  let a = 1 && true')))).toEqual(['VSC3032']);
  });

  it('requires Int bounds for a range', () => {
    expect(errorCodes(checkSource(main('  let a = 1.0..2.0')))).toEqual(['VSC3032']);
  });
});

describe('conditions', () => {
  it('rejects a non-Bool condition with VSC3021', () => {
    expect(errorCodes(checkSource(main('  if 1 {\n  }')))).toEqual(['VSC3021']);
    expect(errorCodes(checkSource(main('  while "x" {\n  }')))).toEqual(['VSC3021']);
  });
});

describe('functions and returns', () => {
  it('checks argument count with VSC3015', () => {
    expect(errorCodes(checkSource('fn f(a: Int) {\n}\nfn main() {\n  f()\n}\n'))).toEqual([
      'VSC3015',
    ]);
  });

  it('checks argument types with VSC3015', () => {
    expect(errorCodes(checkSource('fn f(a: Int) {\n}\nfn main() {\n  f("x")\n}\n'))).toEqual([
      'VSC3015',
    ]);
  });

  it('rejects a wrong return type with VSC3002', () => {
    expect(errorCodes(checkSource('fn f() -> Int {\n  return "x"\n}\n'))).toEqual(['VSC3002']);
  });

  it('rejects a missing return with VSC3016', () => {
    expect(
      errorCodes(checkSource('fn f(n: Int) -> Int {\n  if n > 0 {\n    return 1\n  }\n}\n')),
    ).toEqual(['VSC3016']);
  });

  it('accepts a return on every branch', () => {
    const source =
      'fn f(n: Int) -> Int {\n  if n > 0 {\n    return 1\n  } else {\n    return 2\n  }\n}\n';
    expect(errorCodes(checkSource(source))).toEqual([]);
  });

  it('rejects a value returned from a Unit function with VSC3017', () => {
    expect(errorCodes(checkSource('fn f() {\n  return 1\n}\n'))).toEqual(['VSC3017']);
  });

  it('allows direct recursion', () => {
    const source =
      'fn fact(n: Int) -> Int {\n  if n <= 1 {\n    return 1\n  }\n  return n * fact(n - 1)\n}\n';
    expect(errorCodes(checkSource(source))).toEqual([]);
  });

  it('validates the main signature with VSC3024', () => {
    expect(errorCodes(checkSource('fn main(argc: Int) {\n}\n'))).toEqual(['VSC3024']);
    expect(errorCodes(checkSource('fn main() -> String {\n  return "x"\n}\n'))).toEqual([
      'VSC3024',
    ]);
  });
});

describe('nullability', () => {
  it('rejects using a nullable as non-null with VSC3003', () => {
    expect(errorCodes(checkSource(main('  let a: Int? = nil\n  let b: Int = a')))).toEqual([
      'VSC3003',
    ]);
  });

  it('narrows after a nil check', () => {
    expect(
      errorCodes(
        checkSource(main('  let a: Int? = nil\n  if a != nil {\n    let b: Int = a\n  }')),
      ),
    ).toEqual([]);
  });

  it('narrows in the else branch of an equality check', () => {
    expect(
      errorCodes(
        checkSource(
          main('  let a: Int? = nil\n  if a == nil {\n  } else {\n    let b: Int = a\n  }'),
        ),
      ),
    ).toEqual([]);
  });

  it('rejects a nullable nullable with VSC3009', () => {
    expect(errorCodes(checkSource(main('  let a: Int?? = nil')))).toEqual(['VSC3009']);
  });

  it('allows comparing a nullable to nil', () => {
    expect(errorCodes(checkSource(main('  let a: Int? = nil\n  let b = a == nil')))).toEqual([]);
  });
});

describe('collections', () => {
  it('infers element types and rejects mixed lists with VSC3025', () => {
    expect(errorCodes(checkSource(main('  let a = [1, 2, 3]')))).toEqual([]);
    expect(errorCodes(checkSource(main('  let a = [1, "x"]')))).toEqual(['VSC3025']);
  });

  it('keeps collection types invariant', () => {
    expect(
      errorCodes(checkSource(main('  let a: List<Float> = [1.0]\n  let b: List<Int> = a'))),
    ).toEqual(['VSC3002']);
  });

  it('types list and map element access', () => {
    const source = main(
      [
        '  let xs: List<Int> = [1, 2]',
        '  let n: Int = xs[0]',
        '  let m: Map<String, Int> = Map { "a": 1 }',
        '  let v: Int? = m["a"]',
        '  let g: Int? = m.get("a")',
      ].join('\n'),
    );
    expect(errorCodes(checkSource(source))).toEqual([]);
  });

  it('rejects a non-Int list index with VSC3002', () => {
    expect(errorCodes(checkSource(main('  let xs: List<Int> = [1]\n  let a = xs["x"]')))).toEqual([
      'VSC3002',
    ]);
  });

  it('rejects indexing a String with VSC3030', () => {
    expect(errorCodes(checkSource(main('  let a = "abc"[0]')))).toEqual(['VSC3030']);
  });

  it('rejects a struct map key with VSC3008', () => {
    const source = [
      'struct Point {',
      '  x: Int',
      '}',
      'fn main() {',
      '  let m: Map<Point, Int> = Map {}',
      '}',
      '',
    ].join('\n');
    expect(errorCodes(checkSource(source))).toEqual(['VSC3008']);
  });

  it('requires type arguments on List and Map with VSC3006', () => {
    expect(errorCodes(checkSource(main('  let a: List = []')))).toEqual(['VSC3006']);
    expect(errorCodes(checkSource(main('  let a: Map = Map {}')))).toEqual(['VSC3006']);
  });
});

describe('structs and enums', () => {
  const point = 'struct Point {\n  x: Int\n  y: Int\n}\n';

  it('accepts a complete struct literal', () => {
    expect(
      errorCodes(checkSource(`${point}fn main() {\n  let p = Point { x: 1, y: 2 }\n}\n`)),
    ).toEqual([]);
  });

  it('rejects a missing field with VSC3019', () => {
    expect(errorCodes(checkSource(`${point}fn main() {\n  let p = Point { x: 1 }\n}\n`))).toEqual([
      'VSC3019',
    ]);
  });

  it('rejects an unknown field with VSC3019', () => {
    expect(
      errorCodes(checkSource(`${point}fn main() {\n  let p = Point { x: 1, y: 2, z: 3 }\n}\n`)),
    ).toEqual(['VSC3019']);
  });

  it('rejects a field of the wrong type with VSC3002', () => {
    expect(
      errorCodes(checkSource(`${point}fn main() {\n  let p = Point { x: "x", y: 2 }\n}\n`)),
    ).toEqual(['VSC3002']);
  });

  it('rejects an unknown member with VSC3029', () => {
    expect(
      errorCodes(
        checkSource(`${point}fn main() {\n  let p = Point { x: 1, y: 2 }\n  let a = p.z\n}\n`),
      ),
    ).toEqual(['VSC3029']);
  });

  it('rejects a method used without a call with VSC3031', () => {
    expect(
      errorCodes(
        checkSource(
          `${point}fn main() {\n  let p = Point { x: 1, y: 2 }\n  let a = p.x.toString\n}\n`,
        ),
      ),
    ).toEqual(['VSC3031']);
  });

  it('rejects a struct that contains itself with VSC3020', () => {
    expect(errorCodes(checkSource('struct Node {\n  next: Node\n}\nfn main() {\n}\n'))).toEqual([
      'VSC3020',
    ]);
  });

  it('allows a nullable self reference', () => {
    expect(errorCodes(checkSource('struct Node {\n  next: Node?\n}\nfn main() {\n}\n'))).toEqual(
      [],
    );
  });

  it('types enum members and rejects unknown ones with VSC3029', () => {
    const source =
      'enum Direction {\n  North,\n  South,\n}\nfn main() {\n  let d: Direction = Direction.North\n  let bad = Direction.West\n}\n';
    expect(errorCodes(checkSource(source))).toEqual(['VSC3029']);
  });

  it('allows an enum map key and enum equality', () => {
    const source = [
      'enum Direction {',
      '  North,',
      '}',
      'fn main() {',
      '  let m: Map<Direction, Int> = Map {}',
      '  let same = Direction.North == Direction.North',
      '}',
      '',
    ].join('\n');
    expect(errorCodes(checkSource(source))).toEqual([]);
  });
});

describe('conversions and prelude', () => {
  it('accepts the documented conversions', () => {
    expect(
      errorCodes(
        checkSource(main('  let a = Int(1.5)\n  let b = Float(1)\n  let c = String(true)')),
      ),
    ).toEqual([]);
  });

  it('rejects a conversion that does not exist with VSC3015', () => {
    expect(errorCodes(checkSource(main('  let a = Int(true)')))).toEqual(['VSC3015']);
  });

  it('rejects calling a type that is not a conversion with VSC3031', () => {
    expect(errorCodes(checkSource(main('  let a = Bool(1)')))).toEqual(['VSC3031']);
  });

  it('checks the print functions take one argument', () => {
    expect(errorCodes(checkSource(main('  println("x")')))).toEqual([]);
    expect(errorCodes(checkSource(main('  println("x", "y")')))).toEqual(['VSC3015']);
  });
});

describe('control flow and errors', () => {
  it('rejects break and continue outside a loop with VSC3022', () => {
    expect(errorCodes(checkSource(main('  break')))).toEqual(['VSC3022']);
    expect(errorCodes(checkSource(main('  continue')))).toEqual(['VSC3022']);
  });

  it('allows break inside a loop', () => {
    expect(
      errorCodes(checkSource(main('  for i in 0..3 {\n    if i == 1 {\n      break\n    }\n  }'))),
    ).toEqual([]);
  });

  it('types a for binding from the iterable', () => {
    expect(
      errorCodes(checkSource(main('  for name in ["a"] {\n    let n: String = name\n  }'))),
    ).toEqual([]);
  });

  it('rejects iterating a non-iterable with VSC3032', () => {
    expect(errorCodes(checkSource(main('  for i in 1 {\n  }')))).toEqual(['VSC3032']);
  });

  it('requires an Error for throw with VSC3023', () => {
    expect(errorCodes(checkSource(main('  throw "x"')))).toEqual(['VSC3023']);
  });

  it('accepts throwing and catching Error', () => {
    const source = main(
      [
        '  try {',
        '    throw Error { message: "boom", code: 1 }',
        '  } catch (e: Error) {',
        '    println(e.message)',
        '  }',
      ].join('\n'),
    );
    expect(errorCodes(checkSource(source))).toEqual([]);
  });

  it('rejects a read of an unassigned var with VSC3028', () => {
    expect(errorCodes(checkSource(main('  var a: Int\n  println(String(a))')))).toEqual([
      'VSC3028',
    ]);
  });
});

describe('warnings', () => {
  it('warns about an unused binding with VSC3102', () => {
    const result = checkSource(main('  let unused = 1'), { warnUnusedBindings: true });
    expect(errorCodes(result)).toEqual([]);
    expect(warningCodes(result)).toEqual(['VSC3102']);
    expect(messages(result)[0]).toContain('unused');
  });

  it('does not warn for a name starting with an underscore', () => {
    const result = checkSource(main('  let _ignored = 1'), { warnUnusedBindings: true });
    expect(warningCodes(result)).toEqual([]);
  });
});

describe('determinism', () => {
  it('produces the same diagnostics on a second run', () => {
    const source = main('  let a = 1 + "x"\n  let b = 1 < "y"\n  break');
    const first = checkSource(source).diagnostics.map(
      (diagnostic) => `${diagnostic.code}@${diagnostic.span.start.offset}`,
    );
    const second = checkSource(source).diagnostics.map(
      (diagnostic) => `${diagnostic.code}@${diagnostic.span.start.offset}`,
    );
    expect(second).toEqual(first);
  });
});
