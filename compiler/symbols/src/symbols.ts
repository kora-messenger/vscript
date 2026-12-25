/**
 * Symbols and scopes.
 *
 * A symbol is the stable internal identity of a declaration: every reference the resolver links
 * points at one of these, so later stages (the type checker, the language server) can ask "what
 * does this name mean" without re-walking scopes.
 *
 * Scopes follow specification/TYPES.md section 7: prelude, module, block scopes nested inside
 * functions and methods, plus one scope per struct for its field and method namespace.
 */

import type { SourceSpan } from '@vscript/lexer';

/** What a name declares. */
export enum SymbolKind {
  Variable = 'Variable',
  Constant = 'Constant',
  Function = 'Function',
  Struct = 'Struct',
  Enum = 'Enum',
  EnumMember = 'EnumMember',
  Parameter = 'Parameter',
  Field = 'Field',
  Method = 'Method',
  Import = 'Import',
  Self = 'Self',
  BuiltinType = 'BuiltinType',
  BuiltinFunction = 'BuiltinFunction',
}

/** Symbols that may appear in a type position. */
export function isTypeSymbol(kind: SymbolKind): boolean {
  return kind === SymbolKind.Struct || kind === SymbolKind.Enum || kind === SymbolKind.BuiltinType;
}

/** Symbols that denote a value. */
export function isValueSymbol(kind: SymbolKind): boolean {
  return (
    kind === SymbolKind.Variable ||
    kind === SymbolKind.Constant ||
    kind === SymbolKind.Parameter ||
    kind === SymbolKind.Function ||
    kind === SymbolKind.BuiltinFunction ||
    kind === SymbolKind.Self ||
    kind === SymbolKind.EnumMember
  );
}

export interface Symbol {
  /** Stable identifier, unique within one analysis. */
  readonly id: number;
  readonly name: string;
  readonly kind: SymbolKind;
  /** Span of the name in its declaration. */
  readonly span: SourceSpan;
  /** Module the declaration belongs to. */
  readonly moduleId: string;
  /** True when the declaration is reachable from another module. */
  readonly isExported: boolean;
  /**
   * Offset from which the name may be referenced. A binding is visible from the end of its
   * declaring statement (LANGUAGE.md 5.1), so this is the end offset of that statement.
   */
  readonly visibleFrom: number;
  /** Span of the whole declaration, when it is larger than the name. */
  readonly declarationSpan?: SourceSpan;
}

export type ScopeKind = 'prelude' | 'module' | 'struct' | 'enum' | 'function' | 'block';

/** A name in a scope: the symbol it denotes and the offset from which it is visible. */
export interface Binding {
  readonly symbol: Symbol;
  readonly visibleFrom: number;
}

/** Result of a lookup: the symbol found, and whether it was visible at the reference. */
export interface LookupResult {
  readonly symbol: Symbol;
  readonly visible: boolean;
}

/** One lexical scope. Scopes are a chain: lookup walks parents. */
export class Scope {
  readonly id: number;
  readonly kind: ScopeKind;
  readonly parent: Scope | undefined;
  readonly span: SourceSpan | undefined;
  /** Name of the module this scope belongs to, for diagnostics. */
  readonly moduleId: string;

  private readonly members = new Map<string, Binding>();

  constructor(
    id: number,
    kind: ScopeKind,
    parent: Scope | undefined,
    span: SourceSpan | undefined,
    moduleId: string,
  ) {
    this.id = id;
    this.kind = kind;
    this.parent = parent;
    this.span = span;
    this.moduleId = moduleId;
  }

  /**
   * Add a symbol to this scope.
   *
   * @returns the symbol that already held the name, or undefined when the name was free.
   */
  define(symbol: Symbol, visibleFrom: number = symbol.visibleFrom): Symbol | undefined {
    const existing = this.members.get(symbol.name);
    if (existing !== undefined) return existing.symbol;
    this.members.set(symbol.name, { symbol, visibleFrom });
    return undefined;
  }

  /** Symbol declared in exactly this scope. */
  get(name: string): Symbol | undefined {
    return this.members.get(name)?.symbol;
  }

  has(name: string): boolean {
    return this.members.has(name);
  }

  entries(): readonly Symbol[] {
    return [...this.members.values()].map((binding) => binding.symbol);
  }

  get size(): number {
    return this.members.size;
  }

  /**
   * Look a name up through the scope chain.
   *
   * Returns the nearest declaration even when it is not yet visible at `atOffset`, so the caller
   * can distinguish "undeclared" from "used before its declaration completes" (both VSC3006, with
   * different messages).
   */
  lookup(name: string): LookupResult | undefined {
    return this.lookupAt(name, Number.POSITIVE_INFINITY);
  }

  /** Like `lookup`, but reports a symbol that exists yet is not visible at `atOffset`. */
  lookupAt(name: string, atOffset: number): LookupResult | undefined {
    const binding = this.members.get(name);
    if (binding === undefined) return this.parent?.lookupAt(name, atOffset);
    if (atOffset >= binding.visibleFrom) return { symbol: binding.symbol, visible: true };
    // A binding that has not completed its declaration is not in scope yet, so lookup keeps
    // walking outward (LANGUAGE.md 5.1). When nothing outward matches, this nearest hidden
    // binding is reported so the caller can say "used before its declaration completes".
    const outer = this.parent?.lookupAt(name, atOffset);
    return outer?.visible === true ? outer : { symbol: binding.symbol, visible: false };
  }
}

/** Owns symbol and scope identity for one analysis. */
export class SymbolTable {
  private nextSymbolId = 1;
  private nextScopeId = 1;
  private readonly symbols: Symbol[] = [];

  createSymbol(input: Omit<Symbol, 'id'> & { readonly name: string }): Symbol {
    const symbol: Symbol = { id: this.nextSymbolId, ...input };
    this.nextSymbolId += 1;
    this.symbols.push(symbol);
    return symbol;
  }

  createScope(
    kind: ScopeKind,
    parent: Scope | undefined,
    span: SourceSpan | undefined,
    moduleId: string,
  ): Scope {
    const scope = new Scope(this.nextScopeId, kind, parent, span, moduleId);
    this.nextScopeId += 1;
    return scope;
  }

  all(): readonly Symbol[] {
    return this.symbols;
  }

  get(symbolId: number): Symbol | undefined {
    return this.symbols.find((symbol) => symbol.id === symbolId);
  }
}
