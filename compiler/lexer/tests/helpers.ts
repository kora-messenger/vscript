/** Shared helpers for lexer tests. */

import { SourceFile } from '../src/source.js';
import { tokenize, type LexResult } from '../src/lexer.js';
import { TokenKind, type Token } from '../src/tokens.js';

/** Lex a string as if it were a file named test.vs. */
export function lex(text: string, path = 'test.vs'): LexResult {
  return tokenize(new SourceFile(path, text));
}

/** All token kinds including terminators, excluding EOF. */
export function kinds(text: string): TokenKind[] {
  return lex(text)
    .tokens.filter((token) => token.kind !== TokenKind.Eof)
    .map((token) => token.kind);
}

/** Token kinds with statement terminators removed. */
export function significantKinds(text: string): TokenKind[] {
  return kinds(text).filter((kind) => kind !== TokenKind.Newline && kind !== TokenKind.Semicolon);
}

/** Tokens with statement terminators and EOF removed. */
export function significantTokens(text: string): Token[] {
  return lex(text).tokens.filter(
    (token) =>
      token.kind !== TokenKind.Newline &&
      token.kind !== TokenKind.Semicolon &&
      token.kind !== TokenKind.Eof,
  );
}

/** Diagnostic codes reported for a string. */
export function codes(text: string): string[] {
  return lex(text).diagnostics.map((diagnostic) => diagnostic.code);
}

/** Literal values of every literal token, in order. */
export function literalValues(text: string): Array<string | number | bigint> {
  return lex(text)
    .tokens.filter(
      (token) =>
        token.kind === TokenKind.IntLiteral ||
        token.kind === TokenKind.FloatLiteral ||
        token.kind === TokenKind.StringLiteral,
    )
    .map((token) => token.value ?? '');
}
