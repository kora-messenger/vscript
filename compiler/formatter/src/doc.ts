/**
 * A small document model for width-aware printing, in the style of Wadler's `pretty`.
 *
 * A document is built bottom up and rendered once, so the printer decides where to break without
 * measuring text twice. `group` is the only place a break may happen, and a group breaks only when
 * its flat form does not fit the width.
 */

/** Two spaces per level: FORMAT.md section 2. */
export const INDENT_WIDTH = 2;

/** The default line width. VScript statements rarely reach it, and the formatter never breaks where
 * a break would end a statement (see FORMAT.md section 3), so 100 keeps most code untouched. */
export const LINE_WIDTH = 100;

export type Doc =
  /** Literal text. Must not contain a line break. */
  | string
  /** A space when flat, a line break when broken. */
  | { readonly t: 'line' }
  /** Nothing when flat, a line break when broken. */
  | { readonly t: 'softline' }
  /** Always a line break. */
  | { readonly t: 'hardline' }
  | { readonly t: 'concat'; readonly parts: readonly Doc[] }
  | { readonly t: 'indent'; readonly doc: Doc }
  | { readonly t: 'group'; readonly doc: Doc }
  /** `broken` when the enclosing group broke, `flat` otherwise. */
  | { readonly t: 'ifbreak'; readonly broken: Doc; readonly flat: Doc };

export const line: Doc = { t: 'line' };
export const softline: Doc = { t: 'softline' };
export const hardline: Doc = { t: 'hardline' };

export function concat(parts: readonly Doc[]): Doc {
  return { t: 'concat', parts };
}

export function indent(doc: Doc): Doc {
  return { t: 'indent', doc };
}

export function group(doc: Doc): Doc {
  return { t: 'group', doc };
}

export function join(separator: Doc, parts: readonly Doc[]): Doc {
  const flattened: Doc[] = [];
  parts.forEach((part, index) => {
    if (index > 0) flattened.push(separator);
    flattened.push(part);
  });
  return concat(flattened);
}

/**
 * A multi-line string as text joined by hard breaks, so no text ever carries a newline.
 *
 * Continuation lines lose the indentation they shared in the source, because the renderer re-indents
 * them to the comment's own column. Relative alignment inside the comment survives, and the result
 * is stable: a second pass finds no common prefix left to remove.
 */
export function verbatim(text: string): Doc {
  const lines = text.split('\n');
  const continuation = lines.slice(1).filter((part) => part.trim() !== '');
  const shared =
    continuation.length === 0
      ? 0
      : Math.min(...continuation.map((part) => part.length - part.trimStart().length));
  const parts: Doc[] = [];
  lines.forEach((part, index) => {
    if (index > 0) parts.push(hardline);
    parts.push((index === 0 ? part : part.slice(shared)).trimEnd());
  });
  return concat(parts);
}

type Mode = 'flat' | 'break';

interface Item {
  readonly indent: number;
  readonly mode: Mode;
  readonly doc: Doc;
}

/** Renders a document. Deterministic: the same document and width always give the same text. */
export function render(doc: Doc, width: number = LINE_WIDTH): string {
  const output: string[] = [];
  let column = 0;
  const stack: Item[] = [{ indent: 0, mode: 'break', doc }];

  const newline = (depth: number): void => {
    output.push('\n');
    output.push(' '.repeat(depth));
    column = depth;
  };

  while (stack.length > 0) {
    const item = stack.pop() as Item;
    const current = item.doc;

    if (typeof current === 'string') {
      output.push(current);
      column += current.length;
      continue;
    }

    switch (current.t) {
      case 'concat':
        for (let index = current.parts.length - 1; index >= 0; index -= 1) {
          stack.push({ indent: item.indent, mode: item.mode, doc: current.parts[index] as Doc });
        }
        break;
      case 'indent':
        stack.push({ indent: item.indent + INDENT_WIDTH, mode: item.mode, doc: current.doc });
        break;
      case 'group': {
        const mode: Mode = fits(
          { indent: item.indent, mode: 'flat', doc: current.doc },
          width - column,
          stack,
        )
          ? 'flat'
          : 'break';
        stack.push({ indent: item.indent, mode, doc: current.doc });
        break;
      }
      case 'line':
        if (item.mode === 'flat') {
          output.push(' ');
          column += 1;
        } else {
          newline(item.indent);
        }
        break;
      case 'softline':
        if (item.mode === 'break') newline(item.indent);
        break;
      case 'hardline':
        newline(item.indent);
        break;
      case 'ifbreak':
        stack.push({
          indent: item.indent,
          mode: item.mode,
          doc: item.mode === 'break' ? current.broken : current.flat,
        });
        break;
    }
  }

  // A hard break inside an indented region can leave trailing spaces; none may survive.
  return output
    .join('')
    .split('\n')
    .map((lineText) => lineText.trimEnd())
    .join('\n');
}

/** True when `next` and everything after it fits in `remaining` columns without a hard break. */
function fits(next: Item, remaining: number, rest: readonly Item[]): boolean {
  let budget = remaining;
  const stack: Item[] = [{ indent: next.indent, mode: 'flat', doc: next.doc }];
  let restIndex = rest.length - 1;

  for (;;) {
    if (budget < 0) return false;
    const item = stack.pop();
    if (item === undefined) {
      const outer = restIndex >= 0 ? rest[restIndex] : undefined;
      if (outer === undefined) return true;
      restIndex -= 1;
      stack.push({ indent: outer.indent, mode: 'flat', doc: outer.doc });
      continue;
    }

    const current = item.doc;
    if (typeof current === 'string') {
      budget -= current.length;
      continue;
    }

    switch (current.t) {
      case 'concat':
        for (let index = current.parts.length - 1; index >= 0; index -= 1) {
          stack.push({ indent: item.indent, mode: 'flat', doc: current.parts[index] as Doc });
        }
        break;
      case 'indent':
        stack.push({ indent: item.indent, mode: 'flat', doc: current.doc });
        break;
      case 'group':
        stack.push({ indent: item.indent, mode: 'flat', doc: current.doc });
        break;
      case 'line':
        budget -= 1;
        break;
      case 'softline':
        break;
      case 'hardline':
        // A hard break always fits: the content after it starts on a fresh line.
        return true;
      case 'ifbreak':
        stack.push({ indent: item.indent, mode: 'flat', doc: current.flat });
        break;
    }
  }
}
