/** Shared helpers for parser tests. */

import { SourceFile } from '@vscript/lexer';
import { expressionText, type FunctionDeclaration, type VariableDeclaration } from '@vscript/ast';
import { parse, type ParseResult } from '@vscript/parser';

/** Parse a string as if it were a file named test.vs. */
export function parseText(text: string): ParseResult {
  return parse(new SourceFile('test.vs', text));
}

/** Wrap a snippet in a function body and parse it. */
export function parseInFunction(body: string): ParseResult {
  return parseText(`fn main() {\n${body}\n}\n`);
}

/** Diagnostic codes reported for a snippet. */
export function codes(text: string): string[] {
  return parseText(text).diagnostics.map((diagnostic) => diagnostic.code);
}

/** Codes reported for a snippet placed inside a function body. */
export function bodyCodes(body: string): string[] {
  return codes(`fn main() {\n${body}\n}\n`);
}

/** Parse an expression by putting it in a `let` initializer and render it back as text. */
export function expression(source: string): string {
  const result = parseInFunction(`  let value = ${source}`);
  const fn = result.program.declarations[0];
  if (fn === undefined || fn.kind !== 'FunctionDeclaration') {
    throw new Error('expected a function declaration');
  }
  const statement = (fn as FunctionDeclaration).body.statements[0];
  if (statement === undefined || statement.kind !== 'VariableDeclaration') {
    throw new Error('expected a variable declaration');
  }
  const initializer = (statement as VariableDeclaration).initializer;
  if (initializer === undefined) {
    throw new Error('expected an initializer');
  }
  return expressionText(initializer);
}

/** The first top-level declaration, asserted to exist. */
export function firstDeclaration(text: string): ParseResult['program']['declarations'][number] {
  const declaration = parseText(text).program.declarations[0];
  if (declaration === undefined) {
    throw new Error('expected at least one declaration');
  }
  return declaration;
}
