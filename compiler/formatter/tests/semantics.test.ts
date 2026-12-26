/**
 * Formatting must not change what a program does.
 *
 * Every example, valid conformance program and standard-library module is formatted, re-parsed and
 * executed both ways. A difference in status, output or return value fails the test, which is the
 * only check that can catch a printer that quietly changed meaning.
 */

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { createMemoryFileSystem } from '@vscript/modules';
import { runProgram } from '@vscript/vm';
import { describe, expect, it } from 'vitest';

import { format } from '../src/index.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));

function sources(directory: string): string[] {
  const found: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current).sort()) {
      const path = join(current, entry);
      if (statSync(path).isDirectory()) walk(path);
      else if (path.endsWith('.vs')) found.push(path);
    }
  };
  walk(join(ROOT, directory));
  return found;
}

const CORPUS = [...sources('examples'), ...sources('conformance/valid'), ...sources('stdlib')];

interface Observation {
  readonly stage: string;
  readonly status: string | undefined;
  readonly output: readonly string[];
  readonly errorOutput: readonly string[];
  readonly value: unknown;
  readonly failureCode: string | undefined;
}

/** Runs a program held in memory and reports what an observer could see. */
function run(source: string): Observation {
  const result = runProgram('main.vs', createMemoryFileSystem({ 'main.vs': source }));
  const execution = result.execution;
  return {
    stage: result.stage,
    status: execution?.status,
    output: execution?.output ?? [],
    errorOutput: execution?.errorOutput ?? [],
    value: execution?.value,
    failureCode: execution?.failure?.code,
  };
}

describe('semantic preservation', () => {
  it('has a corpus to check', () => {
    expect(CORPUS.length).toBeGreaterThan(20);
  });

  for (const file of CORPUS) {
    it(`keeps the behaviour of ${relative(ROOT, file)}`, () => {
      const source = readFileSync(file, 'utf8');
      const formatted = format(source);
      expect(formatted.ok).toBe(true);

      const before = run(source);
      const after = run(formatted.code);
      expect(after.stage).toBe(before.stage);
      expect(after.status).toBe(before.status);
      expect(after.output).toEqual(before.output);
      expect(after.errorOutput).toEqual(before.errorOutput);
      expect(after.failureCode).toBe(before.failureCode);
      if (before.status === 'returned') expect(after.value).toEqual(before.value);
    });

    it(`is idempotent on ${relative(ROOT, file)}`, () => {
      const once = format(readFileSync(file, 'utf8'));
      expect(once.ok).toBe(true);
      const twice = format(once.code);
      expect(twice.ok).toBe(true);
      expect(twice.code).toBe(once.code);
    });
  }
});

describe('semantic preservation of constructs the corpus does not cover', () => {
  const programs: readonly (readonly [string, string])[] = [
    [
      'nested collections and structs',
      `struct Item {
  name: String
  price: Int

  fn total(quantity: Int) -> Int {
    return self.price * quantity
  }
}

fn main() {
  let items: List<Item> = [Item { name: "a", price: 2 }, Item { name: "b", price: 5 }]
  var sum = 0
  for item in items {
    sum += item.total(3)
  }
  println(String(sum))
  let lookup: Map<String, Int> = Map { "a": 1, "b": 2 }
  println(String(lookup.get("b")))
}
`,
    ],
    [
      'loops with break, continue and ranges',
      `fn main() {
  var total = 0
  for i in 1..=10 {
    if i % 2 == 0 {
      continue
    }
    if i > 7 {
      break
    }
    total += i
  }
  println(String(total))
}
`,
    ],
    [
      'recursion and precedence',
      `fn fib(n: Int) -> Int {
  if n < 2 {
    return n
  }
  return fib(n - 1) + fib(n - 2)
}

fn main() {
  println(String(fib(10)))
  println(String((1 + 2) * 3))
  println(String(1 + 2 * 3))
  println(String(-(1 + 2)))
  println(String(10 - (2 - 1)))
}
`,
    ],
    [
      'exceptions',
      `fn risky(value: Int) -> Int {
  if value < 0 {
    throw Error { message: "negative", code: 3 }
  }
  return value
}

fn main() {
  try {
    println(String(risky(-1)))
  } catch (error: Error) {
    println("caught " + error.message)
  }
  println(String(risky(4)))
}
`,
    ],
  ];

  for (const [name, source] of programs) {
    it(`keeps the behaviour of ${name}`, () => {
      const formatted = format(source);
      expect(formatted.ok).toBe(true);
      const before = run(source);
      const after = run(formatted.code);
      expect(before.status).toBe('returned');
      expect(after.status).toBe('returned');
      expect(after.output).toEqual(before.output);
      expect(after.value).toEqual(before.value);
    });
  }
});
