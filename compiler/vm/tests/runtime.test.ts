/**
 * Runtime behaviour: values, arithmetic, control flow, collections, exceptions and limits.
 *
 * Every assertion here runs real bytecode through the real VM. A program is only "executed" when
 * the pipeline reached the execute stage and the VM returned.
 */

import { describe, expect, it } from 'vitest';

import { execute, runSource, type ExecutionResult } from '@vscript/vm';
import { compileProgram } from '@vscript/bytecode';
import { lower } from '@vscript/ir';
import { check } from '@vscript/checker';
import { createMemoryFileSystem } from '@vscript/modules';

import { failureCode, main, output, run, status } from './helpers.js';

describe('arithmetic', () => {
  it('evaluates integer and float arithmetic with the documented precedence', () => {
    const result = run(
      main('  println(String(1 + 2 * 3 - 4 / 2 % 3))\n  println(String(2.5 * 2.0))'),
    );
    expect(output(result)).toBe('5\n5.0\n');
    expect(status(result)).toBe('returned');
  });

  it('reports integer overflow instead of silently wrapping', () => {
    const result = run(main('  let big = 9223372036854775807\n  println(String(big + 1))'));
    expect(failureCode(result)).toBe('VSC5001');
    expect(status(result)).toBe('faulted');
  });

  it('reports division by zero', () => {
    const result = run(main('  let zero = 0\n  println(String(1 / zero))'));
    expect(failureCode(result)).toBe('VSC5002');
  });

  it('compares values and concatenates strings', () => {
    const result = run(
      main('  println(String(1 < 2) + " " + String("a" == "a"))\n  println("a" + "b")'),
    );
    expect(output(result)).toBe('true true\nab\n');
  });

  it('short-circuits && and ||', () => {
    const result = run(
      main(
        '  let a = false && String(1 / 0) == "x"\n  let b = true || String(1 / 0) == "x"\n  println(String(a) + " " + String(b))',
      ),
    );
    expect(output(result)).toBe('false true\n');
  });
});

describe('functions and locals', () => {
  it('calls functions, passes parameters and returns values', () => {
    const result = run(
      'fn add(a: Int, b: Int) -> Int {\n  return a + b\n}\n' + main('  println(String(add(2, 3)))'),
    );
    expect(output(result)).toBe('5\n');
  });

  it('supports recursion', () => {
    const result = run(
      'fn fib(n: Int) -> Int {\n  if n < 2 {\n    return n\n  }\n  return fib(n - 1) + fib(n - 2)\n}\n' +
        main('  println(String(fib(10)))'),
    );
    expect(output(result)).toBe('55\n');
  });

  it('calls a function held in a variable', () => {
    const result = run(
      'fn square(n: Int) -> Int {\n  return n * n\n}\n' +
        main('  let f = square\n  println(String(f(4)))'),
    );
    expect(output(result)).toBe('16\n');
  });

  it('keeps locals separate across calls', () => {
    const result = run(
      'fn twice(n: Int) -> Int {\n  let local = n * 2\n  return local\n}\n' +
        main('  println(String(twice(1) + twice(2)))'),
    );
    expect(output(result)).toBe('6\n');
  });
});

describe('control flow', () => {
  it('runs if, else and while', () => {
    const result = run(
      main(
        '  var i = 0\n  while i < 3 {\n    if i == 1 {\n      println("one")\n    } else {\n      println(String(i))\n    }\n    i += 1\n  }',
      ),
    );
    expect(output(result)).toBe('0\none\n2\n');
  });

  it('runs for loops over ranges and lists, with break and continue', () => {
    const result = run(
      main(
        '  for i in 0..5 {\n    if i == 1 {\n      continue\n    }\n    if i == 3 {\n      break\n    }\n    println(String(i))\n  }\n' +
          '  for name in ["a", "b"] {\n    println(name)\n  }',
      ),
    );
    expect(output(result)).toBe('0\n2\na\nb\n');
  });
});

describe('collections', () => {
  it('builds lists, appends, indexes and iterates', () => {
    const result = run(
      main(
        '  let xs = [1, 2]\n  xs.append(3)\n  xs[0] = 10\n  println(String(xs.length()))\n  println(String(xs[0]))\n  println(String(xs.get(9)))',
      ),
    );
    expect(output(result)).toBe('3\n10\nnil\n');
  });

  it('builds maps, reads keys and iterates entries', () => {
    const result = run(
      main(
        '  let ages = Map { "ada": 36 }\n  ages.set("grace", 85)\n  println(String(ages.size()))\n' +
          '  println(String(ages.get("grace")))\n  println(String(ages.get("nobody")))\n' +
          '  for entry in ages.entries() {\n    println(entry.key + "=" + String(entry.value))\n  }',
      ),
    );
    expect(output(result)).toBe('2\n85\nnil\nada=36\ngrace=85\n');
  });

  it('reports an out-of-range list index', () => {
    const result = run(main('  let xs = [1]\n  println(String(xs[5]))'));
    expect(failureCode(result)).toBe('VSC5003');
  });

  it('refuses to mutate a list while iterating it', () => {
    const result = run(main('  let xs = [1, 2, 3]\n  for x in xs {\n    xs.append(x)\n  }'));
    expect(failureCode(result)).toBe('VSC5005');
  });
});

describe('structs and enums', () => {
  it('constructs structs, reads and writes fields, and calls methods', () => {
    const result = run(
      'struct Point {\n  x: Int\n  y: Int\n  fn moved(by: Int) -> Point {\n    return Point { x: self.x + by, y: self.y + by }\n  }\n}\n' +
        main(
          '  var p = Point { x: 1, y: 2 }\n  p.x = 10\n  let q = p.moved(5)\n  println(String(q.x) + "," + String(q.y))',
        ),
    );
    expect(output(result)).toBe('15,7\n');
  });

  it('compares structs and enums by value', () => {
    const result = run(
      'struct P {\n  x: Int\n}\nenum Direction {\n  North,\n  South\n}\n' +
        main(
          '  println(String(P { x: 1 } == P { x: 1 }))\n  println(String(Direction.North == Direction.North))\n  println(String(Direction.North == Direction.South))',
        ),
    );
    expect(output(result)).toBe('true\ntrue\nfalse\n');
  });
});

describe('exceptions', () => {
  it('catches a thrown Error and reads its fields', () => {
    const result = run(
      main(
        '  try {\n    throw Error { message: "bad", code: 7 }\n  } catch (e: Error) {\n    println(e.message + ":" + String(e.code))\n  }\n  println("after")',
      ),
    );
    expect(output(result)).toBe('bad:7\nafter\n');
  });

  it('reports an uncaught error as a thrown result, not a crash', () => {
    const result = run(main('  throw Error { message: "boom", code: 1 }'));
    expect(status(result)).toBe('threw');
    expect(result.execution?.thrown?.kind).toBe('struct');
  });

  it('keeps the handler inside the frame that owns it', () => {
    const result = run(
      'fn boom() -> Int {\n  throw Error { message: "inner", code: 2 }\n}\n' +
        main(
          '  try {\n    println(String(boom()))\n  } catch (e: Error) {\n    println("caught " + e.message)\n  }',
        ),
    );
    expect(output(result)).toBe('caught inner\n');
  });
});

describe('standard library', () => {
  it('runs every documented String, Int, Float and Bool method', () => {
    const result = run(
      main(
        [
          '  println(String("héllo".length()))',
          '  println(String("".isEmpty()))',
          '  println(String("abc".contains("b")))',
          '  println(String("abc".startsWith("a")))',
          '  println(String("abc".endsWith("c")))',
          '  println("x".toString())',
          '  println((0 - 5).abs().toString())',
          '  println((3).min(4).toString() + "," + (3).max(4).toString())',
          '  println((2).toFloat().toString())',
          '  println((2.75).toString())',
          '  println((0.0 - 2.5).abs().toString())',
          '  println((2.9).toInt().toString())',
          '  println(true.toString())',
        ].join('\n'),
      ),
    );
    expect(output(result)).toBe('5\ntrue\ntrue\ntrue\ntrue\nx\n5\n3,4\n2.0\n2.75\n2.5\n2\ntrue\n');
  });

  it('runs every documented List and Map method', () => {
    const result = run(
      main(
        [
          '  let xs = [1, 2]',
          '  println(String(xs.length()) + String(xs.isEmpty()))',
          '  println(String(xs.contains(2)))',
          '  xs.set(0, 9)',
          '  println(String(xs.get(0)))',
          '  println(String(xs.removeAt(0)))',
          '  let m = Map { "a": 1 }',
          '  println(String(m.size()) + String(m.isEmpty()))',
          '  println(String(m.containsKey("a")))',
          '  println(String(m.keys().length()) + String(m.values().length()))',
          '  println(String(m.remove("a")))',
          '  println(String(m.size()))',
        ].join('\n'),
      ),
    );
    expect(output(result)).toBe('2false\ntrue\n9\n9\n1false\ntrue\n11\n1\n0\n');
  });
});

describe('runtime safety', () => {
  it('records the source line of a runtime failure', () => {
    const result = run('fn main() {\n  let zero = 0\n  println(String(1 / zero))\n}\n');
    expect(result.execution?.failure?.location?.line).toBe(3);
  });

  it('enforces the instruction limit', () => {
    const result = run(main('  var i = 0\n  while true {\n    i += 1\n  }'), { maxSteps: 500 });
    expect(failureCode(result)).toBe('VSC5006');
  });

  it('enforces the call-depth limit', () => {
    const result = run(
      'fn down(n: Int) -> Int {\n  return down(n + 1)\n}\n' + main('  println(String(down(0)))'),
      {
        maxCallDepth: 32,
      },
    );
    expect(failureCode(result)).toBe('VSC5006');
  });

  it('enforces the allocation limit', () => {
    const result = run(main('  var i = 0\n  while i < 1000 {\n    let xs = [i]\n    i += 1\n  }'), {
      maxAllocations: 10,
    });
    expect(failureCode(result)).toBe('VSC5009');
  });

  it('reports a program with no entry point', () => {
    const result = run('fn helper() -> Int {\n  return 1\n}\n');
    expect(failureCode(result)).toBe('VSC6002');
  });
});

describe('determinism', () => {
  it('produces identical output and step counts across runs', () => {
    const source = main(
      '  var total = 0\n  for i in 0..10 {\n    total += i\n  }\n  println(String(total))',
    );
    const first = run(source).execution;
    const second = run(source).execution;
    expect(first?.output).toEqual(second?.output);
    expect(first?.steps).toBe(second?.steps);
    expect(output(run(source))).toBe('45\n');
  });
});

describe('unvalidated bytecode', () => {
  const compile = (source: string): ReturnType<typeof compileProgram> => {
    const checked = check('main.vs', createMemoryFileSystem({ 'main.vs': source }));
    return compileProgram(lower(checked).program);
  };

  it('refuses to run an unsupported format version', () => {
    const program = compile(main('  println("hi")'));
    const tampered = { ...program, formatVersion: 2 };
    const result: ExecutionResult = execute(tampered);
    expect(result.status).toBe('faulted');
    expect(result.failure?.code).toBe('VSC5010');
    expect(result.steps).toBe(0);
  });

  it('refuses to run a program with a constant reference that does not exist', () => {
    const program = compile(main('  println("hi")'));
    const module = program.modules[0];
    if (module === undefined) throw new Error('expected a module');
    const fn = module.functions[0];
    if (fn === undefined) throw new Error('expected a function');
    const code = [...fn.code];
    code[1] = 999;
    const tampered = {
      ...program,
      modules: [{ ...module, functions: [{ ...fn, code }] }],
    };
    const result = execute(tampered);
    expect(result.status).toBe('faulted');
    expect(result.failure?.code).toBe('VSC5011');
    expect(result.steps).toBe(0);
  });

  it('never executes a program that failed analysis', () => {
    const result = runSource('fn main() {\n  let x: Int = "text"\n}\n');
    expect(result.stage).toBe('analysis');
    expect(result.execution).toBeUndefined();
  });

  it('reports each collected diagnostic and does not run', () => {
    const result = runSource('fn main() {\n  break\n}\n');
    expect(result.stage).toBe('analysis');
    expect(result.diagnostics.some((diagnostic) => diagnostic.code === 'VSC3022')).toBe(true);
  });
});
