/**
 * Public surface of the VScript lexer.
 *
 * Everything a later compiler stage needs is exported here: source files, spans, tokens,
 * diagnostics and the `tokenize` entry point.
 */

export { SourceFile, SourceDecodeError, isLineTerminator } from './source.js';
export type { SourcePosition, SourceSpan } from './source.js';

export { DiagnosticCode, formatDiagnostic, hasErrors, sortDiagnostics } from './diagnostics.js';
export type { Diagnostic, Severity } from './diagnostics.js';

export {
  KEYWORDS,
  KEYWORD_KINDS,
  OPERATOR_KINDS,
  RESERVED_WORDS,
  TokenKind,
  describeToken,
} from './tokens.js';
export type { Token, TokenValue } from './tokens.js';

export { tokenize } from './lexer.js';
export type { CommentRecord, LexOptions, LexResult } from './lexer.js';
