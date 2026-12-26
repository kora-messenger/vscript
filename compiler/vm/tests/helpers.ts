/** Shared helpers: run a source string and read the result. */

import { runProgram, runSource, stdout, type RunOptions, type RunResult } from '@vscript/vm';
import { createMemoryFileSystem } from '@vscript/modules';

export function run(source: string, options: RunOptions = {}): RunResult {
  return runSource(source, options);
}

export function runFiles(
  files: Record<string, string>,
  entry = 'main.vs',
  options: RunOptions = {},
): RunResult {
  return runProgram(entry, createMemoryFileSystem(files), options);
}

/** Program source wrapped in a main function. */
export function main(body: string): string {
  return `fn main() {\n${body}\n}\n`;
}

/** The concatenated standard output of a program that must have run. */
export function output(result: RunResult): string {
  return stdout(result);
}

export function failureCode(result: RunResult): string | undefined {
  return result.execution?.failure?.code;
}

export function status(result: RunResult): string | undefined {
  return result.execution?.status;
}
