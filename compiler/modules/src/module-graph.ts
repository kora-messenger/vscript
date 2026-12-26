/**
 * The module graph.
 *
 * Implements specification/MODULES.md: specifiers are validated, resolved against the importing
 * module's directory, linked to their target module, and the graph must be acyclic. Loading is
 * depth first in source order, so module traversal and diagnostics are deterministic.
 */

import { parse } from '@vscript/parser';
import type { ImportDeclaration } from '@vscript/ast';
import { DiagnosticCode, SourceFile, type Diagnostic, type SourceSpan } from '@vscript/lexer';

import type { ModuleFileSystem } from './file-system.js';
import { dirnamePath, joinPath, normalizePath, stripExtension } from './paths.js';

export interface ImportBinding {
  /** Module that contains the import declaration. */
  readonly moduleId: string;
  readonly specifier: string;
  readonly alias: string;
  readonly specifierSpan: SourceSpan;
  readonly aliasSpan: SourceSpan;
  readonly declaration: ImportDeclaration;
  /** Module id of the resolved target, or undefined when resolution failed. */
  readonly targetId: string | undefined;
}

export interface Module {
  /** Stable identity: the module path without '.vs', relative to the module root. */
  readonly id: string;
  readonly path: string;
  readonly source: SourceFile;
  readonly program: import('@vscript/ast').Program;
  readonly imports: readonly ImportBinding[];
  /** Lexical and syntax diagnostics for this module. */
  readonly diagnostics: readonly Diagnostic[];
}

export interface ModuleGraph {
  readonly entryId: string;
  readonly modules: ReadonlyMap<string, Module>;
  /** Module ids, dependencies before dependents. */
  readonly order: readonly string[];
  /** Every diagnostic in the project, grouped by module in `order` and sorted by position. */
  readonly diagnostics: readonly Diagnostic[];
  /** Graph diagnostics (VSC4xxx) per module, so later stages can merge them in place. */
  readonly diagnosticsByModule: ReadonlyMap<string, readonly Diagnostic[]>;
  readonly hasErrors: boolean;
}

export interface ModuleGraphOptions {
  readonly maxDiagnostics?: number;
}

const MAX_DIAGNOSTICS = 500;

/** Why a specifier is malformed, or undefined when it is acceptable (MODULES.md section 2). */
export function validateSpecifier(specifier: string): string | undefined {
  if (specifier.length === 0) return 'a module specifier must not be empty';
  if (specifier.includes('\\')) return "a module specifier must use '/' as its separator";
  if (specifier.startsWith('/')) return 'a module specifier must not start with "/"';
  if (/^[A-Za-z]:/.test(specifier)) return 'a module specifier must not contain a drive letter';
  if (specifier.endsWith('.vs')) return 'a module specifier must not end with ".vs"';
  if (specifier.includes('\0')) return 'a module specifier must not contain a null character';
  for (const segment of specifier.split('/')) {
    if (segment === '') return 'a module specifier must not contain an empty segment';
    if (segment === '.') return 'a module specifier must not contain a "." segment';
    if (segment === '..') return 'a module specifier must not contain a ".." segment';
  }
  return undefined;
}

/** The file a specifier names, relative to the importing module's directory. */
function modulePathFor(importerPath: string, specifier: string): string | undefined {
  const resolved = joinPath(dirnamePath(importerPath), `${specifier}.vs`);
  return resolved === '' ? undefined : resolved;
}

function describe(span: SourceSpan): string {
  return `line ${span.start.line}, column ${span.start.column}`;
}

/** Build the graph reachable from `entryPath`. */
export function buildModuleGraph(
  entryPath: string,
  fs: ModuleFileSystem,
  options: ModuleGraphOptions = {},
): ModuleGraph {
  const maxDiagnostics = options.maxDiagnostics ?? MAX_DIAGNOSTICS;
  const entry = normalizePath(entryPath);
  const root = dirnamePath(entry);
  const modules = new Map<string, Module>();
  const order: string[] = [];
  const extra = new Map<string, Diagnostic[]>();
  const active: { readonly path: string; readonly enteredVia: ImportBinding | undefined }[] = [];
  const reportedCycles = new Set<string>();

  const idFor = (path: string): string => {
    const relative =
      root === '' ? path : path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;
    return stripExtension(relative);
  };

  const reportAt = (
    moduleId: string,
    code: DiagnosticCode,
    message: string,
    span: SourceSpan,
  ): void => {
    const list = extra.get(moduleId) ?? [];
    const moduleDiagnostics = modules.get(moduleId)?.diagnostics.length ?? 0;
    if (list.length + moduleDiagnostics >= maxDiagnostics) return;
    list.push({ code, severity: 'error', message, span });
    extra.set(moduleId, list);
  };

  const baseBinding = (
    moduleId: string,
    declaration: ImportDeclaration,
  ): Omit<ImportBinding, 'targetId'> => ({
    moduleId,
    specifier: declaration.specifier,
    alias: declaration.alias,
    specifierSpan: declaration.specifierSpan,
    aliasSpan: declaration.aliasSpan,
    declaration,
  });

  const linkImport = (
    moduleId: string,
    modulePath: string,
    declaration: ImportDeclaration,
  ): ImportBinding => {
    const malformed = validateSpecifier(declaration.specifier);
    if (malformed !== undefined) {
      reportAt(
        moduleId,
        DiagnosticCode.MalformedModuleSpecifier,
        malformed,
        declaration.specifierSpan,
      );
      return { ...baseBinding(moduleId, declaration), targetId: undefined };
    }
    if (declaration.specifier.startsWith('std/')) {
      // Standard-library modules resolve through the file system's standard-library root, which is
      // where MODULES.md §2 puts them in the resolution order.
      const path = `${declaration.specifier}.vs`;
      if (!fs.exists(path)) {
        reportAt(
          moduleId,
          DiagnosticCode.UnresolvedModule,
          `standard library module '${declaration.specifier}' does not exist`,
          declaration.specifierSpan,
        );
        return { ...baseBinding(moduleId, declaration), targetId: undefined };
      }
      return { ...baseBinding(moduleId, declaration), targetId: idFor(path) };
    }
    const path = modulePathFor(modulePath, declaration.specifier);
    if (path === undefined || !fs.exists(path)) {
      reportAt(
        moduleId,
        DiagnosticCode.UnresolvedModule,
        `module '${declaration.specifier}' does not resolve to a '.vs' file next to '${modulePath}'`,
        declaration.specifierSpan,
      );
      return { ...baseBinding(moduleId, declaration), targetId: undefined };
    }
    return { ...baseBinding(moduleId, declaration), targetId: idFor(path) };
  };

  const reportCycle = (cycleImports: readonly ImportBinding[]): void => {
    for (const cycleImport of cycleImports) {
      const key = `${cycleImport.moduleId}:${cycleImport.specifierSpan.start.offset}`;
      if (reportedCycles.has(key)) continue;
      reportedCycles.add(key);
      reportAt(
        cycleImport.moduleId,
        DiagnosticCode.ImportCycle,
        `import cycle: '${cycleImport.specifier}' leads back to a module that is still loading`,
        cycleImport.specifierSpan,
      );
    }
  };

  const load = (path: string, enteredVia: ImportBinding | undefined): Module | undefined => {
    const id = idFor(path);
    const existing = modules.get(id);
    if (existing !== undefined) return existing;

    const text = fs.read(path);
    if (text === undefined) return undefined;

    const source = new SourceFile(path, text);
    const parsed = parse(source);
    const imports = parsed.program.imports.map((declaration) => linkImport(id, path, declaration));

    const aliasSpans = new Map<string, ImportBinding>();
    for (const binding of imports) {
      if (binding.alias === '') continue;
      const previous = aliasSpans.get(binding.alias);
      if (previous !== undefined) {
        reportAt(
          id,
          DiagnosticCode.DuplicateImportAlias,
          `duplicate import alias '${binding.alias}'; the first one is at ${describe(previous.aliasSpan)}`,
          binding.aliasSpan,
        );
      } else {
        aliasSpans.set(binding.alias, binding);
      }
    }

    const module: Module = {
      id,
      path,
      source,
      program: parsed.program,
      imports,
      diagnostics: parsed.diagnostics,
    };
    modules.set(id, module);
    active.push({ path, enteredVia });

    for (const binding of imports) {
      if (binding.targetId === undefined) continue;
      const targetPath = modulePathFor(path, binding.specifier);
      if (targetPath === undefined) continue;

      if (targetPath === path) {
        reportCycle([binding]);
        continue;
      }

      const activeIndex = active.findIndex((candidate) => candidate.path === targetPath);
      if (activeIndex !== -1) {
        const cycleImports: ImportBinding[] = [];
        for (let index = activeIndex + 1; index < active.length; index += 1) {
          const entered = active[index]?.enteredVia;
          if (entered !== undefined) cycleImports.push(entered);
        }
        cycleImports.push(binding);
        reportCycle(cycleImports);
        continue;
      }

      load(targetPath, binding);
    }

    active.pop();
    order.push(id);
    return module;
  };

  const entryModule = load(entry, undefined);
  if (entryModule === undefined) {
    const source = new SourceFile(entry, '');
    return {
      entryId: idFor(entry),
      modules,
      order,
      diagnostics: [
        {
          code: DiagnosticCode.UnresolvedModule,
          severity: 'error',
          message: `entry module '${entry}' could not be read`,
          span: source.span(0, 0),
        },
      ],
      diagnosticsByModule: new Map(),
      hasErrors: true,
    };
  }

  const diagnostics: Diagnostic[] = [];
  const diagnosticsByModule = new Map<string, readonly Diagnostic[]>();
  for (const id of order) {
    const module = modules.get(id);
    if (module === undefined) continue;
    const merged = [...module.diagnostics, ...(extra.get(id) ?? [])];
    merged.sort((left, right) => left.span.start.offset - right.span.start.offset);
    diagnosticsByModule.set(id, merged);
    diagnostics.push(...merged);
  }

  return {
    entryId: entryModule.id,
    modules,
    order,
    diagnostics,
    diagnosticsByModule,
    hasErrors: diagnostics.some((diagnostic) => diagnostic.severity === 'error'),
  };
}
