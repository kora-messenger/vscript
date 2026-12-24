/**
 * Source files, positions and spans.
 *
 * Positions follow specification/ERRORS.md section 1: 1-based lines and columns, where a column
 * counts Unicode scalar values, not UTF-16 code units, and a CRLF pair is a single line break.
 */

/** A position in a source file. Line and column are 1-based; offset is a 0-based code-unit index. */
export interface SourcePosition {
  readonly offset: number;
  readonly line: number;
  readonly column: number;
}

/** A half-open range of source text: [start, end). */
export interface SourceSpan {
  readonly start: SourcePosition;
  readonly end: SourcePosition;
}

/** Raised when a byte sequence is not valid UTF-8 (specification/ERRORS.md, VSC1001). */
export class SourceDecodeError extends Error {
  public readonly byteOffset: number;

  public constructor(message: string, byteOffset: number) {
    super(message);
    this.name = 'SourceDecodeError';
    this.byteOffset = byteOffset;
  }
}

const BYTE_ORDER_MARK = 0xfeff;

/** A decoded VScript source file with a line index for position lookups. */
export class SourceFile {
  public readonly path: string;
  public readonly text: string;

  /** Offset of the first character of each line. Index 0 is always 0. */
  private readonly lineStarts: readonly number[];

  /** Offsets of high surrogates that are followed by a low surrogate, for column counting. */
  private readonly pairStarts: readonly number[];

  public constructor(path: string, text: string) {
    this.path = path;
    // A leading BOM is accepted and ignored (LANGUAGE.md 2.1). It is stripped rather than skipped
    // so that offsets, line starts and reported columns all agree with each other.
    this.text = text.charCodeAt(0) === BYTE_ORDER_MARK ? text.slice(1) : text;
    this.lineStarts = computeLineStarts(this.text);
    this.pairStarts = computePairStarts(this.text);
  }

  /**
   * Decode a byte sequence as UTF-8. Invalid UTF-8 is rejected rather than replaced with U+FFFD,
   * because a replacement character would let a corrupt file compile.
   */
  public static fromBytes(path: string, bytes: Uint8Array): SourceFile {
    const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
    try {
      return new SourceFile(path, decoder.decode(bytes));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'invalid UTF-8';
      throw new SourceDecodeError(`source file is not valid UTF-8: ${message}`, 0);
    }
  }

  public get length(): number {
    return this.text.length;
  }

  public get lineCount(): number {
    return this.lineStarts.length;
  }

  /** The position of a code-unit offset. Offsets outside the file are clamped. */
  public positionAt(offset: number): SourcePosition {
    const clamped = Math.max(0, Math.min(offset, this.text.length));
    const lineIndex = this.findLineIndex(clamped);
    const lineStart = this.lineStarts[lineIndex] ?? 0;
    return {
      offset: clamped,
      line: lineIndex + 1,
      column: clamped - lineStart - this.countPairs(lineStart, clamped) + 1,
    };
  }

  /** Build a span from two code-unit offsets. */
  public span(start: number, end: number): SourceSpan {
    const from = Math.max(0, Math.min(start, end));
    const to = Math.min(this.text.length, Math.max(start, end));
    return { start: this.positionAt(from), end: this.positionAt(to) };
  }

  /** The text of a 1-based line, without its terminator. Out-of-range lines yield ''. */
  public lineText(line: number): string {
    const start = this.lineStarts[line - 1];
    if (start === undefined) {
      return '';
    }
    const nextStart = this.lineStarts[line];
    const end = nextStart === undefined ? this.text.length : nextStart;
    return stripLineTerminator(this.text.slice(start, end));
  }

  /** Number of surrogate pairs that start in [from, to). */
  private countPairs(from: number, to: number): number {
    return lowerBound(this.pairStarts, to) - lowerBound(this.pairStarts, from);
  }

  private findLineIndex(offset: number): number {
    let low = 0;
    let high = this.lineStarts.length - 1;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      const start = this.lineStarts[mid] ?? 0;
      if (start <= offset) {
        low = mid;
      } else {
        high = mid - 1;
      }
    }
    return low;
  }
}

function computeLineStarts(text: string): number[] {
  const starts: number[] = [0];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text.charCodeAt(i);
    if (ch === 0x0d) {
      // CRLF is one line break; a lone CR is one line break.
      if (text.charCodeAt(i + 1) === 0x0a) {
        i += 1;
      }
      starts.push(i + 1);
    } else if (ch === 0x0a) {
      starts.push(i + 1);
    }
  }
  return starts;
}

/** Offsets of high surrogates followed by a low surrogate. Each pair is one scalar value. */
function computePairStarts(text: string): number[] {
  const starts: number[] = [];
  for (let i = 0; i < text.length - 1; i += 1) {
    const code = text.charCodeAt(i);
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = text.charCodeAt(i + 1);
      if (next >= 0xdc00 && next <= 0xdfff) {
        starts.push(i);
        i += 1;
      }
    }
  }
  return starts;
}

/** Index of the first element of a sorted array that is >= value. */
function lowerBound(sorted: readonly number[], value: number): number {
  let low = 0;
  let high = sorted.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    if ((sorted[mid] ?? 0) < value) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
}

function stripLineTerminator(line: string): string {
  if (line.endsWith('\r\n')) {
    return line.slice(0, -2);
  }
  if (line.endsWith('\n') || line.endsWith('\r')) {
    return line.slice(0, -1);
  }
  return line;
}

/** True when a character is a line terminator. */
export function isLineTerminator(ch: string): boolean {
  return ch === '\n' || ch === '\r';
}
