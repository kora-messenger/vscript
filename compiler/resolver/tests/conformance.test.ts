/**
 * Semantic conformance: the module category, plus every valid program in the suite.
 *
 * The module category is strict: the error codes reported must be exactly the declared ones, so a
 * parser or resolver that reports extra noise fails here rather than looking healthy.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import {
  createCompositeFileSystem,
  createDiskFileSystem,
  createStandardLibraryFileSystem,
} from '@vscript/modules';
import { analyze } from '../src/index.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const CONFORMANCE = join(ROOT, 'conformance');
const EXAMPLES = join(ROOT, 'examples');

function directories(path: string): string[] {
  return readdirSync(path)
    .filter((entry) => statSync(join(path, entry)).isDirectory())
    .sort();
}

function walk(path: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(path).sort()) {
    const full = join(path, entry);
    if (statSync(full).isDirectory()) found.push(...walk(full));
    else if (entry.endsWith('.vs')) found.push(full);
  }
  return found;
}

function declaredCodes(text: string): string[] {
  const match = /EXPECT-ERROR:\s*([A-Z0-9,\s]+)/.exec(text);
  if (match?.[1] === undefined) return [];
  return match[1]
    .split(',')
    .map((code) => code.trim())
    .filter((code) => code !== '');
}

describe('conformance/invalid/module', () => {
  const cases = directories(join(CONFORMANCE, 'invalid', 'module'));

  it('has module cases to run', () => {
    expect(cases.length).toBeGreaterThanOrEqual(9);
  });

  for (const name of cases) {
    it(`${name} reports exactly its declared codes`, () => {
      const directory = join(CONFORMANCE, 'invalid', 'module', name);
      const expected = declaredCodes(readFileSync(join(directory, 'main.vs'), 'utf8'));
      expect(expected.length, `${name} must declare EXPECT-ERROR`).toBeGreaterThan(0);

      const result = analyze('main.vs', createDiskFileSystem(directory));
      const reported = result.diagnostics
        .filter((diagnostic) => diagnostic.severity === 'error')
        .map((diagnostic) => diagnostic.code);
      expect([...new Set(reported)].sort()).toEqual([...new Set(expected)].sort());
    });
  }
});

describe('conformance/valid', () => {
  const files = walk(join(CONFORMANCE, 'valid'));

  it('has valid programs to check', () => {
    expect(files.length).toBeGreaterThanOrEqual(14);
  });

  for (const file of files) {
    it(`${file.slice(ROOT.length)} resolves with no errors`, () => {
      const directory = join(file, '..');
      // A file's imports resolve relative to that file, including `std/...`.
      const fs = createCompositeFileSystem(
        createDiskFileSystem(directory),
        createStandardLibraryFileSystem(),
      );
      const result = analyze(file.slice(directory.length + 1), fs);
      const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
      expect(errors.map((diagnostic) => `${diagnostic.code}: ${diagnostic.message}`)).toEqual([]);
    });
  }
});

describe('examples', () => {
  const files = walk(EXAMPLES);

  for (const file of files) {
    it(`${file.slice(ROOT.length)} resolves with no errors`, () => {
      const directory = join(file, '..');
      // A file's imports resolve relative to that file, including `std/...`.
      const fs = createCompositeFileSystem(
        createDiskFileSystem(directory),
        createStandardLibraryFileSystem(),
      );
      const result = analyze(file.slice(directory.length + 1), fs);
      const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === 'error');
      expect(errors.map((diagnostic) => `${diagnostic.code}: ${diagnostic.message}`)).toEqual([]);
    });
  }
});
