/**
 * `vsc-lex`: dump the token stream of one or more VScript files.
 *
 * A diagnostic and inspection tool for compiler development. It is not the `vsc` CLI, which is a
 * later milestone; this only lexes.
 *
 * Usage: node compiler/lexer/dist/dump.js <file.vs>...
 * Exit status: 0 when every file lexed without errors, 1 otherwise, 2 on a usage or I/O error.
 */

import { readFileSync } from 'node:fs';
import { SourceFile, SourceDecodeError } from './source.js';
import { formatDiagnostic, sortDiagnostics } from './diagnostics.js';
import { describeToken } from './tokens.js';
import { tokenize } from './lexer.js';

function main(argv: readonly string[]): number {
  if (argv.length === 0) {
    process.stderr.write('usage: vsc-lex <file.vs> [more.vs ...]\n');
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

    const result = tokenize(source);
    process.stdout.write(`== ${path} (${result.tokens.length} tokens)\n`);
    for (const token of result.tokens) {
      const position = `${token.span.start.line}:${token.span.start.column}`;
      const value = token.value === undefined ? '' : ` = ${JSON.stringify(String(token.value))}`;
      const lexeme = JSON.stringify(token.lexeme);
      process.stdout.write(
        `  ${position.padEnd(8)} ${describeToken(token.kind).padEnd(20)} ${lexeme}${value}\n`,
      );
    }

    const diagnostics = sortDiagnostics(result.diagnostics);
    for (const diagnostic of diagnostics) {
      process.stderr.write(`${formatDiagnostic(diagnostic, source)}\n`);
    }
    if (result.hasErrors) {
      status = 1;
    }
  }
  return status;
}

process.exitCode = main(process.argv.slice(2));
