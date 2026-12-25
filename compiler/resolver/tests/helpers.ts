/** Shared helpers for resolver tests. */

import { createMemoryFileSystem, type ModuleFileSystem } from '@vscript/modules';
import { analyze, type AnalysisResult, type ResolverOptions } from '../src/index.js';
import type { Symbol } from '@vscript/symbols';

export function files(entries: Record<string, string>): ModuleFileSystem {
  return createMemoryFileSystem(entries);
}

export function analyzeFiles(
  entries: Record<string, string>,
  entry = 'main.vs',
  options: ResolverOptions = {},
): AnalysisResult {
  return analyze(entry, files(entries), options);
}

export function codes(result: AnalysisResult): string[] {
  return result.diagnostics.map((diagnostic) => diagnostic.code);
}

export function errorCodes(result: AnalysisResult): string[] {
  return result.diagnostics
    .filter((diagnostic) => diagnostic.severity === 'error')
    .map((diagnostic) => diagnostic.code);
}

export function warningCodes(result: AnalysisResult): string[] {
  return result.diagnostics
    .filter((diagnostic) => diagnostic.severity === 'warning')
    .map((diagnostic) => diagnostic.code);
}

/** Wrap statements in `fn main() { ... }`. */
export function main(body: string): string {
  return `fn main() {\n${body}}\n`;
}

export function symbolsNamed(result: AnalysisResult, name: string): Symbol[] {
  return result.symbols.all().filter((symbol) => symbol.name === name);
}

export function boundSymbols(result: AnalysisResult): Symbol[] {
  return [...result.bindings.values()];
}
