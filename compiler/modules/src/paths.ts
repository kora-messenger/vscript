/** POSIX path helpers. Module paths are always '/'-separated and never absolute. */

export function normalizePath(path: string): string {
  const parts: string[] = [];
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      parts.pop();
      continue;
    }
    parts.push(segment);
  }
  return parts.join('/');
}

export function joinPath(directory: string, path: string): string {
  return normalizePath(directory === '' ? path : `${directory}/${path}`);
}

export function dirnamePath(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? '' : path.slice(0, index);
}

export function basenamePath(path: string): string {
  const index = path.lastIndexOf('/');
  return index === -1 ? path : path.slice(index + 1);
}

/** Strip a trailing '.vs'. */
export function stripExtension(path: string): string {
  return path.endsWith('.vs') ? path.slice(0, -3) : path;
}
