/** `vsc fmt`: printing, writing, checking, and refusing to touch what it cannot parse. */

import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { EXIT_OK, EXIT_PROGRAM_FAILED, EXIT_USAGE, runCli } from '../src/index.js';

interface Run {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

function run(args: readonly string[], cwd: string): Run {
  const out: string[] = [];
  const err: string[] = [];
  const code = runCli(args, {
    stdout: (text) => out.push(text),
    stderr: (text) => err.push(text),
    cwd,
  });
  return { code, stdout: out.join(''), stderr: err.join('') };
}

function project(files: Readonly<Record<string, string>>): string {
  const directory = mkdtempSync(join(tmpdir(), 'vsc-fmt-'));
  for (const [path, contents] of Object.entries(files)) {
    const absolute = join(directory, path);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, contents, 'utf8');
  }
  return directory;
}

const MESSY = 'fn   main( ) {\n      let x:Int=1+2\n  println( String(x) )\n}\n';
const CLEAN = 'fn main() {\n  let x: Int = 1 + 2\n  println(String(x))\n}\n';

describe('vsc fmt, printing', () => {
  it('prints the formatted source of one file', () => {
    const directory = project({ 'main.vs': MESSY });
    const result = run(['fmt', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toBe(CLEAN);
  });

  it('prints an already formatted file unchanged', () => {
    const directory = project({ 'main.vs': CLEAN });
    const result = run(['fmt', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toBe(CLEAN);
  });

  it('does not modify the file when printing', () => {
    const directory = project({ 'main.vs': MESSY });
    run(['fmt', 'main.vs'], directory);
    expect(readFileSync(join(directory, 'main.vs'), 'utf8')).toBe(MESSY);
  });

  it('reports a syntax error and leaves the file alone', () => {
    const directory = project({ 'main.vs': 'fn main( {\n' });
    const result = run(['fmt', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('error[VSC2008]');
    expect(result.stdout).toBe('');
    expect(readFileSync(join(directory, 'main.vs'), 'utf8')).toBe('fn main( {\n');
  });
});

describe('vsc fmt --check', () => {
  it('succeeds on a formatted file', () => {
    const directory = project({ 'main.vs': CLEAN });
    const result = run(['fmt', 'main.vs', '--check'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain('already formatted');
  });

  it('fails on a file that would change, without touching it', () => {
    const directory = project({ 'main.vs': MESSY });
    const result = run(['fmt', 'main.vs', '--check'], directory);
    expect(result.code).toBe(EXIT_PROGRAM_FAILED);
    expect(result.stderr).toContain('is not formatted');
    expect(readFileSync(join(directory, 'main.vs'), 'utf8')).toBe(MESSY);
  });

  it('checks a whole project', () => {
    const directory = project({
      'vsc.json': JSON.stringify({ name: 'p', entry: 'src/main.vs' }),
      'src/main.vs': CLEAN,
      'src/clean.vs': 'export fn one() -> Int {\n  return 1\n}\n',
      'src/messy.vs': 'export fn two()->Int{return 2}\n',
    });
    const result = run(['fmt', '.', '--check'], directory);
    expect(result.code).toBe(EXIT_PROGRAM_FAILED);
    expect(result.stderr).toContain('messy.vs is not formatted');
    expect(result.stderr).not.toContain('main.vs is not formatted');
  });
});

describe('vsc fmt --write', () => {
  it('rewrites a messy file and reports it', () => {
    const directory = project({ 'main.vs': MESSY });
    const result = run(['fmt', 'main.vs', '--write'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain('formatted main.vs');
    expect(readFileSync(join(directory, 'main.vs'), 'utf8')).toBe(CLEAN);
  });

  it('leaves a formatted file untouched and says so', () => {
    const directory = project({ 'main.vs': CLEAN });
    const result = run(['fmt', 'main.vs', '--write'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain('already formatted');
    expect(readFileSync(join(directory, 'main.vs'), 'utf8')).toBe(CLEAN);
  });

  it('formats every file of a project, including nested directories', () => {
    const directory = project({
      'vsc.json': JSON.stringify({ name: 'p', entry: 'src/main.vs' }),
      'src/main.vs': MESSY,
      'src/deep/helper.vs': 'export fn two()->Int{return 2}\n',
      'build/main.vsb': '{"formatVersion":1}',
    });
    const result = run(['fmt', '.', '--write'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(readFileSync(join(directory, 'src', 'main.vs'), 'utf8')).toBe(CLEAN);
    expect(readFileSync(join(directory, 'src', 'deep', 'helper.vs'), 'utf8')).toBe(
      'export fn two() -> Int {\n  return 2\n}\n',
    );
    // Build output is not source and must not be rewritten.
    expect(readFileSync(join(directory, 'build', 'main.vsb'), 'utf8')).toBe('{"formatVersion":1}');
  });

  it('keeps a formatted project runnable', () => {
    const directory = project({
      'vsc.json': JSON.stringify({ name: 'p', entry: 'src/main.vs' }),
      'src/main.vs': 'import "helper" as helper\nfn main( ) {\n      println(helper.two()) }\n',
      'src/helper.vs': 'export fn two()->String{return "2"}\n',
    });
    expect(run(['fmt', '.', '--write'], directory).code).toBe(EXIT_OK);
    const executed = run(['run', '.'], directory);
    expect(executed.code).toBe(EXIT_OK);
    expect(executed.stdout).toBe('2\n');
  });

  it('stops with a usage exit code when a file cannot be parsed, formatting the rest', () => {
    const directory = project({
      'vsc.json': JSON.stringify({ name: 'p', entry: 'src/main.vs' }),
      'src/main.vs': MESSY,
      'src/broken.vs': 'fn broken( {\n',
    });
    const result = run(['fmt', '.', '--write'], directory);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('error[VSC2008]');
    expect(readFileSync(join(directory, 'src', 'main.vs'), 'utf8')).toBe(CLEAN);
  });
});

describe('vsc fmt argument handling', () => {
  it('requires a target', () => {
    const result = run(['fmt'], tmpdir());
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('expected a file or a project directory');
  });

  it('refuses two targets', () => {
    const result = run(['fmt', 'a.vs', 'b.vs'], tmpdir());
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('expected one target');
  });

  it('refuses --write with --check', () => {
    const result = run(['fmt', 'a.vs', '--write', '--check'], tmpdir());
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('cannot be combined');
  });

  it('reports a missing target', () => {
    const result = run(['fmt', 'nowhere.vs'], tmpdir());
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('does not exist');
  });

  it('rejects a directory that is not a project', () => {
    const directory = project({ 'notes.txt': 'x' });
    const result = run(['fmt', directory], directory);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('has no vsc.json');
  });

  it('rejects a file that is not .vs', () => {
    const directory = project({ 'notes.txt': 'x' });
    const result = run(['fmt', 'notes.txt'], directory);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('is not a .vs file');
  });

  it('reports a project with no sources', () => {
    const directory = project({ 'vsc.json': JSON.stringify({ name: 'p', entry: 'src/main.vs' }) });
    const result = run(['fmt', '.'], directory);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('no .vs files');
  });

  it('appears in the help text', () => {
    const result = run(['help'], tmpdir());
    expect(result.stdout).toContain('vsc fmt <file|directory>');
    expect(result.stdout).toContain('--write');
    expect(result.stdout).toContain('--check');
  });
});
