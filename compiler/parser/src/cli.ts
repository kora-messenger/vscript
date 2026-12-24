/**
 * `vsc-parse`: parse VScript files and print their syntax tree.
 *
 * A development tool, not the `vsc` CLI. Prints the AST, then diagnostics. Exits 1 when a file has
 * syntax errors, 2 on a usage or I/O error.
 *
 * Usage: node compiler/parser/dist/cli.js <file.vs>...
 */

import { readFileSync } from 'node:fs';
import { SourceFile, SourceDecodeError, formatDiagnostic, sortDiagnostics } from '@vscript/lexer';
import { dumpProgram } from '@vscript/ast';
import { parse } from './parser.js';

function main(argv: readonly string[]): number {
  if (argv.length === 0) {
    process.stderr.write('usage: vsc-parse <file.vs> [more.vs ...]\n');
    return 2;
  }

  let status = 0;
  for (const path of argv) {
    let bytes: Uint8Array;
    try {
      bytes = readFileSync(path);
    } catch (error) {
      process.stderr.write(
        `cannot read ${path}: ${error instanceof Error ? error.message : String(error)}\n`,
      );
      return 2;
    }

    let source: SourceFile;
    try {
      source = SourceFile.fromBytes(path, bytes);
    } catch (error) {
      if (error instanceof SourceDecodeError) {
        process.stderr.write(`${path}: error[VSC1001]: ${error.message}\n`);
        status = 1;
        continue;
      }
      throw error;
    }

    const result = parse(source);
    process.stdout.write(`== ${path}\n`);
    process.stdout.write(`${dumpProgram(result.program)}\n`);
    for (const diagnostic of sortDiagnostics(result.diagnostics)) {
      process.stderr.write(`${formatDiagnostic(diagnostic, source)}\n`);
    }
    if (result.hasErrors) {
      status = 1;
    }
  }
  return status;
}

process.exitCode = main(process.argv.slice(2));
