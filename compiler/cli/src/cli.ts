/**
 * The `vsc` command line.
 *
 * Every command goes through the same pipeline the library exposes, so the CLI cannot accept a
 * program the compiler would reject, and nothing is executed without validation. All output goes
 * through the injected streams, which is what makes the commands testable without a subprocess.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import { serializeProgram } from '@vscript/bytecode';
import { format } from '@vscript/formatter';
import type { Diagnostic } from '@vscript/lexer';
import { createDiskFileSystem } from '@vscript/modules';
import { runProgram, type RunResult } from '@vscript/vm';

export const CLI_VERSION = '0.1.0';
export const CLI_NAME = 'vsc';

export interface CliIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
  readonly cwd: string;
}

/** Exit codes: 0 success, 1 the program failed, 2 the command or the program never ran. */
export const EXIT_OK = 0;
export const EXIT_PROGRAM_FAILED = 1;
export const EXIT_USAGE = 2;

const USAGE = `vsc ${CLI_VERSION} - the VScript toolchain

usage:
  vsc init [directory]           create a project with a starter program
  vsc check <file|directory>     parse, resolve and type-check, without running
  vsc run <file|directory>       compile, validate and execute
  vsc build <file|directory>     compile to build/<name>.vsb
  vsc fmt <file|directory>       format source; --write to save, --check to verify
  vsc help                       show this text
  vsc version                    show the version

options:
  --out <path>                   where build writes its artifact
  --max-steps <count>            instruction limit for run (default 5000000)
  --write                        fmt: rewrite files in place
  --check                        fmt: report files that are not formatted

exit codes:
  0  success
  1  the program failed (runtime error, uncaught error, or limit reached)
  1  fmt --check: at least one file is not formatted
  2  the command was invalid, or the program did not compile, parse or validate
`;

interface ProjectConfig {
  readonly name?: string;
  readonly entry?: string;
}

const STARTER_MAIN = `import "greeting" as greeting

fn main() {
  println(greeting.hello("world"))
  println(greeting.hello("VScript"))
}
`;

const STARTER_GREETING = `// A module is a file. Export what other modules may use.
export fn hello(name: String) -> String {
  return "Hello, " + name + "!"
}
`;

function configPath(directory: string): string {
  return join(directory, 'vsc.json');
}

function readConfig(directory: string): ProjectConfig | undefined {
  const path = configPath(directory);
  if (!existsSync(path)) return undefined;
  try {
    return JSON.parse(readFileSync(path, 'utf8')) as ProjectConfig;
  } catch {
    return undefined;
  }
}

/** The file a command works on, and the directory that project's imports resolve from. */
interface Target {
  readonly entryPath: string;
  readonly directory: string;
}

function resolveTarget(argument: string, cwd: string): Target | string {
  const absolute = resolve(cwd, argument);
  if (!existsSync(absolute)) return `'${argument}' does not exist`;
  const config = readConfig(absolute);
  if (config !== undefined) {
    const entry = config.entry ?? 'src/main.vs';
    const entryPath = join(absolute, entry);
    if (!existsSync(entryPath)) return `'${entry}' from vsc.json does not exist`;
    return { entryPath, directory: absolute };
  }
  if (existsSync(join(absolute, 'vsc.json'))) {
    return `vsc.json in '${argument}' is not valid JSON`;
  }
  if (!argument.endsWith('.vs')) {
    return `'${argument}' is not a .vs file and has no vsc.json`;
  }
  return { entryPath: absolute, directory: dirname(absolute) };
}

function formatDiagnostic(diagnostic: Diagnostic, entryName: string): string {
  const { line, column } = diagnostic.span.start;
  return `${entryName}:${line}:${column}: ${diagnostic.severity}[${diagnostic.code}]: ${diagnostic.message}`;
}

function reportDiagnostics(diagnostics: readonly Diagnostic[], entryName: string, io: CliIo): void {
  for (const diagnostic of diagnostics) {
    const line = formatDiagnostic(diagnostic, entryName);
    if (diagnostic.severity === 'error') io.stderr(`${line}\n`);
    else io.stderr(`${line}\n`);
  }
}

/** The whole pipeline for one target, with execution left to the caller. */
function pipeline(
  target: Target,
  io: CliIo,
  options: { execute: boolean; maxSteps?: number | undefined },
): RunResult {
  // MODULES.md §2: a specifier resolves relative to the importing file, so the graph is rooted at
  // the entry file's own directory rather than at the project root.
  const entryName = basename(target.entryPath);
  return runProgram(entryName, createDiskFileSystem(dirname(target.entryPath)), {
    execute: options.execute,
    onOutput: io.stdout,
    onErrorOutput: io.stderr,
    ...(options.maxSteps === undefined ? {} : { maxSteps: options.maxSteps }),
  });
}

function commandInit(argument: string | undefined, io: CliIo): number {
  const directory = resolve(io.cwd, argument ?? '.');
  const config = configPath(directory);
  if (existsSync(config)) {
    io.stderr(`${CLI_NAME}: '${argument ?? '.'}' already contains vsc.json\n`);
    return EXIT_USAGE;
  }
  const name = basename(directory);
  mkdirSync(join(directory, 'src'), { recursive: true });
  writeFileSync(
    config,
    `${JSON.stringify({ name, version: '0.1.0', entry: 'src/main.vs' }, null, 2)}\n`,
    'utf8',
  );
  writeFileSync(join(directory, 'src', 'main.vs'), STARTER_MAIN, 'utf8');
  writeFileSync(join(directory, 'src', 'greeting.vs'), STARTER_GREETING, 'utf8');
  io.stdout(`Created ${name} in ${directory}\n`);
  io.stdout('  vsc.json\n  src/main.vs\n  src/greeting.vs\n');
  io.stdout(`Next: cd ${argument ?? '.'} && ${CLI_NAME} run .\n`);
  return EXIT_OK;
}

function commandCheck(argument: string | undefined, io: CliIo): number {
  if (argument === undefined) {
    io.stderr(`${CLI_NAME} check: expected a file or a project directory\n`);
    return EXIT_USAGE;
  }
  const target = resolveTarget(argument, io.cwd);
  if (typeof target === 'string') {
    io.stderr(`${CLI_NAME} check: ${target}\n`);
    return EXIT_USAGE;
  }
  const result = pipeline(target, io, { execute: false });
  if (result.stage !== 'checked') {
    reportDiagnostics(result.diagnostics, basename(target.entryPath), io);
    return EXIT_USAGE;
  }
  reportDiagnostics(result.diagnostics, basename(target.entryPath), io);
  io.stdout(`${basename(target.entryPath)}: no errors\n`);
  return EXIT_OK;
}

function commandRun(argument: string | undefined, options: RunOptions, io: CliIo): number {
  if (argument === undefined) {
    io.stderr(`${CLI_NAME} run: expected a file or a project directory\n`);
    return EXIT_USAGE;
  }
  const target = resolveTarget(argument, io.cwd);
  if (typeof target === 'string') {
    io.stderr(`${CLI_NAME} run: ${target}\n`);
    return EXIT_USAGE;
  }
  const result = pipeline(target, io, { execute: true, maxSteps: options.maxSteps });
  if (result.stage !== 'execute') {
    reportDiagnostics(result.diagnostics, basename(target.entryPath), io);
    return EXIT_USAGE;
  }
  const execution = result.execution;
  if (execution === undefined) return EXIT_USAGE;
  if (execution.status === 'returned') return EXIT_OK;
  if (execution.status === 'threw') {
    io.stderr(`${CLI_NAME} run: uncaught error\n`);
    return EXIT_PROGRAM_FAILED;
  }
  const failure = execution.failure;
  if (failure !== undefined) {
    const where =
      failure.location === undefined ? '' : `${failure.location.line}:${failure.location.column}: `;
    io.stderr(`${where}runtime error[${failure.code}]: ${failure.message}\n`);
  }
  return EXIT_PROGRAM_FAILED;
}

interface RunOptions {
  readonly maxSteps?: number | undefined;
}

function commandBuild(argument: string | undefined, out: string | undefined, io: CliIo): number {
  if (argument === undefined) {
    io.stderr(`${CLI_NAME} build: expected a file or a project directory\n`);
    return EXIT_USAGE;
  }
  const target = resolveTarget(argument, io.cwd);
  if (typeof target === 'string') {
    io.stderr(`${CLI_NAME} build: ${target}\n`);
    return EXIT_USAGE;
  }
  const result = pipeline(target, io, { execute: false });
  if (result.stage !== 'checked' || result.program === undefined) {
    reportDiagnostics(result.diagnostics, basename(target.entryPath), io);
    return EXIT_USAGE;
  }
  const program = result.program;

  const name = basename(target.entryPath).replace(/\.vs$/, '.vsb');
  const output = out === undefined ? join(target.directory, 'build', name) : resolve(io.cwd, out);
  mkdirSync(dirname(output), { recursive: true });
  writeFileSync(output, serializeProgram(program), 'utf8');
  const functions = program.modules.reduce((total, module) => total + module.functions.length, 0);
  io.stdout(`Built ${output}\n`);
  io.stdout(`  ${program.modules.length} module(s), ${functions} function(s)\n`);
  return EXIT_OK;
}

export function runCli(argv: readonly string[], io: CliIo): number {
  const [command, ...rest] = argv;

  if (command === undefined || command === 'help' || command === '--help' || command === '-h') {
    io.stdout(USAGE);
    return command === undefined ? EXIT_USAGE : EXIT_OK;
  }
  if (command === 'version' || command === '--version' || command === '-V') {
    io.stdout(`${CLI_NAME} ${CLI_VERSION}\n`);
    return EXIT_OK;
  }

  const positional: string[] = [];
  let out: string | undefined;
  let maxSteps: number | undefined;
  let write = false;
  let check = false;
  for (let index = 0; index < rest.length; index += 1) {
    const argument = rest[index];
    if (argument === undefined) continue;
    if (argument === '--out') {
      out = rest[index + 1];
      if (out === undefined) {
        io.stderr(`${CLI_NAME}: --out needs a path\n`);
        return EXIT_USAGE;
      }
      index += 1;
      continue;
    }
    if (argument === '--max-steps') {
      const raw = rest[index + 1];
      const parsed = raw === undefined ? Number.NaN : Number(raw);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        io.stderr(`${CLI_NAME}: --max-steps needs a positive whole number\n`);
        return EXIT_USAGE;
      }
      maxSteps = parsed;
      index += 1;
      continue;
    }
    if (argument === '--write') {
      write = true;
      continue;
    }
    if (argument === '--check') {
      check = true;
      continue;
    }
    if (argument.startsWith('-')) {
      io.stderr(`${CLI_NAME}: unknown option '${argument}'\n`);
      return EXIT_USAGE;
    }
    positional.push(argument);
  }

  switch (command) {
    case 'init':
      if (positional.length > 1) {
        io.stderr(`${CLI_NAME} init: expected at most one directory\n`);
        return EXIT_USAGE;
      }
      return commandInit(positional[0], io);
    case 'check':
      return commandCheck(positional[0], io);
    case 'run':
      return commandRun(positional[0], { maxSteps }, io);
    case 'build':
      return commandBuild(positional[0], out, io);
    case 'fmt':
      return commandFormat(positional, { write, check }, io);
    default:
      io.stderr(`${CLI_NAME}: unknown command '${command}'\n`);
      io.stderr(`Run '${CLI_NAME} help' for the list of commands.\n`);
      return EXIT_USAGE;
  }
}

/** Every `.vs` file under `directory`, skipping build output and installed packages. */
function sourceFilesIn(directory: string): string[] {
  const found: string[] = [];
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((left, right) =>
      left.name.localeCompare(right.name),
    )) {
      const absolute = join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === 'node_modules' || entry.name === 'build') continue;
        walk(absolute);
      } else if (entry.isFile() && entry.name.endsWith('.vs')) {
        found.push(absolute);
      }
    }
  };
  walk(directory);
  return found;
}

interface FormatFlags {
  readonly write: boolean;
  readonly check: boolean;
}

/**
 * `vsc fmt`. With no flag it prints the formatted source of one file; `--write` saves, `--check`
 * reports files that would change and exits 1. A directory is formatted as a whole project.
 */
function commandFormat(positional: readonly string[], flags: FormatFlags, io: CliIo): number {
  const argument = positional[0];
  if (argument === undefined) {
    io.stderr(`${CLI_NAME}: fmt expected a file or a project directory\n`);
    return EXIT_USAGE;
  }
  if (positional.length > 1) {
    io.stderr(`${CLI_NAME}: fmt expected one target, got ${positional.length}\n`);
    return EXIT_USAGE;
  }
  if (flags.write && flags.check) {
    io.stderr(`${CLI_NAME}: --write and --check cannot be combined\n`);
    return EXIT_USAGE;
  }

  const absolute = resolve(io.cwd, argument);
  if (!existsSync(absolute)) {
    io.stderr(`${CLI_NAME}: '${argument}' does not exist\n`);
    return EXIT_USAGE;
  }
  const isDirectory = statSync(absolute).isDirectory();
  if (isDirectory && readConfig(absolute) === undefined) {
    io.stderr(`${CLI_NAME}: '${argument}' has no vsc.json, so it is not a project\n`);
    return EXIT_USAGE;
  }
  if (!isDirectory && !argument.endsWith('.vs')) {
    io.stderr(`${CLI_NAME}: '${argument}' is not a .vs file\n`);
    return EXIT_USAGE;
  }
  const files = isDirectory ? sourceFilesIn(absolute) : [absolute];
  if (files.length === 0) {
    io.stderr(`${CLI_NAME}: no .vs files in '${argument}'\n`);
    return EXIT_USAGE;
  }

  const showResult = !isDirectory && !flags.write && !flags.check;
  let changed = 0;
  let failed = 0;

  for (const file of files) {
    const name = isDirectory ? relativeName(absolute, file) : argument;
    const source = readFileSync(file, 'utf8');
    const result = format(source);
    if (!result.ok) {
      failed += 1;
      reportDiagnostics(result.diagnostics, name, io);
      continue;
    }
    if (showResult) {
      // Printing the result is the point of the mode, so it is printed even when nothing changed.
      io.stdout(result.code);
      if (result.code !== source) changed += 1;
      continue;
    }
    if (result.code === source) continue;
    changed += 1;
    if (flags.write) {
      writeFileSync(file, result.code, 'utf8');
      io.stdout(`formatted ${name}\n`);
    } else {
      io.stderr(`${name} is not formatted\n`);
    }
  }

  if (failed > 0) return EXIT_USAGE;
  if (flags.check) {
    if (changed === 0) io.stdout(`${files.length} file(s) already formatted\n`);
    return changed === 0 ? EXIT_OK : EXIT_PROGRAM_FAILED;
  }
  if (flags.write && changed === 0) io.stdout(`${files.length} file(s) already formatted\n`);
  return EXIT_OK;
}

/** A path relative to the project directory, with forward slashes. */
function relativeName(directory: string, file: string): string {
  const base = directory.endsWith('/') ? directory : `${directory}/`;
  return file.startsWith(base) ? file.slice(base.length) : file;
}
