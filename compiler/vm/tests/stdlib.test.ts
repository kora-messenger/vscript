/**
 * The runtime against the documented contracts.
 *
 * specification/STDLIB.md is normative, so this test parses its method tables and fails when the
 * VM and the document disagree in either direction.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { builtinNames } from '@vscript/vm';

const document = readFileSync(
  fileURLToPath(new URL('../../../specification/STDLIB.md', import.meta.url)),
  'utf8',
);

const PREFIX: Readonly<Record<string, string>> = {
  String: 'string',
  Int: 'int',
  Float: 'float',
  Bool: 'bool',
  'List<T>': 'list',
  'Map<K, V>': 'map',
};

/** Method names documented for each receiver type. */
function documentedMethods(): Map<string, string[]> {
  const methods = new Map<string, string[]>();
  const sections = document.split(/^### /m);
  for (const section of sections) {
    const heading = /^4\.\d+ `([^`]+)`/m.exec(section);
    if (heading === null) continue;
    const type = heading[1];
    if (type === undefined) continue;
    const prefix = PREFIX[type];
    if (prefix === undefined) continue;
    const names: string[] = [];
    for (const line of section.split('\n')) {
      const row = /^\|\s*`([A-Za-z]+)\(/.exec(line);
      if (row !== null && row[1] !== undefined) names.push(`${prefix}.${row[1]}`);
    }
    methods.set(type, names.sort());
  }
  return methods;
}

describe('standard library contracts', () => {
  const documented = documentedMethods();
  const runtime = new Set(builtinNames());

  it('documents a table for every receiver type', () => {
    expect([...documented.keys()].sort()).toEqual([
      'Bool',
      'Float',
      'Int',
      'List<T>',
      'Map<K, V>',
      'String',
    ]);
  });

  for (const [type, names] of documented) {
    it(`implements every ${type} method the specification lists`, () => {
      const missing = names.filter((name) => !runtime.has(name));
      expect(missing).toEqual([]);
    });
  }

  it('implements nothing the specification does not list', () => {
    const documentedNames = new Set([...documented.values()].flat());
    const extras = [...runtime].filter(
      (name) => !documentedNames.has(name) && !['print', 'println', 'eprintln'].includes(name),
    );
    expect(extras).toEqual([]);
  });

  it('documents the prelude print functions', () => {
    expect(runtime.has('print')).toBe(true);
    expect(runtime.has('println')).toBe(true);
    expect(runtime.has('eprintln')).toBe(true);
  });
});
