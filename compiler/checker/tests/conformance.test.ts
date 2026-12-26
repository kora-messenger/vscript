/**
 * The conformance runner, type-checking part.
 *
 * From Milestone 4 the pipeline covers every category:
 *  - conformance/valid: no error diagnostics;
 *  - conformance/invalid/lexical and /syntax: their declared codes still surface;
 *  - conformance/invalid/type: exactly their declared codes, with no unrelated noise.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { check } from '@vscript/checker';
import {
  createCompositeFileSystem,
  createDiskFileSystem,
  createStandardLibraryFileSystem,
} from '@vscript/modules';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const CONFORMANCE = join(ROOT, 'conformance');

function vsFiles(directory: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(directory).sort()) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) out.push(...vsFiles(path));
    else if (entry.endsWith('.vs')) out.push(path);
  }
  return out;
}

function expectedCodes(text: string): string[] {
  return [...text.matchAll(/EXPECT-ERROR:\s*(VSC\d{4})/g)].map((match) => match[1] ?? '');
}

function checkFile(path: string): { codes: string[]; warnings: string[] } {
  const directory = path.slice(0, path.lastIndexOf('/'));
  const name = path.slice(path.lastIndexOf('/') + 1);
  // `std/...` resolves to the shipped standard library, as it does for the CLI.
  const fs = createCompositeFileSystem(
    createDiskFileSystem(directory),
    createStandardLibraryFileSystem(),
  );
  const result = check(name, fs, { warnUnusedBindings: false });
  return {
    codes: result.diagnostics
      .filter((diagnostic) => diagnostic.severity === 'error')
      .map((diagnostic) => diagnostic.code),
    warnings: result.diagnostics
      .filter((diagnostic) => diagnostic.severity === 'warning')
      .map((diagnostic) => diagnostic.code),
  };
}

describe('conformance: valid programs', () => {
  const files = vsFiles(join(CONFORMANCE, 'valid'));
  it('has programs to check', () => {
    expect(files.length).toBeGreaterThanOrEqual(16);
  });
  for (const path of files) {
    it(path.slice(CONFORMANCE.length + 1), () => {
      expect(checkFile(path).codes).toEqual([]);
    });
  }
});

describe('conformance: examples', () => {
  for (const path of vsFiles(join(ROOT, 'examples'))) {
    it(path.slice(ROOT.length), () => {
      expect(checkFile(path).codes).toEqual([]);
    });
  }
});

describe('conformance: type category is exact', () => {
  const files = vsFiles(join(CONFORMANCE, 'invalid', 'type'));
  it('covers all fifteen declared programs', () => {
    expect(files).toHaveLength(15);
  });
  for (const path of files) {
    it(`${path.slice(CONFORMANCE.length + 1)} reports exactly its declared codes`, () => {
      const declared = expectedCodes(readFileSync(path, 'utf8'));
      expect(declared.length).toBeGreaterThan(0);
      expect(checkFile(path).codes).toEqual(declared);
    });
  }
});

describe('conformance: earlier categories still report through the full pipeline', () => {
  for (const category of ['lexical', 'syntax']) {
    for (const path of vsFiles(join(CONFORMANCE, 'invalid', category))) {
      it(`${category}/${path.slice(path.lastIndexOf('/') + 1)}`, () => {
        const declared = expectedCodes(readFileSync(path, 'utf8'));
        const { codes } = checkFile(path);
        for (const code of declared) expect(codes).toContain(code);
      });
    }
  }
});

describe('determinism', () => {
  it('reports the same codes twice for a project with several mistakes', () => {
    const path = join(CONFORMANCE, 'invalid', 'type', '002_type_mismatch.vs');
    expect(checkFile(path).codes).toEqual(checkFile(path).codes);
  });
});
