/**
 * The vsc command line, driven through runCli with real files in a temporary directory.
 *
 * Every command goes through the same pipeline the library exposes, so these tests cover what a
 * user actually gets: exit codes, messages, artifacts, and the guarantee that check and build never
 * run a program.
 */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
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

/** A directory holding the given files, keyed by relative path. */
function project(files: Readonly<Record<string, string>>): string {
  const directory = mkdtempSync(join(tmpdir(), 'vsc-cli-'));
  for (const [path, contents] of Object.entries(files)) {
    const absolute = join(directory, path);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, contents, 'utf8');
  }
  return directory;
}

const MAIN = (body: string): string => `fn main() {\n${body}}\n`;

describe('vsc help and version', () => {
  const cwd = tmpdir();

  it('prints usage for help', () => {
    const result = run(['help'], cwd);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain('vsc 0.1.0');
    expect(result.stdout).toContain('vsc run <file|directory>');
    expect(result.stdout).toContain('exit codes');
  });

  it('treats --help and -h as help', () => {
    expect(run(['--help'], cwd).stdout).toContain('vsc init');
    expect(run(['-h'], cwd).stdout).toContain('vsc init');
  });

  it('prints usage and a usage exit code when there is no command', () => {
    const result = run([], cwd);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stdout).toContain('usage:');
  });

  it('prints the version', () => {
    const result = run(['version'], cwd);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toBe('vsc 0.1.0\n');
    expect(run(['--version'], cwd).stdout).toBe('vsc 0.1.0\n');
    expect(run(['-V'], cwd).stdout).toBe('vsc 0.1.0\n');
  });
});

describe('vsc argument validation', () => {
  const cwd = tmpdir();

  it('rejects an unknown command', () => {
    const result = run(['teleport'], cwd);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain("unknown command 'teleport'");
    expect(result.stderr).toContain('vsc help');
  });

  it('rejects an unknown option', () => {
    const result = run(['run', 'main.vs', '--fast'], cwd);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain("unknown option '--fast'");
  });

  it('rejects --out without a path', () => {
    const result = run(['build', 'main.vs', '--out'], cwd);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('--out needs a path');
  });

  it('rejects a --max-steps that is not a positive whole number', () => {
    for (const value of ['0', '-5', 'lots']) {
      const result = run(['run', 'main.vs', '--max-steps', value], cwd);
      expect(result.code).toBe(EXIT_USAGE);
      expect(result.stderr).toContain('positive whole number');
    }
  });

  it('requires a target for check, run and build', () => {
    for (const command of ['check', 'run', 'build']) {
      const result = run([command], cwd);
      expect(result.code).toBe(EXIT_USAGE);
      expect(result.stderr).toContain('expected a file or a project directory');
    }
  });

  it('reports a target that does not exist', () => {
    const result = run(['run', 'nowhere.vs'], cwd);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain("'nowhere.vs' does not exist");
  });

  it('rejects a directory with no vsc.json and no .vs suffix', () => {
    const directory = project({ 'notes.txt': 'hello' });
    const result = run(['check', directory], directory);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('is not a .vs file and has no vsc.json');
  });

  it('rejects an init with more than one directory', () => {
    const result = run(['init', 'a', 'b'], tmpdir());
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('expected at most one directory');
  });
});

describe('vsc init', () => {
  it('creates a project that runs', () => {
    const parent = mkdtempSync(join(tmpdir(), 'vsc-init-'));
    const result = run(['init', 'demo'], parent);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain('Created demo');

    const directory = join(parent, 'demo');
    expect(existsSync(join(directory, 'vsc.json'))).toBe(true);
    expect(existsSync(join(directory, 'src', 'main.vs'))).toBe(true);
    expect(existsSync(join(directory, 'src', 'greeting.vs'))).toBe(true);

    const config = JSON.parse(readFileSync(join(directory, 'vsc.json'), 'utf8')) as {
      name: string;
      entry: string;
    };
    expect(config.name).toBe('demo');
    expect(config.entry).toBe('src/main.vs');

    const executed = run(['run', '.'], directory);
    expect(executed.code).toBe(EXIT_OK);
    expect(executed.stdout).toBe('Hello, world!\nHello, VScript!\n');
  });

  it('initializes the current directory', () => {
    const directory = mkdtempSync(join(tmpdir(), 'vsc-init-here-'));
    const result = run(['init'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(existsSync(join(directory, 'vsc.json'))).toBe(true);
  });

  it('refuses to overwrite an existing project', () => {
    const directory = project({ 'vsc.json': '{}\n' });
    const result = run(['init', '.'], directory);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('already contains vsc.json');
  });
});

describe('vsc check', () => {
  it('reports a clean single file', () => {
    const directory = project({ 'main.vs': MAIN('  println("hi")') });
    const result = run(['check', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain('main.vs: no errors');
    expect(result.stderr).toBe('');
  });

  it('reports a type error with its location and code', () => {
    const directory = project({
      'main.vs': MAIN('  let a: Int = "one"'),
    });
    const result = run(['check', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('main.vs:2:16: error[VSC3002]');
    expect(result.stderr).toContain('expected Int, found String');
  });

  it('reports a syntax error', () => {
    const directory = project({ 'main.vs': 'fn main( {\n' });
    const result = run(['check', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toMatch(/error\[VSC2\d{3}\]/);
  });

  it('checks a project directory through vsc.json', () => {
    const directory = project({
      'vsc.json': JSON.stringify({ name: 'p', entry: 'src/main.vs' }),
      'src/main.vs': 'import "helper" as helper\n' + MAIN('  println(helper.name())'),
      'src/helper.vs': 'export fn name() -> String { return "helper" }\n',
    });
    const result = run(['check', '.'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain('main.vs: no errors');
  });

  it('reports a missing import', () => {
    const directory = project({
      'main.vs': 'import "nowhere" as nowhere\n' + MAIN('  println("x")'),
    });
    const result = run(['check', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('VSC4003');
  });

  it('reports a circular import', () => {
    const directory = project({
      'main.vs': 'import "a" as a\n' + MAIN('  println("x")'),
      'a.vs': 'import "b" as b\nexport fn one() -> Int { return 1 }\n',
      'b.vs': 'import "a" as a\nexport fn two() -> Int { return 2 }\n',
    });
    const result = run(['check', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('VSC4002');
  });

  it('reports a duplicate alias', () => {
    const directory = project({
      'main.vs': 'import "a" as same\nimport "b" as same\n' + MAIN('  println("x")'),
      'a.vs': 'export fn one() -> Int { return 1 }\n',
      'b.vs': 'export fn two() -> Int { return 2 }\n',
    });
    const result = run(['check', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('VSC4004');
  });

  it('reports access to a private symbol', () => {
    const directory = project({
      'main.vs': 'import "helper" as helper\n' + MAIN('  println(String(helper.hidden()))'),
      'helper.vs': 'fn hidden() -> Int { return 1 }\n',
    });
    const result = run(['check', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stderr).toContain('VSC4001');
  });
});

describe('vsc run', () => {
  it('executes a single file', () => {
    const directory = project({ 'main.vs': MAIN('  println("hello")') });
    const result = run(['run', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toBe('hello\n');
  });

  it('executes a program that imports a module', () => {
    const directory = project({
      'main.vs': 'import "helper" as helper\n' + MAIN('  println(helper.greeting())'),
      'helper.vs': 'export fn greeting() -> String { return "from helper" }\n',
    });
    const result = run(['run', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toBe('from helper\n');
  });

  it('executes a program that imports the standard library', () => {
    const directory = project({
      'main.vs': 'import "std/math" as math\n' + MAIN('  println(String(math.sqrt(81.0)))'),
    });
    const result = run(['run', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toBe('9.0\n');
  });

  it('reports a runtime error with its location and fails with exit code 1', () => {
    const directory = project({
      'main.vs': MAIN('  let zero = 0\n  println(String(1 / zero))'),
    });
    const result = run(['run', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_PROGRAM_FAILED);
    expect(result.stderr).toContain('runtime error[VSC5002]');
    expect(result.stderr).toMatch(/^3:\d+: runtime error\[VSC5002\]/);
  });

  it('reports an uncaught error', () => {
    const directory = project({
      'main.vs': MAIN('  throw Error { message: "boom", code: 7 }'),
    });
    const result = run(['run', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_PROGRAM_FAILED);
    expect(result.stderr).toContain('uncaught error');
  });

  it('enforces --max-steps', () => {
    const directory = project({
      'main.vs': MAIN('  var i = 0\n  while true {\n    i += 1\n  }'),
    });
    const result = run(['run', 'main.vs', '--max-steps', '200'], directory);
    expect(result.code).toBe(EXIT_PROGRAM_FAILED);
    expect(result.stderr).toContain('VSC5006');
  });

  it('does not execute a program that fails type checking', () => {
    const directory = project({
      'main.vs': MAIN('  println("before")\n  let bad: Int = "text"'),
    });
    const result = run(['run', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_USAGE);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('VSC3002');
  });
});

describe('vsc build', () => {
  it('writes a bytecode artifact and validates it', () => {
    const directory = project({ 'main.vs': MAIN('  println("built")') });
    const result = run(['build', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain('Built');
    expect(result.stdout).toContain('1 module(s)');

    const artifact = join(directory, 'build', 'main.vsb');
    expect(existsSync(artifact)).toBe(true);
    const decoded = JSON.parse(readFileSync(artifact, 'utf8')) as {
      formatVersion: number;
      modules: unknown[];
    };
    expect(decoded.formatVersion).toBe(1);
    expect(decoded.modules).toHaveLength(1);
  });

  it('honours --out', () => {
    const directory = project({ 'main.vs': MAIN('  println("built")') });
    const result = run(['build', 'main.vs', '--out', 'out/custom.vsb'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(existsSync(join(directory, 'out', 'custom.vsb'))).toBe(true);
  });

  it('builds a project directory', () => {
    const directory = project({
      'vsc.json': JSON.stringify({ name: 'p', entry: 'src/main.vs' }),
      'src/main.vs': 'import "helper" as helper\n' + MAIN('  println(helper.name())'),
      'src/helper.vs': 'export fn name() -> String { return "helper" }\n',
    });
    const result = run(['build', '.'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(existsSync(join(directory, 'build', 'main.vsb'))).toBe(true);
    expect(result.stdout).toContain('2 module(s)');
  });

  it('refuses to build a program that does not compile', () => {
    const directory = project({ 'main.vs': MAIN('  let bad: Int = "text"') });
    const result = run(['build', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_USAGE);
    expect(existsSync(join(directory, 'build', 'main.vsb'))).toBe(false);
  });
});

describe('check and build never execute the program', () => {
  const SIDE_EFFECT = MAIN('  println("SIDE EFFECT")\n  eprintln("SIDE EFFECT")');

  it('check prints no program output', () => {
    const directory = project({ 'main.vs': SIDE_EFFECT });
    const result = run(['check', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).not.toContain('SIDE EFFECT');
    expect(result.stderr).not.toContain('SIDE EFFECT');
  });

  it('build prints no program output', () => {
    const directory = project({ 'main.vs': SIDE_EFFECT });
    const result = run(['build', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).not.toContain('SIDE EFFECT');
    expect(result.stderr).not.toContain('SIDE EFFECT');
  });

  it('check does not run a program that would fail at runtime', () => {
    const directory = project({
      'main.vs': MAIN('  let zero = 0\n  println(String(1 / zero))'),
    });
    const result = run(['check', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stderr).not.toContain('VSC5002');
  });

  it('run still executes the same program', () => {
    const directory = project({ 'main.vs': SIDE_EFFECT });
    const result = run(['run', 'main.vs'], directory);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toContain('SIDE EFFECT');
    expect(result.stderr).toContain('SIDE EFFECT');
  });
});

describe('working directories', () => {
  it('runs the same project from its own directory and from a parent', () => {
    const root = project({
      'demo/vsc.json': JSON.stringify({ name: 'demo', entry: 'src/main.vs' }),
      'demo/src/main.vs': MAIN('  println("located")'),
    });
    const inside = run(['run', '.'], join(root, 'demo'));
    expect(inside.code).toBe(EXIT_OK);
    expect(inside.stdout).toBe('located\n');

    const outside = run(['run', 'demo'], root);
    expect(outside.code).toBe(EXIT_OK);
    expect(outside.stdout).toBe('located\n');

    const deep = run(['run', join(root, 'demo', 'src', 'main.vs')], tmpdir());
    expect(deep.code).toBe(EXIT_OK);
    expect(deep.stdout).toBe('located\n');
  });

  it('resolves imports relative to the file, not the working directory', () => {
    const root = project({
      'app/vsc.json': JSON.stringify({ name: 'app', entry: 'src/main.vs' }),
      'app/src/main.vs': 'import "nested/helper" as helper\n' + MAIN('  println(helper.value())'),
      'app/src/nested/helper.vs': 'export fn value() -> String { return "nested" }\n',
    });
    const result = run(['run', 'app'], root);
    expect(result.code).toBe(EXIT_OK);
    expect(result.stdout).toBe('nested\n');
  });
});
