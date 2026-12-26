/**
 * The whole pipeline against the real programs in the repository.
 *
 * A file counts as executed only when the pipeline reached 'execute' and the VM returned. Library
 * modules have no `main`, so they are asserted to report exactly that instead.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { runFile } from '@vscript/vm';

const root = fileURLToPath(new URL('../../../', import.meta.url));

function walk(directory: string, found: string[] = []): string[] {
  for (const entry of readdirSync(directory).sort()) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) walk(path, found);
    else if (entry.endsWith('.vs')) found.push(path);
  }
  return found;
}

const programs = [...walk(join(root, 'examples')), ...walk(join(root, 'conformance/valid'))].sort();

describe('every valid program', () => {
  it('is found', () => {
    expect(programs.length).toBeGreaterThanOrEqual(21);
  });

  for (const path of programs) {
    const name = path.slice(root.length);
    const source = readFileSync(path, 'utf8');
    const isLibrary = !/^\s*(export\s+)?fn\s+main\s*\(/m.test(source);

    it(`${isLibrary ? 'reports no entry point for' : 'executes'} ${name}`, () => {
      const result = runFile(path);
      if (isLibrary) {
        expect(result.stage).toBe('execute');
        expect(result.execution?.status).toBe('faulted');
        expect(result.execution?.failure?.code).toBe('VSC6002');
        return;
      }
      expect(result.stage).toBe('execute');
      expect(result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error')).toEqual(
        [],
      );
      expect(result.execution?.status).toBe('returned');
      expect(result.execution?.steps).toBeGreaterThan(0);
    });
  }
});

describe('program output', () => {
  const runNamed = (name: string): string =>
    (runFile(join(root, name)).execution?.output ?? []).join('');

  it('prints the greeting', () => {
    expect(runNamed('examples/hello.vs')).toBe('Hello, VScript.\n');
  });

  it('runs a program that imports another module', () => {
    expect(runNamed('examples/modules/main.vs')).toBe('area: 49\n');
  });

  it('runs the FizzBuzz example through the whole pipeline', () => {
    const text = runNamed('examples/fizzbuzz.vs');
    expect(text.split('\n').slice(0, 5)).toEqual(['1', '2', 'Fizz', '4', 'Buzz']);
  });

  it('runs collections with maps, iteration and nullable results', () => {
    const text = runNamed('examples/collections.vs');
    expect(text).toContain('longest name: edsger');
    expect(text).toContain('grace is 85');
    expect(text).toContain('ada: 36');
  });

  it('runs structs with methods and enums', () => {
    const text = runNamed('examples/structs.vs');
    expect(text).toContain('scaled: 6, 8');
  });

  it('is deterministic: the same program prints the same thing twice', () => {
    const first = runFile(join(root, 'examples/fizzbuzz.vs')).execution;
    const second = runFile(join(root, 'examples/fizzbuzz.vs')).execution;
    expect(first?.output).toEqual(second?.output);
    expect(first?.steps).toBe(second?.steps);
  });
});
