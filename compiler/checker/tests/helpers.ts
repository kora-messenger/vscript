/** Shared helpers for type checker tests. */

import { createMemoryFileSystem } from '@vscript/modules';
import { check, type CheckOptions, type CheckResult } from '@vscript/checker';

export function checkSource(
  source: string,
  options: CheckOptions = {},
  files: Record<string, string> = {},
): CheckResult {
  return check('main.vs', createMemoryFileSystem({ 'main.vs': source, ...files }), {
    warnUnusedBindings: false,
    ...options,
  });
}

/** Wrap statements in a `main` body. */
export function main(body: string): string {
  return `fn main() {\n${body}\n}\n`;
}

export function errorCodes(result: CheckResult): string[] {
  return result.diagnostics
    .filter((diagnostic) => diagnostic.severity === 'error')
    .map((diagnostic) => diagnostic.code);
}

export function warningCodes(result: CheckResult): string[] {
  return result.diagnostics
    .filter((diagnostic) => diagnostic.severity === 'warning')
    .map((diagnostic) => diagnostic.code);
}

export function messages(result: CheckResult): string[] {
  return result.diagnostics.map((diagnostic) => diagnostic.message);
}
