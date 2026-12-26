/**
 * Public surface of the VScript formatter.
 *
 * `format` parses the source with the compiler's own parser and prints the tree back as canonical
 * source. It never formats text it could not parse: a lexical or syntax error returns the input
 * unchanged with the diagnostics, so the formatter can never damage a program.
 */

import { SourceFile, sortDiagnostics, tokenize, type Diagnostic } from '@vscript/lexer';
import { parseTokens } from '@vscript/parser';

import { LINE_WIDTH } from './doc.js';
import { Printer } from './printer.js';

export { LINE_WIDTH, INDENT_WIDTH } from './doc.js';

export interface FormatOptions {
  /** The width a line may reach before bracketed content breaks. Defaults to 100. */
  readonly lineWidth?: number;
}

export interface FormatResult {
  /** False when the source did not lex or parse; `code` is then the input unchanged. */
  readonly ok: boolean;
  readonly code: string;
  readonly diagnostics: readonly Diagnostic[];
}

/** Formats VScript source text. Deterministic and idempotent: see specification/FORMAT.md. */
export function format(text: string, options: FormatOptions = {}): FormatResult {
  const source = new SourceFile('input.vs', text);
  const lexed = tokenize(source, { collectComments: true });
  const parsed = parseTokens(lexed);
  const diagnostics = sortDiagnostics([...lexed.diagnostics, ...parsed.diagnostics]);

  if (diagnostics.some((diagnostic) => diagnostic.severity === 'error')) {
    return { ok: false, code: text, diagnostics };
  }

  const printer = new Printer(text, lexed.comments, options.lineWidth ?? LINE_WIDTH);
  const printed = printer.print(parsed.program);
  const code = printed === '' ? '' : printed.endsWith('\n') ? printed : `${printed}\n`;
  return { ok: true, code, diagnostics };
}

/** True when `text` is already formatted. Invalid source is never considered formatted. */
export function isFormatted(text: string, options: FormatOptions = {}): boolean {
  const result = format(text, options);
  return result.ok && result.code === text;
}
