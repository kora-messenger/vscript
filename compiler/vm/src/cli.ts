#!/usr/bin/env node
/**
 * vsc-run: compile, validate and execute a VScript source file.
 *
 * Exit codes: 0 the program returned, 1 it ended on an uncaught error or a runtime fault,
 * 2 it never ran because analysis, compilation or validation failed.
 */

import { readFileSync } from 'node:fs';

import { runFile } from './run.js';

function main(argv: readonly string[]): number {
  const path = argv[0];
  if (path === undefined) {
    process.stderr.write('usage: vsc-run <file.vs>\n');
    return 2;
  }

  let result;
  try {
    readFileSync(path);
    result = runFile(path, {
      onOutput: (text) => process.stdout.write(text),
      onErrorOutput: (text) => process.stderr.write(text),
    });
  } catch (error) {
    process.stderr.write(
      `cannot read ${path}: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    return 2;
  }

  if (result.stage !== 'execute') {
    for (const diagnostic of result.diagnostics) {
      const where = `${diagnostic.span.start.line}:${diagnostic.span.start.column}`;
      process.stderr.write(
        `${path}:${where}: ${diagnostic.severity}[${diagnostic.code}]: ${diagnostic.message}\n`,
      );
    }
    return 2;
  }

  const execution = result.execution;
  if (execution === undefined) return 2;

  if (execution.status === 'returned') return 0;
  if (execution.status === 'threw') {
    process.stderr.write(
      `uncaught error: ${execution.thrown === undefined ? 'unknown' : JSON.stringify(execution.thrown)}\n`,
    );
    return 1;
  }
  const failure = execution.failure;
  if (failure !== undefined) {
    const where =
      failure.location === undefined ? '' : `${failure.location.line}:${failure.location.column}: `;
    process.stderr.write(`${where}runtime error[${failure.code}]: ${failure.message}\n`);
  }
  return 1;
}

// A closed pipe (for example `vsc-run file.vs | head`) is not an error for a CLI.
for (const stream of [process.stdout, process.stderr]) {
  stream.on('error', (error: NodeJS.ErrnoException) => {
    if (error.code === 'EPIPE') process.exit(0);
    throw error;
  });
}

process.exitCode = main(process.argv.slice(2));
