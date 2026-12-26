/**
 * The VScript lexer.
 *
 * Reads VScript source text and produces tokens with source spans, plus diagnostics for anything
 * it cannot tokenize. It implements specification/LANGUAGE.md section 3 and the token set of
 * specification/SYNTAX.md, including the statement-terminator rules of section 3.7.
 *
 * Guarantees:
 *  - terminates on every input, including truncated, malformed and non-UTF-8-decoded text;
 *  - never produces a token for text it did not consume correctly: malformed text yields an Error
 *    token and a diagnostic;
 *  - reports every problem it can, rather than stopping at the first one;
 *  - does not decide anything grammatical beyond statement terminators.
 */

import { DiagnosticCode, type Diagnostic } from './diagnostics.js';
import { SourceFile, isLineTerminator, type SourceSpan } from './source.js';
import {
  KEYWORDS,
  OPERATOR_KINDS,
  RESERVED_WORDS,
  TokenKind,
  type Token,
  type TokenValue,
} from './tokens.js';

/** Options for a lexing run. */
export interface LexOptions {
  /** Stop recording diagnostics after this many. Lexing always continues to end of file. */
  readonly maxDiagnostics?: number;
  /** Record comments in `LexResult.comments` instead of only skipping them. */
  readonly collectComments?: boolean;
}

/** A comment as it appeared in the source, kept for tools that must reproduce it (the formatter). */
export interface CommentRecord {
  readonly kind: 'line' | 'block';
  /** The exact source text, including the comment markers. */
  readonly text: string;
  /** Offsets into the source text: `start` at the first '/', `end` just past the last character. */
  readonly start: number;
  readonly end: number;
}

/** The result of lexing one file. */
export interface LexResult {
  readonly source: SourceFile;
  readonly tokens: readonly Token[];
  readonly diagnostics: readonly Diagnostic[];
  readonly hasErrors: boolean;
  /** Comments in source order. Empty unless `collectComments` was requested. */
  readonly comments: readonly CommentRecord[];
}

const DEFAULT_MAX_DIAGNOSTICS = 100;
const INT_MAX = 9223372036854775807n;

/** Multi-character operators, longest first so that the first match wins. */
const OPERATORS: ReadonlyArray<readonly [string, TokenKind]> = [
  ['..=', TokenKind.DotDotEq],
  ['..', TokenKind.DotDot],
  ['.', TokenKind.Dot],
  ['->', TokenKind.Arrow],
  ['==', TokenKind.EqEq],
  ['!=', TokenKind.BangEq],
  ['<=', TokenKind.LtEq],
  ['>=', TokenKind.GtEq],
  ['&&', TokenKind.AmpAmp],
  ['||', TokenKind.PipePipe],
  ['+=', TokenKind.PlusEq],
  ['-=', TokenKind.MinusEq],
  ['*=', TokenKind.StarEq],
  ['/=', TokenKind.SlashEq],
  ['%=', TokenKind.PercentEq],
  ['+', TokenKind.Plus],
  ['-', TokenKind.Minus],
  ['*', TokenKind.Star],
  ['/', TokenKind.Slash],
  ['%', TokenKind.Percent],
  ['<', TokenKind.Lt],
  ['>', TokenKind.Gt],
  ['!', TokenKind.Bang],
  ['=', TokenKind.Eq],
  ['?', TokenKind.Question],
];

/** Single-character punctuation. */
const PUNCTUATION: ReadonlyMap<string, TokenKind> = new Map<string, TokenKind>([
  ['(', TokenKind.LParen],
  [')', TokenKind.RParen],
  ['{', TokenKind.LBrace],
  ['}', TokenKind.RBrace],
  ['[', TokenKind.LBracket],
  [']', TokenKind.RBracket],
  [',', TokenKind.Comma],
  [':', TokenKind.Colon],
]);

/** Characters that look like operators but are not operators in VScript 0.1. */
const REJECTED_OPERATOR_CHARS: ReadonlyMap<string, string> = new Map<string, string>([
  ['&', "unexpected character '&'; use '&&' for logical and"],
  ['|', "unexpected character '|'; use '||' for logical or"],
  ['^', "unexpected character '^'; bitwise operators do not exist in VScript 0.1"],
  ['~', "unexpected character '~'; bitwise operators do not exist in VScript 0.1"],
  ['@', "unexpected character '@'"],
  ['#', "unexpected character '#'"],
  ['$', "unexpected character '$'"],
  ['\\', "unexpected character '\\'"],
  ['`', "unexpected character '`'"],
]);

/** Lex one source file. */
export function tokenize(source: SourceFile, options: LexOptions = {}): LexResult {
  const lexer = new Lexer(source, options);
  lexer.run();
  return lexer.result();
}

class Lexer {
  private readonly source: SourceFile;
  private readonly text: string;
  private readonly maxDiagnostics: number;

  private index = 0;
  private readonly tokens: Token[] = [];
  private readonly diagnostics: Diagnostic[] = [];
  private readonly comments: CommentRecord[] = [];
  private readonly collectComments: boolean;

  /** Depth of unclosed '(' and '['. Inside them, line breaks do not terminate a statement. */
  private bracketDepth = 0;

  /** The last token that was not a terminator, or undefined before the first token. */
  private lastSignificant: TokenKind | undefined;

  /** Offset range of the pending statement terminator, or -1 when there is none. */
  private terminatorStart = -1;
  private terminatorEnd = -1;

  public constructor(source: SourceFile, options: LexOptions) {
    this.source = source;
    this.text = source.text;
    this.maxDiagnostics = options.maxDiagnostics ?? DEFAULT_MAX_DIAGNOSTICS;
    this.collectComments = options.collectComments ?? false;
  }

  public run(): void {
    for (;;) {
      this.skipTrivia();
      if (this.atEnd()) {
        break;
      }
      this.emitPendingTerminator();
      const before = this.index;
      this.scanToken();
      if (this.index === before) {
        // Defensive: no scanning path may fail to advance. Reaching this means a lexer bug, and
        // reporting it is better than looping forever on one character.
        this.error(
          DiagnosticCode.InternalLexerError,
          'internal lexer error: no progress',
          before,
          before + 1,
        );
        this.push(TokenKind.Error, before, Math.min(before + 1, this.text.length));
        this.index = Math.min(before + 1, this.text.length);
      }
    }
    // A terminator at end of file is not needed; the parser sees EOF.
    this.terminatorStart = -1;
    this.terminatorEnd = -1;
    this.push(TokenKind.Eof, this.text.length, this.text.length);
  }

  public result(): LexResult {
    const diagnostics = [...this.diagnostics];
    return {
      source: this.source,
      tokens: this.tokens,
      diagnostics,
      hasErrors: diagnostics.some((diagnostic) => diagnostic.severity === 'error'),
      comments: [...this.comments],
    };
  }

  // --- trivia -------------------------------------------------------------------------------

  private skipTrivia(): void {
    for (;;) {
      const ch = this.peek();
      if (ch === '') {
        return;
      }
      if (ch === ' ' || ch === '\t' || ch === '\v' || ch === '\f') {
        this.index += 1;
        continue;
      }
      if (isLineTerminator(ch)) {
        const start = this.index;
        this.consumeLineTerminator();
        if (this.bracketDepth === 0) {
          if (this.terminatorStart < 0) {
            this.terminatorStart = start;
          }
          this.terminatorEnd = this.index;
        }
        continue;
      }
      if (ch === '/' && this.peek(1) === '/') {
        this.skipLineComment();
        continue;
      }
      if (ch === '/' && this.peek(1) === '*') {
        this.skipBlockComment();
        continue;
      }
      return;
    }
  }

  private skipLineComment(): void {
    const start = this.index;
    this.index += 2;
    while (!this.atEnd() && !isLineTerminator(this.peek())) {
      this.index += 1;
    }
    this.recordComment('line', start, this.index);
  }

  private recordComment(kind: 'line' | 'block', start: number, end: number): void {
    if (!this.collectComments) {
      return;
    }
    this.comments.push({ kind, text: this.text.slice(start, end), start, end });
  }

  private skipBlockComment(): void {
    const start = this.index;
    this.index += 2;
    for (;;) {
      if (this.atEnd()) {
        this.error(
          DiagnosticCode.UnterminatedLiteral,
          "unterminated block comment; add '*/'",
          start,
          this.text.length,
        );
        return;
      }
      if (this.peek() === '*' && this.peek(1) === '/') {
        this.index += 2;
        this.recordComment('block', start, this.index);
        return;
      }
      this.index += 1;
    }
  }

  /**
   * Emit one statement terminator for the pending run of line breaks, unless the language says
   * the statement continues (LANGUAGE.md 3.7).
   */
  private emitPendingTerminator(): void {
    if (this.terminatorStart < 0) {
      return;
    }
    const start = this.terminatorStart;
    const end = this.terminatorEnd;
    this.terminatorStart = -1;
    this.terminatorEnd = -1;

    const last = this.lastSignificant;
    if (last === undefined) {
      return; // no terminator at the start of a file
    }
    if (last === TokenKind.Newline || last === TokenKind.Semicolon) {
      return; // collapse a run of terminators into one
    }
    if (this.isContinuationToken(last)) {
      return; // the statement continues on the next line
    }
    this.push(TokenKind.Newline, start, end);
  }

  private isContinuationToken(kind: TokenKind): boolean {
    return (
      OPERATOR_KINDS.has(kind) ||
      kind === TokenKind.Comma ||
      kind === TokenKind.Colon ||
      kind === TokenKind.KwElse
    );
  }

  // --- token scanning -----------------------------------------------------------------------

  private scanToken(): void {
    const start = this.index;
    const ch = this.peek();

    if (isAsciiIdentifierStart(ch) || this.isUnicodeLetterAt(this.index)) {
      this.scanIdentifier();
      return;
    }
    if (isAsciiDigit(ch)) {
      this.scanNumber();
      return;
    }

    switch (ch) {
      case '"':
        this.scanString();
        return;
      case "'":
        this.scanSingleQuoted();
        return;
      case '.':
        this.scanDot();
        return;
      case ';':
        this.scanSemicolon();
        return;
      default:
        break;
    }

    const punctuation = PUNCTUATION.get(ch);
    if (punctuation !== undefined) {
      if (punctuation === TokenKind.LParen || punctuation === TokenKind.LBracket) {
        this.bracketDepth += 1;
      } else if (punctuation === TokenKind.RParen || punctuation === TokenKind.RBracket) {
        this.bracketDepth = Math.max(0, this.bracketDepth - 1);
      }
      this.index += 1;
      this.push(punctuation, start, this.index);
      return;
    }

    this.scanOperator();
  }

  private scanSemicolon(): void {
    const start = this.index;
    this.index += 1;
    const last = this.lastSignificant;
    if (last === undefined || last === TokenKind.Newline || last === TokenKind.Semicolon) {
      return; // collapse runs of terminators, and no terminator at start of file
    }
    this.push(TokenKind.Semicolon, start, this.index);
  }

  private scanDot(): void {
    const next = this.peek(1);
    if (isAsciiDigit(next)) {
      const start = this.index;
      this.index += 1;
      while (isAsciiDigit(this.peek()) || this.peek() === '_') {
        this.index += 1;
      }
      this.error(
        DiagnosticCode.MalformedFloatLiteral,
        "invalid float literal: a digit is required before '.'; write 0.5, not .5",
        start,
        this.index,
      );
      this.push(TokenKind.Error, start, this.index);
      return;
    }
    this.scanOperator();
  }

  private scanOperator(): void {
    const start = this.index;
    const remaining = this.text.slice(this.index, this.index + 3);
    for (const [text, kind] of OPERATORS) {
      if (remaining.startsWith(text)) {
        this.index += text.length;
        this.push(kind, start, this.index);
        return;
      }
    }

    const ch = this.peek();
    const rejected = REJECTED_OPERATOR_CHARS.get(ch);
    this.index += 1;
    if (rejected !== undefined) {
      this.error(DiagnosticCode.UnexpectedCharacter, rejected, start, this.index);
    } else {
      this.error(
        DiagnosticCode.UnexpectedCharacter,
        `unexpected character '${describeCharacter(ch)}'`,
        start,
        this.index,
      );
    }
    this.push(TokenKind.Error, start, this.index);
  }

  private scanIdentifier(): void {
    const start = this.index;
    let firstNonAscii = '';

    while (!this.atEnd()) {
      const ch = this.peek();
      if (isAsciiIdentifierContinue(ch)) {
        this.index += 1;
        continue;
      }
      const codePoint = this.codePointAt(this.index);
      if (codePoint > 0x7f && isUnicodeIdentifierContinue(codePoint)) {
        const character = String.fromCodePoint(codePoint);
        if (firstNonAscii === '') {
          firstNonAscii = character;
        }
        this.index += character.length;
        continue;
      }
      break;
    }

    const lexeme = this.text.slice(start, this.index);
    if (firstNonAscii !== '') {
      this.error(
        DiagnosticCode.NonAsciiIdentifier,
        `non-ASCII character '${firstNonAscii}' in identifier; identifiers are ASCII in VScript 0.1`,
        start,
        this.index,
      );
      this.push(TokenKind.Error, start, this.index);
      return;
    }

    const keyword = KEYWORDS.get(lexeme);
    if (keyword !== undefined) {
      this.push(keyword, start, this.index);
      return;
    }
    if (RESERVED_WORDS.has(lexeme)) {
      this.error(
        DiagnosticCode.ReservedWord,
        `'${lexeme}' is reserved for a future version of VScript and cannot be used`,
        start,
        this.index,
      );
      this.push(TokenKind.ReservedWord, start, this.index);
      return;
    }
    this.push(TokenKind.Identifier, start, this.index);
  }

  // --- numbers ------------------------------------------------------------------------------

  private scanNumber(): void {
    const start = this.index;

    if (this.peek() === '0') {
      const prefix = this.peek(1).toLowerCase();
      if (prefix === 'x' || prefix === 'b' || prefix === 'o') {
        this.scanRadixInteger(start, prefix);
        return;
      }
    }

    const decimalStart = this.index;
    this.consumeDigits(10, decimalStart);

    if (this.peek() === '.' && isAsciiDigit(this.peek(1))) {
      this.index += 1;
      this.consumeDigits(10, this.index);
      if (this.atExponent() && !this.scanExponent(start)) {
        this.push(TokenKind.Error, start, this.index);
        return;
      }
      this.finishFloat(start);
      return;
    }

    if (this.atExponent()) {
      if (!this.scanExponent(start)) {
        this.push(TokenKind.Error, start, this.index);
        return;
      }
      this.finishFloat(start);
      return;
    }

    this.finishInteger(start, 10, this.text.slice(decimalStart, this.index));
  }

  private scanRadixInteger(start: number, prefix: string): void {
    const base = prefix === 'x' ? 16 : prefix === 'b' ? 2 : 8;
    this.index += 2; // '0' and the prefix letter
    const digitsStart = this.index;
    const digitCount = this.consumeDigits(base, digitsStart);

    if (digitCount === 0) {
      this.error(
        DiagnosticCode.MissingDigitsAfterBasePrefix,
        `invalid numeric literal: expected digits after '0${prefix}'`,
        start,
        this.index,
      );
      this.push(TokenKind.Error, start, this.index);
      return;
    }

    if (isAsciiIdentifierContinue(this.peek())) {
      const badStart = this.index;
      while (isAsciiIdentifierContinue(this.peek())) {
        this.index += 1;
      }
      const bad = this.text.slice(badStart, this.index);
      this.error(
        DiagnosticCode.InvalidDigitForBase,
        `invalid digit '${bad.charAt(0)}' in ${baseName(base)} literal`,
        badStart,
        this.index,
      );
      this.push(TokenKind.Error, start, this.index);
      return;
    }

    this.finishInteger(start, base, this.text.slice(digitsStart, this.index));
  }

  /** Consume digits and separators for a base, reporting misplaced underscores. Returns digits. */
  private consumeDigits(base: number, _start: number): number {
    let digits = 0;
    let previousWasDigit = false;
    for (;;) {
      const ch = this.peek();
      if (ch !== '' && isDigitInBase(ch, base)) {
        digits += 1;
        previousWasDigit = true;
        this.index += 1;
        continue;
      }
      if (ch === '_') {
        if (!previousWasDigit) {
          this.error(
            DiagnosticCode.MalformedNumericLiteral,
            "invalid numeric literal: '_' must separate two digits",
            this.index,
            this.index + 1,
          );
        }
        previousWasDigit = false;
        this.index += 1;
        continue;
      }
      break;
    }
    if (previousWasDigit === false && digits > 0 && this.text.charAt(this.index - 1) === '_') {
      this.error(
        DiagnosticCode.MalformedNumericLiteral,
        "invalid numeric literal: '_' must separate two digits",
        this.index - 1,
        this.index,
      );
    }
    return digits;
  }

  /**
   * True when the next character is an exponent marker. A number followed directly by 'e' is
   * always an exponent, so '1e' reports a malformed float instead of lexing as '1' and 'e'.
   */
  private atExponent(): boolean {
    const ch = this.peek().toLowerCase();
    return ch === 'e' && this.peek() !== '';
  }

  /** Scan an exponent. Returns false when it has no digits, so the caller reports one error. */
  private scanExponent(start: number): boolean {
    this.index += 1; // 'e'
    if (this.peek() === '+' || this.peek() === '-') {
      this.index += 1;
    }
    const digits = this.consumeDigits(10, this.index);
    if (digits === 0) {
      this.error(
        DiagnosticCode.MalformedFloatLiteral,
        'invalid float literal: exponent has no digits',
        start,
        this.index,
      );
      return false;
    }
    return true;
  }

  private finishInteger(start: number, base: number, digits: string): void {
    const cleaned = digits.replaceAll('_', '');

    if (base === 10 && cleaned.length > 1 && cleaned.startsWith('0')) {
      this.error(
        DiagnosticCode.MalformedNumericLiteral,
        'invalid numeric literal: leading zeros are not allowed; write 7, not 007',
        start,
        this.index,
      );
      this.push(TokenKind.Error, start, this.index);
      return;
    }

    if (isAsciiIdentifierStart(this.peek())) {
      const badStart = this.index;
      while (isAsciiIdentifierContinue(this.peek())) {
        this.index += 1;
      }
      this.error(
        DiagnosticCode.MalformedNumericLiteral,
        `invalid numeric literal: unexpected '${this.text.charAt(badStart)}' after a number`,
        badStart,
        this.index,
      );
      this.push(TokenKind.Error, start, this.index);
      return;
    }

    const prefix = base === 16 ? '0x' : base === 2 ? '0b' : base === 8 ? '0o' : '';
    let value: bigint;
    try {
      value = BigInt(`${prefix}${cleaned}`);
    } catch {
      this.error(
        DiagnosticCode.MalformedNumericLiteral,
        'invalid numeric literal',
        start,
        this.index,
      );
      this.push(TokenKind.Error, start, this.index);
      return;
    }

    if (value > INT_MAX) {
      this.error(
        DiagnosticCode.NumericLiteralOutOfRange,
        `integer literal is out of range for Int (maximum ${INT_MAX.toString()})`,
        start,
        this.index,
      );
      this.push(TokenKind.Error, start, this.index);
      return;
    }

    this.push(TokenKind.IntLiteral, start, this.index, value);
  }

  private finishFloat(start: number): void {
    const lexeme = this.text.slice(start, this.index);
    const value = Number(lexeme.replaceAll('_', ''));
    if (!Number.isFinite(value)) {
      this.error(
        DiagnosticCode.NumericLiteralOutOfRange,
        'float literal is out of range for Float',
        start,
        this.index,
      );
      this.push(TokenKind.Error, start, this.index);
      return;
    }
    if (isAsciiIdentifierStart(this.peek())) {
      const badStart = this.index;
      while (isAsciiIdentifierContinue(this.peek())) {
        this.index += 1;
      }
      this.error(
        DiagnosticCode.MalformedNumericLiteral,
        `invalid numeric literal: unexpected '${this.text.charAt(badStart)}' after a number`,
        badStart,
        this.index,
      );
      this.push(TokenKind.Error, start, this.index);
      return;
    }
    this.push(TokenKind.FloatLiteral, start, this.index, value);
  }

  // --- strings ------------------------------------------------------------------------------

  private scanString(): void {
    const start = this.index;
    this.index += 1; // opening quote
    let value = '';

    for (;;) {
      if (this.atEnd()) {
        break;
      }
      const ch = this.peek();
      if (isLineTerminator(ch)) {
        break; // unterminated: strings are single-line
      }
      if (ch === '"') {
        this.index += 1;
        this.push(TokenKind.StringLiteral, start, this.index, value);
        return;
      }
      if (ch === '\\') {
        value += this.scanEscape();
        continue;
      }
      value += ch;
      this.index += 1;
    }

    this.error(
      DiagnosticCode.UnterminatedLiteral,
      "unterminated string literal; add a closing '\"'",
      start,
      this.index,
    );
    this.push(TokenKind.Error, start, this.index);
  }

  /** Consume one escape sequence and return its value. Always advances the index. */
  private scanEscape(): string {
    const start = this.index;
    this.index += 1; // backslash
    const ch = this.peek();

    switch (ch) {
      case 'n':
        this.index += 1;
        return '\n';
      case 't':
        this.index += 1;
        return '\t';
      case 'r':
        this.index += 1;
        return '\r';
      case '0':
        this.index += 1;
        return '\0';
      case '\\':
        this.index += 1;
        return '\\';
      case '"':
        this.index += 1;
        return '"';
      case 'u':
        return this.scanUnicodeEscape(start);
      default: {
        const shown = ch === '' ? 'end of file' : ch;
        this.index += ch === '' ? 0 : 1;
        this.error(
          DiagnosticCode.InvalidEscapeSequence,
          `invalid escape sequence '\\${shown}'; supported: \\n \\t \\r \\0 \\\\ \\" \\u{...}`,
          start,
          this.index,
        );
        return '';
      }
    }
  }

  private scanUnicodeEscape(start: number): string {
    this.index += 1; // 'u'
    if (this.peek() !== '{') {
      this.error(
        DiagnosticCode.InvalidEscapeSequence,
        "invalid unicode escape: expected '{' after '\\u'",
        start,
        this.index,
      );
      return '';
    }
    this.index += 1;
    const digitsStart = this.index;
    while (isHexDigit(this.peek())) {
      this.index += 1;
    }
    const digits = this.text.slice(digitsStart, this.index);
    if (this.peek() === '}') {
      this.index += 1;
    } else {
      this.error(
        DiagnosticCode.InvalidEscapeSequence,
        "invalid unicode escape: expected '}' to close the escape",
        start,
        this.index,
      );
      return '';
    }
    if (digits.length === 0 || digits.length > 6) {
      this.error(
        DiagnosticCode.InvalidEscapeSequence,
        'invalid unicode escape: expected 1 to 6 hexadecimal digits',
        start,
        this.index,
      );
      return '';
    }
    const codePoint = Number.parseInt(digits, 16);
    if (codePoint > 0x10ffff || (codePoint >= 0xd800 && codePoint <= 0xdfff)) {
      this.error(
        DiagnosticCode.InvalidEscapeSequence,
        `invalid unicode escape: U+${digits.toUpperCase()} is not a Unicode scalar value`,
        start,
        this.index,
      );
      return '';
    }
    return String.fromCodePoint(codePoint);
  }

  private scanSingleQuoted(): void {
    const start = this.index;
    this.index += 1;
    for (;;) {
      if (this.atEnd() || isLineTerminator(this.peek())) {
        break;
      }
      if (this.peek() === "'") {
        this.index += 1;
        break;
      }
      if (this.peek() === '\\' && this.index + 1 < this.text.length) {
        this.index += 2;
        continue;
      }
      this.index += 1;
    }
    this.error(
      DiagnosticCode.SingleQuotedText,
      'single quotes are not string literals; use double quotes (VScript 0.1 has no character type)',
      start,
      this.index,
    );
    this.push(TokenKind.Error, start, this.index);
  }

  // --- helpers ------------------------------------------------------------------------------

  private push(kind: TokenKind, start: number, end: number, value?: TokenValue): void {
    const token: Token = {
      kind,
      lexeme: this.text.slice(start, end),
      value,
      span: this.source.span(start, end),
    };
    this.tokens.push(token);
    this.lastSignificant = kind;
  }

  private error(code: DiagnosticCode, message: string, start: number, end: number): void {
    if (this.diagnostics.length >= this.maxDiagnostics) {
      return;
    }
    const span: SourceSpan = this.source.span(start, end);
    this.diagnostics.push({ code, severity: 'error', message, span });
  }

  private atEnd(): boolean {
    return this.index >= this.text.length;
  }

  private peek(offset = 0): string {
    return this.text.charAt(this.index + offset);
  }

  private codePointAt(offset: number): number {
    return this.text.codePointAt(offset) ?? 0;
  }

  private consumeLineTerminator(): void {
    if (this.peek() === '\r' && this.peek(1) === '\n') {
      this.index += 2;
      return;
    }
    this.index += 1;
  }

  private isUnicodeLetterAt(offset: number): boolean {
    const codePoint = this.codePointAt(offset);
    return codePoint > 0x7f && isUnicodeIdentifierStart(codePoint);
  }
}

const UNICODE_LETTER = /^[\p{L}\p{Nl}]$/u;
const UNICODE_IDENTIFIER_CONTINUE = /^[\p{L}\p{Nl}\p{Mn}\p{Mc}\p{Nd}\p{Pc}]$/u;

function isUnicodeIdentifierStart(codePoint: number): boolean {
  return UNICODE_LETTER.test(String.fromCodePoint(codePoint));
}

function isUnicodeIdentifierContinue(codePoint: number): boolean {
  return UNICODE_IDENTIFIER_CONTINUE.test(String.fromCodePoint(codePoint));
}

function isAsciiIdentifierStart(ch: string): boolean {
  return (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z') || ch === '_';
}

function isAsciiIdentifierContinue(ch: string): boolean {
  return isAsciiIdentifierStart(ch) || isAsciiDigit(ch);
}

function isAsciiDigit(ch: string): boolean {
  return ch >= '0' && ch <= '9';
}

function isHexDigit(ch: string): boolean {
  return isAsciiDigit(ch) || (ch >= 'a' && ch <= 'f') || (ch >= 'A' && ch <= 'F');
}

function isDigitInBase(ch: string, base: number): boolean {
  if (isAsciiDigit(ch)) {
    return Number(ch) < base;
  }
  if (base === 16) {
    return isHexDigit(ch);
  }
  return false;
}

function baseName(base: number): string {
  return base === 2 ? 'binary' : base === 8 ? 'octal' : 'hexadecimal';
}

/** Render a character for a diagnostic, escaping control characters. */
function describeCharacter(ch: string): string {
  if (ch === '') {
    return 'end of file';
  }
  const code = ch.codePointAt(0) ?? 0;
  if (code < 0x20 || code === 0x7f) {
    return `\\u{${code.toString(16).toUpperCase()}}`;
  }
  return ch;
}
