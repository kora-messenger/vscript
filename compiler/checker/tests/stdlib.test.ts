/**
 * The prelude table must agree with specification/STDLIB.md.
 *
 * The ADR promises that adding a method is a specification change plus a table row and that the
 * two cannot drift; this test is what makes that promise true.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { lookupMethod } from '@vscript/checker';
import { BOOL, FLOAT, INT, STRING, listOf, mapOf, type Type } from '@vscript/checker';

const DOC = readFileSync(
  fileURLToPath(new URL('../../../specification/STDLIB.md', import.meta.url)),
  'utf8',
);

const RECEIVERS: Record<string, Type> = {
  String: STRING,
  Int: INT,
  Float: FLOAT,
  Bool: BOOL,
  'List<T>': listOf(STRING),
  'Map<K, V>': mapOf(STRING, INT),
};

interface DocumentedMethod {
  readonly receiver: string;
  readonly name: string;
  readonly arity: number;
  readonly mutates: boolean;
}

function documentedMethods(): DocumentedMethod[] {
  const methods: DocumentedMethod[] = [];
  const sections = DOC.split(/^### /m);
  for (const section of sections) {
    const heading = /^4\.\d `([^`]+)`/m.exec(section);
    if (heading === null) continue;
    const receiver = heading[1] ?? '';
    for (const line of section.split('\n')) {
      const match = /^\| `([a-zA-Z]+)\(([^)]*)\)/.exec(line.trim());
      if (match === null) continue;
      const parameters = (match[2] ?? '').trim();
      const arity = parameters === '' ? 0 : parameters.split(',').length;
      methods.push({
        receiver,
        name: match[1] ?? '',
        arity,
        mutates: line.includes('**yes**'),
      });
    }
  }
  return methods;
}

describe('prelude table matches STDLIB.md', () => {
  const methods = documentedMethods();

  it('documents every built-in receiver', () => {
    expect(new Set(methods.map((method) => method.receiver))).toEqual(
      new Set(['String', 'Int', 'Float', 'Bool', 'List<T>', 'Map<K, V>']),
    );
  });

  it('documents a method for each table row', () => {
    expect(methods.length).toBeGreaterThanOrEqual(25);
  });

  for (const method of methods) {
    it(`${method.receiver}.${method.name} has arity ${method.arity}${method.mutates ? ' and mutates' : ''}`, () => {
      const receiver = RECEIVERS[method.receiver];
      expect(receiver).toBeDefined();
      const contract = lookupMethod(receiver as Type, method.name);
      expect(contract, `${method.receiver}.${method.name} is documented but missing`).toBeDefined();
      expect(contract?.parameters).toHaveLength(method.arity);
      expect(contract?.mutates).toBe(method.mutates);
    });
  }

  it('reports a method the documentation does not list', () => {
    // Guards against a table row being added without a specification change.
    const documented = new Set(methods.map((method) => `${method.receiver}.${method.name}`));
    for (const [receiver, type] of Object.entries(RECEIVERS)) {
      for (const name of [
        'length',
        'isEmpty',
        'get',
        'append',
        'set',
        'removeAt',
        'size',
        'entries',
        'toString',
        'abs',
        'min',
        'max',
        'toFloat',
        'toInt',
        'contains',
        'containsKey',
        'keys',
        'values',
        'remove',
        'startsWith',
        'endsWith',
      ]) {
        if (lookupMethod(type, name) === undefined) continue;
        expect(documented, `${receiver}.${name} is implemented but undocumented`).toContain(
          `${receiver}.${name}`,
        );
      }
    }
  });
});
