/**
 * Comment attachment.
 *
 * The parser discards comments: they are trivia to a compiler. A formatter cannot, so the comments
 * the lexer recorded are re-attached to the tree by source offset. Printing walks the tree in source
 * order, so a cursor over the comments sorted by offset is enough: every comment is either printed
 * before the next node that starts after it (a leading comment), or appended to the node that ended
 * on the same line (a trailing comment). Nothing is dropped.
 */

import type { CommentRecord } from '@vscript/lexer';

export class CommentStream {
  private readonly lineStarts: number[] = [0];
  private index = 0;

  public constructor(
    private readonly comments: readonly CommentRecord[],
    text: string,
  ) {
    for (let offset = 0; offset < text.length; offset += 1) {
      if (text[offset] === '\n') this.lineStarts.push(offset + 1);
    }
  }

  /** The 1-based line an offset falls on. */
  public lineAt(offset: number): number {
    let low = 0;
    let high = this.lineStarts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((this.lineStarts[middle] as number) <= offset) low = middle;
      else high = middle - 1;
    }
    return low + 1;
  }

  public get pending(): boolean {
    return this.index < this.comments.length;
  }

  /** True when a comment starts before `offset`. */
  public hasBefore(offset: number): boolean {
    const next = this.comments[this.index];
    return next !== undefined && next.start < offset;
  }

  /** Every comment that starts before `offset`, in source order. */
  public takeLeading(offset: number): CommentRecord[] {
    const taken: CommentRecord[] = [];
    for (;;) {
      const next = this.comments[this.index];
      if (next === undefined || next.start >= offset) break;
      taken.push(next);
      this.index += 1;
    }
    return taken;
  }

  /** The next comment when it begins on `line` at or after `offset`, which makes it a trailing one. */
  public takeTrailing(line: number, offset: number): CommentRecord | undefined {
    const next = this.comments[this.index];
    if (next === undefined || next.start < offset) return undefined;
    if (this.lineAt(next.start) !== line) return undefined;
    this.index += 1;
    return next;
  }

  /** Every remaining comment, for the end of a file or the end of a block. */
  public takeRest(): CommentRecord[] {
    const rest = this.comments.slice(this.index);
    this.index = this.comments.length;
    return rest;
  }
}
