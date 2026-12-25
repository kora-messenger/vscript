/**
 * Name resolution.
 *
 * Resolves every identifier to the declaration it denotes, following specification/TYPES.md
 * section 7 (prelude, module, block scopes) and specification/MODULES.md section 4 (visibility).
 * It performs no type checking: what a name means is decided here, what type it has is not.
 */

import type {
  Block,
  EnumDeclaration,
  Expression,
  ForStatement,
  FunctionDeclaration,
  ImportDeclaration,
  MemberExpression,
  Program,
  Statement,
  StructDeclaration,
  TryStatement,
  TypeExpression,
  TopLevelDeclaration,
} from '@vscript/ast';
import { DiagnosticCode, type Diagnostic, type SourceSpan } from '@vscript/lexer';
import {
  buildModuleGraph,
  type Module,
  type ModuleFileSystem,
  type ModuleGraph,
} from '@vscript/modules';
import { Scope, SymbolKind, SymbolTable, isTypeSymbol, type Symbol } from '@vscript/symbols';

/** Names the prelude provides (TYPES.md sections 5 and 7). */
export const PRELUDE_TYPE_NAMES: readonly string[] = [
  'Int',
  'Float',
  'String',
  'Bool',
  'Unit',
  'Error',
  'List',
  'Map',
];
export const PRELUDE_FUNCTION_NAMES: readonly string[] = ['print', 'println', 'eprintln'];

export type ReferenceRole = 'value' | 'type' | 'member';

export interface Reference {
  readonly name: string;
  readonly span: SourceSpan;
  readonly moduleId: string;
  readonly role: ReferenceRole;
  readonly symbolId: number | undefined;
}

export interface ModuleAnalysis {
  readonly module: Module;
  readonly scope: Scope;
  /** Declaration node to the symbol it introduces (functions, structs, enums, consts, bindings). */
  readonly declarations: ReadonlyMap<object, Symbol>;
  readonly references: readonly Reference[];
  readonly diagnostics: readonly Diagnostic[];
}

export interface AnalysisResult {
  readonly graph: ModuleGraph;
  readonly modules: readonly ModuleAnalysis[];
  readonly diagnostics: readonly Diagnostic[];
  readonly hasErrors: boolean;
  readonly symbols: SymbolTable;
  /** Every resolved AST node mapped to the symbol it denotes. */
  readonly bindings: ReadonlyMap<object, Symbol>;
  /** Every declaration node in the project, mapped to its symbol. */
  readonly declarations: ReadonlyMap<object, Symbol>;
}

export interface ResolverOptions {
  readonly maxDiagnostics?: number;
  readonly warnUnusedImports?: boolean;
}

const MAX_DIAGNOSTICS = 500;

function emptySpan(): SourceSpan {
  const position = { offset: 0, line: 1, column: 1 };
  return { start: position, end: position };
}

function createPreludeScope(table: SymbolTable): Scope {
  const scope = table.createScope('prelude', undefined, undefined, '<prelude>');
  for (const name of PRELUDE_TYPE_NAMES) {
    scope.define(
      table.createSymbol({
        name,
        kind: SymbolKind.BuiltinType,
        span: emptySpan(),
        moduleId: '<prelude>',
        isExported: true,
        visibleFrom: 0,
      }),
      0,
    );
  }
  for (const name of PRELUDE_FUNCTION_NAMES) {
    scope.define(
      table.createSymbol({
        name,
        kind: SymbolKind.BuiltinFunction,
        span: emptySpan(),
        moduleId: '<prelude>',
        isExported: true,
        visibleFrom: 0,
      }),
      0,
    );
  }
  return scope;
}

class ModuleResolver {
  private readonly program: Program;
  private readonly moduleScope: Scope;
  private readonly declared = new Map<object, Symbol>();
  private readonly memberScopes = new Map<number, Scope>();
  private readonly diagnostics: Diagnostic[] = [];
  private readonly references: Reference[] = [];
  private readonly importSymbols: Symbol[] = [];
  private readonly usedImports = new Set<string>();
  private scope: Scope;
  private depth = 0;

  constructor(
    private readonly module: Module,
    private readonly table: SymbolTable,
    prelude: Scope,
    private readonly moduleScopes: Map<string, Scope>,
    private readonly bindings: Map<object, Symbol>,
    private readonly options: ResolverOptions,
  ) {
    this.program = module.program;
    this.moduleScope = table.createScope('module', prelude, this.program.span, module.id);
    this.scope = this.moduleScope;
  }

  run(): ModuleAnalysis {
    for (const declaration of this.program.imports) this.declareImport(declaration);
    for (const declaration of this.program.declarations) this.declareTopLevel(declaration);
    for (const declaration of this.program.declarations) this.resolveTopLevel(declaration);

    if (this.options.warnUnusedImports !== false) {
      for (const symbol of this.importSymbols) {
        if (this.usedImports.has(symbol.name)) continue;
        this.warn(
          DiagnosticCode.UnusedImport,
          `import '${symbol.name}' is never used in this module`,
          symbol.span,
        );
      }
    }

    this.diagnostics.sort((left, right) => left.span.start.offset - right.span.start.offset);
    return {
      module: this.module,
      scope: this.moduleScope,
      declarations: this.declared,
      references: this.references,
      diagnostics: this.diagnostics,
    };
  }

  // --- declaration ---------------------------------------------------------------------------

  private declareImport(declaration: ImportDeclaration): void {
    if (declaration.alias === '') return;
    const symbol = this.table.createSymbol({
      name: declaration.alias,
      kind: SymbolKind.Import,
      span: declaration.aliasSpan,
      moduleId: this.module.id,
      isExported: false,
      visibleFrom: declaration.span.end.offset,
      declarationSpan: declaration.span,
    });
    const existing = this.moduleScope.define(symbol);
    if (existing !== undefined) {
      // Two imports with one alias are VSC4004, reported by the module graph.
      if (existing.kind !== SymbolKind.Import) {
        this.duplicate(existing, declaration.aliasSpan);
        return;
      }
      return;
    }
    this.importSymbols.push(symbol);
    this.declared.set(declaration, symbol);
  }

  private declareTopLevel(declaration: TopLevelDeclaration): void {
    const isExported = (declaration as { readonly isExported?: boolean }).isExported ?? false;
    this.declare(declaration, this.moduleScope, this.topLevelName(declaration), isExported);
  }

  private topLevelName(declaration: TopLevelDeclaration): string {
    switch (declaration.kind) {
      case 'FunctionDeclaration':
      case 'StructDeclaration':
      case 'EnumDeclaration':
      case 'ConstantDeclaration':
        return declaration.name;
      default:
        return '';
    }
  }

  /**
   * Register a declaration in `scope`.
   *
   * Values become visible when their declaration completes (LANGUAGE.md 5.1, 8.1). Types become
   * visible at their name, so a struct may refer to itself and annotations may name a type that is
   * declared later in the same module.
   */
  private declare(
    declaration: object,
    scope: Scope,
    name: string,
    isExported: boolean,
    kindOverride?: SymbolKind,
    visibleFromOverride?: number,
  ): Symbol | undefined {
    if (name === '') return undefined;
    const node = declaration as { readonly kind: string; readonly span: SourceSpan };
    const nameSpan = (declaration as { readonly nameSpan?: SourceSpan }).nameSpan ?? node.span;
    const kind = kindOverride ?? kindFor(node.kind);
    const isType = kind === SymbolKind.Struct || kind === SymbolKind.Enum;
    const symbol = this.table.createSymbol({
      name,
      kind,
      span: nameSpan,
      moduleId: this.module.id,
      isExported,
      visibleFrom: visibleFromOverride ?? (isType ? nameSpan.start.offset : node.span.end.offset),
      declarationSpan: node.span,
    });
    const existing = scope.define(symbol);
    if (existing !== undefined) {
      this.duplicate(existing, nameSpan);
      return existing;
    }
    this.declared.set(declaration, symbol);
    if (scope.kind !== 'prelude' && PRELUDE_TYPE_NAMES.includes(name)) {
      this.warn(
        DiagnosticCode.ShadowsPreludeType,
        `'${name}' shadows the prelude type '${name}'; readers may confuse the two`,
        nameSpan,
      );
    }
    return symbol;
  }

  private duplicate(existing: Symbol, span: SourceSpan): void {
    this.error(
      DiagnosticCode.DuplicateDeclaration,
      `'${existing.name}' is already declared at line ${existing.span.start.line}, column ${existing.span.start.column}`,
      span,
    );
  }

  // --- resolution ----------------------------------------------------------------------------

  private resolveTopLevel(declaration: TopLevelDeclaration): void {
    this.resolveDeclaration(declaration, this.moduleScope);
  }

  private resolveDeclaration(declaration: TopLevelDeclaration | Statement, owner: Scope): void {
    switch (declaration.kind) {
      case 'FunctionDeclaration':
        this.resolveFunction(declaration, owner, undefined);
        return;
      case 'StructDeclaration':
        this.resolveStruct(declaration, owner);
        return;
      case 'EnumDeclaration':
        this.resolveEnum(declaration, owner);
        return;
      case 'ConstantDeclaration':
        this.resolveType(declaration.typeAnnotation);
        this.resolveExpression(declaration.value);
        return;
      default:
        return;
    }
  }

  private resolveFunction(
    declaration: FunctionDeclaration,
    parent: Scope,
    ownerStruct: Scope | undefined,
  ): void {
    const symbol = this.declared.get(declaration);
    const scope = this.table.createScope('function', parent, declaration.body.span, this.module.id);
    const previous = this.scope;
    this.scope = scope;
    this.depth += 1;

    if (ownerStruct !== undefined) {
      scope.define(
        this.table.createSymbol({
          name: 'self',
          kind: SymbolKind.Self,
          span: declaration.nameSpan,
          moduleId: this.module.id,
          isExported: false,
          visibleFrom: 0,
          declarationSpan: declaration.span,
        }),
        0,
      );
    } else if (symbol !== undefined) {
      // A function may call itself (LANGUAGE.md 8.2), so its own name is visible in its body.
      scope.define(symbol, 0);
    }

    for (const parameter of declaration.parameters) {
      this.resolveType(parameter.type);
      this.declare(parameter, scope, parameter.name, false, SymbolKind.Parameter);
    }
    if (declaration.returnType !== undefined) this.resolveType(declaration.returnType);
    this.resolveBlock(declaration.body);

    this.depth -= 1;
    this.scope = previous;
  }

  private resolveStruct(declaration: StructDeclaration, parent: Scope): void {
    const symbol = this.declared.get(declaration);
    const structScope = this.table.createScope('struct', parent, declaration.span, this.module.id);
    if (symbol !== undefined) {
      structScope.define(symbol, declaration.span.start.offset);
      this.memberScopes.set(symbol.id, structScope);
    }
    for (const member of declaration.members) {
      if (member.kind === 'FieldDeclaration') {
        this.declare(member, structScope, member.name, true, SymbolKind.Field);
        this.resolveType(member.type);
      } else {
        this.declare(member, structScope, member.name, true, SymbolKind.Method);
        this.resolveFunction(member, structScope, structScope);
      }
    }
  }

  private resolveEnum(declaration: EnumDeclaration, parent: Scope): void {
    const symbol = this.declared.get(declaration);
    const enumScope = this.table.createScope('enum', parent, declaration.span, this.module.id);
    if (symbol !== undefined) {
      enumScope.define(symbol, declaration.span.start.offset);
      this.memberScopes.set(symbol.id, enumScope);
    }
    for (const member of declaration.members) {
      this.declare(member, enumScope, member.name, true, SymbolKind.EnumMember);
    }
  }

  private resolveBlock(block: Block): void {
    const scope = this.table.createScope('block', this.scope, block.span, this.module.id);
    const previous = this.scope;
    this.scope = scope;
    this.depth += 1;
    if (this.depth > 200) {
      this.scope = previous;
      this.depth -= 1;
      return;
    }
    for (const statement of block.statements) this.declareStatement(statement, scope);
    for (const statement of block.statements) this.resolveStatement(statement);
    this.depth -= 1;
    this.scope = previous;
  }

  private declareStatement(statement: Statement, scope: Scope): void {
    switch (statement.kind) {
      case 'VariableDeclaration':
        this.declare(statement, scope, statement.name, false, SymbolKind.Variable);
        return;
      case 'ConstantDeclaration':
        this.declare(statement, scope, statement.name, false, SymbolKind.Constant);
        return;
      case 'FunctionDeclaration':
      case 'StructDeclaration':
      case 'EnumDeclaration':
        this.declare(statement, scope, this.topLevelName(statement), false);
        return;
      default:
        return;
    }
  }

  private resolveStatement(statement: Statement): void {
    switch (statement.kind) {
      case 'VariableDeclaration': {
        if (statement.typeAnnotation !== undefined) this.resolveType(statement.typeAnnotation);
        if (statement.initializer !== undefined) this.resolveExpression(statement.initializer);
        return;
      }
      case 'ConstantDeclaration':
        this.resolveType(statement.typeAnnotation);
        this.resolveExpression(statement.value);
        return;
      case 'FunctionDeclaration':
      case 'StructDeclaration':
      case 'EnumDeclaration':
        this.resolveDeclaration(statement, this.scope);
        return;
      case 'Block':
        this.resolveBlock(statement);
        return;
      case 'IfStatement': {
        this.resolveExpression(statement.condition);
        this.resolveBlock(statement.thenBlock);
        if (statement.elseBranch !== undefined) {
          if (statement.elseBranch.kind === 'Block') this.resolveBlock(statement.elseBranch);
          else this.resolveStatement(statement.elseBranch);
        }
        return;
      }
      case 'WhileStatement':
        this.resolveExpression(statement.condition);
        this.resolveBlock(statement.body);
        return;
      case 'ForStatement':
        this.resolveFor(statement);
        return;
      case 'ReturnStatement':
        if (statement.value !== undefined) this.resolveExpression(statement.value);
        return;
      case 'ThrowStatement':
        this.resolveExpression(statement.value);
        return;
      case 'TryStatement':
        this.resolveTry(statement);
        return;
      case 'ExpressionStatement':
        this.resolveExpression(statement.expression);
        return;
      default:
        return;
    }
  }

  private resolveFor(statement: ForStatement): void {
    const scope = this.table.createScope('block', this.scope, statement.span, this.module.id);
    const previous = this.scope;
    this.scope = scope;
    this.resolveExpression(statement.iterable);
    this.declare(
      statement,
      scope,
      statement.bindingName,
      false,
      SymbolKind.Variable,
      statement.bindingSpan.end.offset,
    );
    this.resolveBlock(statement.body);
    this.scope = previous;
  }

  private resolveTry(statement: TryStatement): void {
    this.resolveBlock(statement.tryBlock);
    const scope = this.table.createScope(
      'block',
      this.scope,
      statement.catchBlock.span,
      this.module.id,
    );
    const previous = this.scope;
    this.scope = scope;
    const parameter = statement.catchParameter;
    if (parameter !== undefined && parameter.name !== '') {
      if (parameter.type !== undefined) this.resolveType(parameter.type);
      this.declare(parameter, scope, parameter.name, false, SymbolKind.Variable);
    }
    this.resolveBlock(statement.catchBlock);
    this.scope = previous;
  }

  private resolveExpression(expression: Expression): void {
    switch (expression.kind) {
      case 'Identifier':
        this.resolveValueName(expression.name, expression.span, expression);
        return;
      case 'MemberExpression':
        this.resolveMember(expression);
        return;
      case 'StructLiteral': {
        this.resolveTypeName(expression.typeName, expression.typeSpan, expression);
        for (const field of expression.fields) this.resolveExpression(field.value);
        return;
      }
      case 'CallExpression':
        this.resolveExpression(expression.callee);
        for (const argument of expression.arguments) this.resolveExpression(argument.value);
        return;
      case 'ListLiteral':
        for (const element of expression.elements) this.resolveExpression(element);
        return;
      case 'MapLiteral':
        for (const entry of expression.entries) {
          this.resolveExpression(entry.key);
          this.resolveExpression(entry.value);
        }
        return;
      case 'UnaryExpression':
        this.resolveExpression(expression.operand);
        return;
      case 'BinaryExpression':
        this.resolveExpression(expression.left);
        this.resolveExpression(expression.right);
        return;
      case 'AssignmentExpression':
        this.resolveExpression(expression.target);
        this.resolveExpression(expression.value);
        return;
      case 'IndexExpression':
        this.resolveExpression(expression.object);
        this.resolveExpression(expression.index);
        return;
      default:
        return;
    }
  }

  private resolveMember(expression: MemberExpression): void {
    if (expression.object.kind !== 'Identifier') {
      this.resolveExpression(expression.object);
      return;
    }
    const name = expression.object.name;
    const found = this.scope.lookupAt(name, expression.object.span.start.offset);
    if (found === undefined) {
      this.error(
        DiagnosticCode.UndeclaredName,
        `'${name}' is not declared`,
        expression.object.span,
      );
      return;
    }
    if (!found.visible) {
      this.error(
        DiagnosticCode.UndeclaredName,
        `'${name}' is used before its declaration completes`,
        expression.object.span,
      );
      return;
    }
    this.bind(expression.object, found.symbol, name, 'value');
    if (found.symbol.kind === SymbolKind.Import) {
      this.resolveImportedMember(found.symbol, expression);
      return;
    }
    if (found.symbol.kind === SymbolKind.Enum) {
      const enumScope = this.memberScopes.get(found.symbol.id);
      const member = enumScope?.get(expression.property);
      if (member === undefined) {
        this.error(
          DiagnosticCode.UnknownMember,
          `enum '${name}' has no member '${expression.property}'`,
          expression.propertySpan,
        );
        return;
      }
      this.bind(expression, member, expression.property, 'member');
    }
  }

  private resolveImportedMember(importSymbol: Symbol, expression: MemberExpression): void {
    this.usedImports.add(importSymbol.name);
    const binding = this.module.imports.find((candidate) => candidate.alias === importSymbol.name);
    const targetId = binding?.targetId;
    if (targetId === undefined) return;
    const targetScope = this.moduleScopes.get(targetId);
    if (targetScope === undefined) return;

    const symbol = targetScope.get(expression.property);
    if (symbol === undefined) {
      this.error(
        DiagnosticCode.MissingExport,
        `module '${importSymbol.name}' has no declaration named '${expression.property}'`,
        expression.propertySpan,
      );
      return;
    }
    if (!symbol.isExported) {
      this.error(
        DiagnosticCode.PrivateDeclaration,
        `'${expression.property}' is private to module '${importSymbol.name}'; mark its declaration 'export' to use it here`,
        expression.propertySpan,
      );
      return;
    }
    this.bind(expression, symbol, expression.property, 'member');
  }

  private resolveType(type: TypeExpression): void {
    switch (type.kind) {
      case 'NamedType':
        this.resolveTypeName(type.name, type.nameSpan, type);
        for (const argument of type.typeArguments) this.resolveType(argument);
        return;
      case 'NullableType':
        this.resolveType(type.base);
        return;
      case 'FunctionType':
        for (const parameter of type.parameterTypes) this.resolveType(parameter);
        if (type.returnType !== undefined) this.resolveType(type.returnType);
        return;
      default:
        return;
    }
  }

  private resolveValueName(name: string, span: SourceSpan, node: object): void {
    const found = this.scope.lookupAt(name, span.start.offset);
    if (found === undefined) {
      this.error(DiagnosticCode.UndeclaredName, `'${name}' is not declared`, span);
      return;
    }
    if (!found.visible) {
      this.error(
        DiagnosticCode.UndeclaredName,
        `'${name}' is used before its declaration completes`,
        span,
      );
      return;
    }
    if (found.symbol.kind === SymbolKind.Import) {
      this.error(
        DiagnosticCode.ModuleUsedAsValue,
        `'${name}' is a module alias, not a value; use '${name}.something'`,
        span,
      );
      return;
    }
    if (found.symbol.kind === SymbolKind.BuiltinType) {
      this.bind(node, found.symbol, name, 'value');
      return;
    }
    if (isTypeSymbol(found.symbol.kind)) {
      this.error(
        DiagnosticCode.UndeclaredName,
        `'${name}' is a type; it can only be used where a type is expected`,
        span,
      );
      return;
    }
    this.bind(node, found.symbol, name, 'value');
  }

  private resolveTypeName(dotted: string, span: SourceSpan, node: object): void {
    const segments = dotted.split('.');
    if (segments.length === 1) {
      const name = dotted;
      const found = this.scope.lookupAt(name, span.start.offset);
      if (found === undefined) {
        this.error(DiagnosticCode.UndeclaredName, `unknown type '${name}'`, span);
        return;
      }
      if (!found.visible) {
        this.error(
          DiagnosticCode.UndeclaredName,
          `type '${name}' is used before its declaration`,
          span,
        );
        return;
      }
      if (!isTypeSymbol(found.symbol.kind)) {
        this.error(
          DiagnosticCode.UndeclaredName,
          `'${name}' is not a type; it cannot appear in a type position`,
          span,
        );
        return;
      }
      this.bind(node, found.symbol, name, 'type');
      return;
    }

    if (segments.length !== 2) {
      this.error(
        DiagnosticCode.MissingExport,
        `'${dotted}' has too many parts; a type is named 'module.Type'`,
        span,
      );
      return;
    }

    const [alias, memberName] = segments as [string, string];
    const aliasSymbol = this.moduleScope.get(alias);
    if (aliasSymbol === undefined || aliasSymbol.kind !== SymbolKind.Import) {
      this.error(
        DiagnosticCode.UndeclaredName,
        `'${alias}' is not an imported module, so '${dotted}' cannot be resolved`,
        span,
      );
      return;
    }
    this.usedImports.add(alias);
    const binding = this.module.imports.find((candidate) => candidate.alias === alias);
    const targetId = binding?.targetId;
    if (targetId === undefined) return;
    const targetScope = this.moduleScopes.get(targetId);
    if (targetScope === undefined) return;
    const symbol = targetScope.get(memberName);
    if (symbol === undefined) {
      this.error(
        DiagnosticCode.MissingExport,
        `module '${alias}' has no declaration named '${memberName}'`,
        span,
      );
      return;
    }
    if (!symbol.isExported) {
      this.error(
        DiagnosticCode.PrivateDeclaration,
        `'${memberName}' is private to module '${alias}'`,
        span,
      );
      return;
    }
    if (!isTypeSymbol(symbol.kind)) {
      this.error(DiagnosticCode.UndeclaredName, `'${dotted}' is not a type`, span);
      return;
    }
    this.bind(node, symbol, dotted, 'type');
  }

  // --- reporting -----------------------------------------------------------------------------

  private bind(node: object, symbol: Symbol, name: string, role: ReferenceRole): void {
    this.bindings.set(node, symbol);
    this.references.push({
      name,
      span: (node as { readonly span: SourceSpan }).span,
      moduleId: this.module.id,
      role,
      symbolId: symbol.id,
    });
  }

  private error(code: DiagnosticCode, message: string, span: SourceSpan): void {
    this.report(code, message, span, 'error');
  }

  private warn(code: DiagnosticCode, message: string, span: SourceSpan): void {
    this.report(code, message, span, 'warning');
  }

  private report(
    code: DiagnosticCode,
    message: string,
    span: SourceSpan,
    severity: 'error' | 'warning',
  ): void {
    const max = this.options.maxDiagnostics ?? MAX_DIAGNOSTICS;
    if (this.diagnostics.length >= max) return;
    this.diagnostics.push({ code, severity, message, span });
  }
}

function kindFor(nodeKind: string): SymbolKind {
  switch (nodeKind) {
    case 'FunctionDeclaration':
      return SymbolKind.Function;
    case 'StructDeclaration':
      return SymbolKind.Struct;
    case 'EnumDeclaration':
      return SymbolKind.Enum;
    case 'ConstantDeclaration':
      return SymbolKind.Constant;
    case 'FieldDeclaration':
      return SymbolKind.Field;
    case 'Parameter':
      return SymbolKind.Parameter;
    case 'EnumMember':
      return SymbolKind.EnumMember;
    default:
      return SymbolKind.Variable;
  }
}

/** Resolve every name in the project reachable from `entryPath`. */
export function analyze(
  entryPath: string,
  fs: ModuleFileSystem,
  options: ResolverOptions = {},
): AnalysisResult {
  const graph = buildModuleGraph(entryPath, fs, options);
  const symbols = new SymbolTable();
  const prelude = createPreludeScope(symbols);
  const moduleScopes = new Map<string, Scope>();
  const bindings = new Map<object, Symbol>();
  const analyses: ModuleAnalysis[] = [];
  const diagnostics: Diagnostic[] = [];
  const declarations = new Map<object, Symbol>();

  for (const id of graph.order) {
    const module = graph.modules.get(id);
    if (module === undefined) continue;
    const resolver = new ModuleResolver(module, symbols, prelude, moduleScopes, bindings, options);
    const analysis = resolver.run();
    moduleScopes.set(id, analysis.scope);
    analyses.push(analysis);
    for (const [node, symbol] of analysis.declarations) declarations.set(node, symbol);
    const merged = [...(graph.diagnosticsByModule.get(id) ?? []), ...analysis.diagnostics];
    merged.sort((left, right) => left.span.start.offset - right.span.start.offset);
    diagnostics.push(...merged);
  }

  return {
    graph,
    modules: analyses,
    diagnostics,
    hasErrors: diagnostics.some((diagnostic) => diagnostic.severity === 'error'),
    symbols,
    bindings,
    declarations,
  };
}

export { emptySpan };
