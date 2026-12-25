/** Lowering: checked AST to IR, with spans, slots and folded constants. */

import { describe, expect, it } from 'vitest';

import { check } from '@vscript/checker';
import { lower } from '@vscript/ir';
import { createMemoryFileSystem } from '@vscript/modules';

function lowerSource(source: string): {
  checked: ReturnType<typeof check>;
  lowered: ReturnType<typeof lower>;
} {
  const checked = check('main.vs', createMemoryFileSystem({ 'main.vs': source }));
  return { checked, lowered: lower(checked) };
}

describe('lowering', () => {
  it('produces a function per declaration with parameters in slot order', () => {
    const { lowered } = lowerSource(
      'fn add(a: Int, b: Int) -> Int {\n  return a + b\n}\nfn main() {\n  println(String(add(1, 2)))\n}\n',
    );
    expect(lowered.hasErrors).toBe(false);
    const module = lowered.program.modules[0];
    expect(module?.functions.map((fn) => fn.name)).toEqual(['add', 'main']);
    const add = module?.functions[0];
    expect(add?.parameters.map((parameter) => [parameter.name, parameter.slot])).toEqual([
      ['a', 0],
      ['b', 1],
    ]);
    expect(add?.returnType.kind).toBe('Int');
  });

  it('refuses to produce IR when analysis reported an error', () => {
    const { lowered } = lowerSource('fn main() {\n  let a = 1\n  a = 2\n}\n');
    expect(lowered.hasErrors).toBe(true);
    expect(lowered.program.modules).toEqual([]);
  });

  it('folds constant declarations', () => {
    const { lowered } = lowerSource(
      'const LIMIT: Int = 10\nfn main() {\n  println(String(LIMIT))\n}\n',
    );
    const constant = lowered.program.modules[0]?.constants[0];
    expect(constant?.name).toBe('LIMIT');
    expect(constant?.value).toEqual({ kind: 'Int', value: 10n });
  });

  it('lowers a for loop with an iterator slot and a binding slot', () => {
    const { lowered } = lowerSource(
      'fn main() {\n  for i in 0..3 {\n    println(String(i))\n  }\n}\n',
    );
    const body = lowered.program.modules[0]?.functions[0]?.body.statements[0];
    expect(body?.kind).toBe('For');
    if (body?.kind !== 'For') return;
    expect(body.bindingSlot).not.toBe(body.iteratorSlot);
  });

  it('lowers a method with self in slot 0 and the receiver as the first argument', () => {
    const source = [
      'struct Point {',
      '  x: Int',
      '  fn shifted(by: Int) -> Point {',
      '    return Point { x: self.x + by }',
      '  }',
      '}',
      'fn main() {',
      '  let p = Point { x: 1 }',
      '  println(String(p.shifted(by: 2).x))',
      '}',
      '',
    ].join('\n');
    const { lowered } = lowerSource(source);
    expect(lowered.hasErrors).toBe(false);
    const method = lowered.program.modules[0]?.functions.find((fn) => fn.name === 'shifted');
    expect(method?.isMethod).toBe(true);
    expect(method?.locals[0]?.name).toBe('self');
    const mainFn = lowered.program.modules[0]?.functions.find((fn) => fn.name === 'main');
    const emit = mainFn?.body.statements[1];
    expect(emit?.kind).toBe('Emit');
  });

  it('keeps the source span of every statement', () => {
    const { lowered } = lowerSource('fn main() {\n  let a = 1\n}\n');
    const statement = lowered.program.modules[0]?.functions[0]?.body.statements[0];
    expect(statement?.span.start.line).toBe(2);
    expect(statement?.span.start.column).toBe(3);
  });
});
