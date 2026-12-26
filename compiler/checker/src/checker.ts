/**
 * The VScript static type checker.
 *
 * It runs after name resolution and consumes its results: every name in the program has already
 * been bound to a symbol, so the checker never searches scopes. It answers one question per node,
 * "what is the type of this?", and reports the VSC3xxx diagnostics declared in
 * specification/ERRORS.md.
 *
 * It performs no code generation and no constant folding beyond deciding whether a `const`
 * initialiser is constant.
 */

import type {
  BinaryExpression,
  Block,
  CallExpression,
  ConstantDeclaration,
  Expression,
  ForStatement,
  FunctionDeclaration,
  Identifier,
  IfStatement,
  MemberExpression,
  Statement,
  StructDeclaration,
  StructLiteral,
  TopLevelDeclaration,
  TryStatement,
  TypeExpression,
  VariableDeclaration,
} from '@vscript/ast';
import { DiagnosticCode, type Diagnostic, type SourceSpan } from '@vscript/lexer';
import type { Module, ModuleFileSystem } from '@vscript/modules';
import { analyze, type AnalysisResult, type ModuleAnalysis } from '@vscript/resolver';
import { SymbolKind, type Symbol } from '@vscript/symbols';

import { conversionResult, isConversionName, lookupMethod, preludeFunction } from './stdlib.js';
import {
  BOOL,
  ERROR,
  FLOAT,
  INT,
  NIL,
  RANGE,
  STRING,
  UNIT,
  enumOf,
  formatType,
  functionOf,
  isAssignable,
  isImplicitNumericConversion,
  isMaybeNil,
  isValidMapKey,
  listOf,
  mapEntryOf,
  mapOf,
  nullableOf,
  sameType,
  structOf,
  unwrapNullable,
  type Type,
} from './types.js';

export interface FunctionSignature {
  readonly parameters: readonly Type[];
  readonly returnType: Type;
}

export interface StructInfo {
  readonly symbolId: number;
  readonly name: string;
  readonly moduleId: string;
  readonly fields: Map<string, Type>;
  readonly methods: Map<string, FunctionSignature>;
}

export interface EnumInfo {
  readonly symbolId: number;
  readonly name: string;
  readonly moduleId: string;
  readonly members: Set<string>;
}

export interface CheckOptions {
  readonly maxDiagnostics?: number;
  readonly warnUnusedBindings?: boolean;
}

export interface CheckResult {
  readonly analysis: AnalysisResult;
  readonly diagnostics: readonly Diagnostic[];
  readonly hasErrors: boolean;
  readonly types: ReadonlyMap<object, Type>;
  readonly structs: ReadonlyMap<number, StructInfo>;
  readonly enums: ReadonlyMap<number, EnumInfo>;
  readonly symbols: ReadonlyMap<number, Type>;
}

/** The built-in `Error` struct, which `throw` requires and `catch` binds. */
export const ERROR_STRUCT_ID = -1;
const ERROR_TYPE: Type = structOf(ERROR_STRUCT_ID, 'Error');

const DEFAULT_MAX_DIAGNOSTICS = 200;

interface Registry {
  readonly structs: Map<number, StructInfo>;
  readonly enums: Map<number, EnumInfo>;
  readonly symbolTypes: Map<number, Type>;
  readonly signatures: Map<number, FunctionSignature>;
}

export function check(
  entryPath: string,
  fs: ModuleFileSystem,
  options: CheckOptions = {},
): CheckResult {
  const analysis = analyze(entryPath, fs, options);
  const registry: Registry = {
    structs: new Map(),
    enums: new Map(),
    symbolTypes: new Map(),
    signatures: new Map(),
  };
  registry.structs.set(ERROR_STRUCT_ID, {
    symbolId: ERROR_STRUCT_ID,
    name: 'Error',
    moduleId: '<prelude>',
    fields: new Map<string, Type>([
      ['message', STRING],
      ['code', INT],
    ]),
    methods: new Map(),
  });

  const checkers: ModuleChecker[] = [];
  for (const moduleAnalysis of analysis.modules) {
    const checker = new ModuleChecker(moduleAnalysis, analysis, registry, options);
    checker.declareModule();
    checkers.push(checker);
  }
  for (const checker of checkers) checker.fillDeclarations();
  for (const checker of checkers) checker.checkBodies();

  const types = new Map<object, Type>();
  const diagnostics: Diagnostic[] = [];
  checkers.forEach((checker, index) => {
    for (const [node, type] of checker.types) types.set(node, type);
    const moduleAnalysis = analysis.modules[index];
    const merged = [
      ...(moduleAnalysis === undefined
        ? []
        : (analysis.graph.diagnosticsByModule.get(moduleAnalysis.module.id) ?? [])),
      ...(moduleAnalysis === undefined ? [] : moduleAnalysis.diagnostics),
      ...checker.finish(),
    ];
    merged.sort((left, right) => left.span.start.offset - right.span.start.offset);
    diagnostics.push(...merged);
  });

  return {
    analysis,
    diagnostics,
    hasErrors: diagnostics.some((diagnostic) => diagnostic.severity === 'error'),
    types,
    structs: registry.structs,
    enums: registry.enums,
    symbols: registry.symbolTypes,
  };
}

class ModuleChecker {
  readonly types = new Map<object, Type>();

  private readonly diagnostics: Diagnostic[] = [];
  private readonly module: Module;
  private readonly analysis: AnalysisResult;
  private readonly registry: Registry;
  private readonly options: CheckOptions;

  private readonly mutable = new Set<number>();
  private readonly assigned = new Set<number>();
  private readonly used = new Set<number>();
  private readonly declaredLocals: { symbolId: number; name: string; span: SourceSpan }[] = [];
  private readonly symbolFunctionDepth = new Map<number, number>();
  private readonly narrowings = new Map<number, Type>();

  private selfType: Type | undefined = undefined;
  private functionDepth = 0;
  private loopDepth = 0;
  private returnType: Type = UNIT;

  constructor(
    moduleAnalysis: ModuleAnalysis,
    analysis: AnalysisResult,
    registry: Registry,
    options: CheckOptions,
  ) {
    this.module = moduleAnalysis.module;
    this.analysis = analysis;
    this.registry = registry;
    this.options = options;
  }

  // --- phase 1: declarations ----------------------------------------------------------------

  declareModule(): void {
    for (const declaration of this.module.program.declarations) {
      this.declareTopLevel(declaration);
    }
  }

  private declareTopLevel(declaration: TopLevelDeclaration): void {
    const symbol = this.symbolOf(declaration);
    switch (declaration.kind) {
      case 'StructDeclaration': {
        if (symbol === undefined) return;
        this.registry.structs.set(symbol.id, {
          symbolId: symbol.id,
          name: declaration.name,
          moduleId: this.module.id,
          fields: new Map(),
          methods: new Map(),
        });
        this.registry.symbolTypes.set(symbol.id, structOf(symbol.id, declaration.name));
        return;
      }
      case 'EnumDeclaration': {
        if (symbol === undefined) return;
        const members = new Set(declaration.members.map((member) => member.name));
        this.registry.enums.set(symbol.id, {
          symbolId: symbol.id,
          name: declaration.name,
          moduleId: this.module.id,
          members,
        });
        this.registry.symbolTypes.set(symbol.id, enumOf(symbol.id, declaration.name));
        for (const member of declaration.members) {
          const memberSymbol = this.symbolOf(member);
          if (memberSymbol !== undefined) {
            this.registry.symbolTypes.set(memberSymbol.id, enumOf(symbol.id, declaration.name));
          }
        }
        return;
      }
      case 'FunctionDeclaration': {
        if (symbol === undefined) return;
        const signature = this.signatureOf(declaration);
        this.registry.signatures.set(symbol.id, signature);
        this.registry.symbolTypes.set(
          symbol.id,
          functionOf(signature.parameters, signature.returnType),
        );
        return;
      }
      case 'ConstantDeclaration': {
        if (symbol === undefined) return;
        const type = this.typeOfAnnotation(declaration.typeAnnotation);
        this.registry.symbolTypes.set(symbol.id, type);
        return;
      }
      default:
        return;
    }
  }

  private signatureOf(declaration: FunctionDeclaration): FunctionSignature {
    const parameters = declaration.parameters.map((parameter) =>
      this.typeOfAnnotation(parameter.type),
    );
    const returnType =
      declaration.returnType === undefined ? UNIT : this.typeOfAnnotation(declaration.returnType);
    return { parameters, returnType };
  }

  /** Phase 2: fill struct fields and method signatures now that every type name is known. */
  fillDeclarations(): void {
    for (const declaration of this.module.program.declarations) {
      if (declaration.kind === 'StructDeclaration') {
        this.fillStruct(declaration);
      }
    }
    this.checkRecursiveStructs();
  }

  private fillStruct(declaration: StructDeclaration): void {
    const symbol = this.symbolOf(declaration);
    if (symbol === undefined) return;
    const info = this.registry.structs.get(symbol.id);
    if (info === undefined) return;

    for (const member of declaration.members) {
      if (member.kind === 'FieldDeclaration') {
        info.fields.set(member.name, this.typeOfAnnotation(member.type));
        continue;
      }
      const methodSymbol = this.symbolOf(member);
      const signature = this.signatureOf(member);
      if (methodSymbol !== undefined) {
        this.registry.signatures.set(methodSymbol.id, signature);
        this.registry.symbolTypes.set(
          methodSymbol.id,
          functionOf(signature.parameters, signature.returnType),
        );
      }
      info.methods.set(member.name, signature);
    }
  }

  /**
   * A struct that contains itself without a nullable step has no finite size (`TYPES.md` §4.1).
   */
  private checkRecursiveStructs(): void {
    const visit = (symbolId: number, path: Set<number>): boolean => {
      if (path.has(symbolId)) return true;
      const info = this.registry.structs.get(symbolId);
      if (info === undefined) return false;
      path.add(symbolId);
      for (const fieldType of info.fields.values()) {
        const base = unwrapNullable(fieldType);
        if (fieldType.kind === 'Nullable') continue;
        if (base.kind === 'Struct' && visit(base.symbolId, path)) {
          path.delete(symbolId);
          return true;
        }
        if (base.kind === 'List' || base.kind === 'Map' || base.kind === 'MapEntry') continue;
      }
      path.delete(symbolId);
      return false;
    };

    for (const declaration of this.module.program.declarations) {
      if (declaration.kind !== 'StructDeclaration') continue;
      const symbol = this.symbolOf(declaration);
      if (symbol === undefined) continue;
      if (visit(symbol.id, new Set())) {
        this.report(
          DiagnosticCode.RecursiveStructField,
          `struct '${declaration.name}' contains itself without a nullable field, so its size is infinite`,
          declaration.nameSpan,
        );
      }
    }
  }

  // --- phase 3: bodies ----------------------------------------------------------------------

  checkBodies(): void {
    for (const declaration of this.module.program.declarations) {
      this.checkDeclaration(declaration);
    }
    this.checkMain();
  }

  private checkDeclaration(declaration: TopLevelDeclaration): void {
    switch (declaration.kind) {
      case 'FunctionDeclaration':
        this.checkFunction(declaration, undefined);
        return;
      case 'StructDeclaration':
        for (const member of declaration.members) {
          if (member.kind === 'FunctionDeclaration') this.checkFunction(member, declaration);
        }
        return;
      case 'ConstantDeclaration':
        this.checkConstant(declaration);
        return;
      default:
        return;
    }
  }

  private checkConstant(declaration: ConstantDeclaration): void {
    const declared = this.typeOfAnnotation(declaration.typeAnnotation);
    const valueType = this.checkExpression(declaration.value, declared);
    this.checkAssignable(valueType, declared, declaration.value.span);
    if (!this.isConstantExpression(declaration.value)) {
      this.report(
        DiagnosticCode.NonConstantInitializer,
        `'${declaration.name}' is a constant, so its value must be a literal or a constant expression`,
        declaration.value.span,
      );
    }
    this.types.set(declaration, declared);
    // Record the type on the symbol too, so another module can read `alias.NAME`.
    const symbol = this.symbolOf(declaration);
    if (symbol !== undefined) this.registry.symbolTypes.set(symbol.id, declared);
  }

  private checkFunction(
    declaration: FunctionDeclaration,
    owner: StructDeclaration | undefined,
  ): void {
    const signature = this.signatureOf(declaration);
    const previousReturn = this.returnType;
    const previousDepth = this.functionDepth;
    this.returnType = signature.returnType;
    this.functionDepth += 1;

    const previousSelf = this.selfType;
    if (owner !== undefined) {
      const ownerSymbol = this.symbolOf(owner);
      // `self` is an implicit binding of the struct type, available only in a method body.
      this.selfType = ownerSymbol === undefined ? ERROR : structOf(ownerSymbol.id, owner.name);
    }

    for (const parameter of declaration.parameters) {
      const parameterSymbol = this.symbolOf(parameter);
      const type = this.typeOfAnnotation(parameter.type);
      if (parameterSymbol !== undefined) {
        this.registry.symbolTypes.set(parameterSymbol.id, type);
        this.assigned.add(parameterSymbol.id);
        this.symbolFunctionDepth.set(parameterSymbol.id, this.functionDepth);
      }
    }

    const returns = this.blockReturns(declaration.body);
    if (signature.returnType.kind !== 'Unit' && !returns) {
      this.report(
        DiagnosticCode.MissingReturn,
        `'${declaration.name}' returns ${formatType(signature.returnType)} but does not return a value on every path`,
        declaration.nameSpan,
      );
    }

    this.checkBlock(declaration.body);

    this.returnType = previousReturn;
    this.functionDepth = previousDepth;
    this.selfType = previousSelf;
  }

  private checkMain(): void {
    for (const declaration of this.module.program.declarations) {
      if (declaration.kind !== 'FunctionDeclaration' || declaration.name !== 'main') continue;
      if (declaration.parameters.length > 0) {
        this.report(
          DiagnosticCode.InvalidMainSignature,
          'main takes no parameters; a VScript program receives its arguments from the standard library',
          declaration.nameSpan,
        );
      }
      const signature = this.signatureOf(declaration);
      if (signature.returnType.kind !== 'Unit' && signature.returnType.kind !== 'Int') {
        this.report(
          DiagnosticCode.InvalidMainSignature,
          `main must return Unit or Int, not ${formatType(signature.returnType)}`,
          declaration.nameSpan,
        );
      }
    }
  }

  // --- types --------------------------------------------------------------------------------

  typeOfAnnotation(node: TypeExpression): Type {
    const type = this.resolveTypeAnnotation(node);
    this.types.set(node, type);
    return type;
  }

  private resolveTypeAnnotation(node: TypeExpression): Type {
    switch (node.kind) {
      case 'ErrorType':
        return ERROR;
      case 'NullableType': {
        const base = this.resolveTypeAnnotation(node.base);
        if (base.kind === 'Nullable') {
          this.report(
            DiagnosticCode.DoubleNullable,
            'a nullable type cannot itself be nullable; Int?? has no meaning',
            node.span,
          );
          return base;
        }
        if (base.kind === 'Error') return ERROR;
        return nullableOf(base);
      }
      case 'FunctionType': {
        const parameters = node.parameterTypes.map((parameter) =>
          this.resolveTypeAnnotation(parameter),
        );
        const returnType =
          node.returnType === undefined ? UNIT : this.resolveTypeAnnotation(node.returnType);
        return functionOf(parameters, returnType);
      }
      case 'NamedType': {
        const symbol = this.symbolOf(node);
        if (symbol === undefined) return ERROR;
        if (symbol.kind === SymbolKind.BuiltinType) {
          return this.builtinTypeOf(node.name, node.typeArguments, node.span);
        }
        if (symbol.kind === SymbolKind.Struct) {
          if (node.typeArguments.length > 0) {
            this.report(
              DiagnosticCode.UndeclaredName,
              `'${node.name}' is not generic; user types take no type arguments in VScript 0.1`,
              node.span,
            );
          }
          return structOf(symbol.id, symbol.name);
        }
        if (symbol.kind === SymbolKind.Enum) {
          if (node.typeArguments.length > 0) {
            this.report(
              DiagnosticCode.UndeclaredName,
              `'${node.name}' is not generic; user types take no type arguments in VScript 0.1`,
              node.span,
            );
          }
          return enumOf(symbol.id, symbol.name);
        }
        return ERROR;
      }
    }
  }

  private builtinTypeOf(
    name: string,
    typeArguments: readonly TypeExpression[],
    span: SourceSpan,
  ): Type {
    const argumentsTypes = typeArguments.map((argument) => this.resolveTypeAnnotation(argument));
    switch (name) {
      case 'Int':
        return INT;
      case 'Float':
        return FLOAT;
      case 'String':
        return STRING;
      case 'Bool':
        return BOOL;
      case 'Unit':
        return UNIT;
      case 'Error':
        return ERROR_TYPE;
      case 'List': {
        if (argumentsTypes.length !== 1) {
          this.report(
            DiagnosticCode.UndeclaredName,
            'List takes exactly one type argument, as in List<Int>',
            span,
          );
          return ERROR;
        }
        return listOf(argumentsTypes[0] ?? ERROR);
      }
      case 'Map': {
        if (argumentsTypes.length !== 2) {
          this.report(
            DiagnosticCode.UndeclaredName,
            'Map takes exactly two type arguments, as in Map<String, Int>',
            span,
          );
          return ERROR;
        }
        const key = argumentsTypes[0] ?? ERROR;
        const value = argumentsTypes[1] ?? ERROR;
        if (!isValidMapKey(key)) {
          this.report(
            DiagnosticCode.InvalidMapKeyType,
            `a map key must be Int, Float, String, Bool or an enum, not ${formatType(key)}`,
            span,
          );
        }
        return mapOf(key, value);
      }
      default:
        return ERROR;
    }
  }

  // --- helpers ------------------------------------------------------------------------------

  symbolOf(node: object): Symbol | undefined {
    return this.analysis.bindings.get(node) ?? this.analysis.declarations.get(node);
  }

  report(
    code: DiagnosticCode,
    message: string,
    span: SourceSpan,
    severity: 'error' | 'warning' = 'error',
  ): void {
    const limit = this.options.maxDiagnostics ?? DEFAULT_MAX_DIAGNOSTICS;
    if (this.diagnostics.length >= limit) return;
    const duplicate = this.diagnostics.some(
      (existing) => existing.code === code && existing.span.start.offset === span.start.offset,
    );
    if (duplicate) return;
    this.diagnostics.push({ code, message, severity, span });
  }

  private checkAssignable(from: Type, to: Type, span: SourceSpan): void {
    if (isAssignable(from, to)) return;
    if (isImplicitNumericConversion(from, to)) {
      this.report(
        DiagnosticCode.ImplicitNumericConversion,
        `${formatType(from)} does not convert to ${formatType(to)} implicitly; write ${to.kind}(${formatType(from) === 'Int' ? 'value' : 'value'})`,
        span,
      );
      return;
    }
    if (from.kind === 'Nullable' && to.kind !== 'Nullable') {
      this.report(
        DiagnosticCode.NullableUsedAsNonNull,
        `${formatType(from)} may be nil; check it against nil first`,
        span,
      );
      return;
    }
    this.report(
      DiagnosticCode.AssignmentTypeMismatch,
      `expected ${formatType(to)}, found ${formatType(from)}`,
      span,
    );
  }

  private isConstantExpression(expression: Expression): boolean {
    switch (expression.kind) {
      case 'IntLiteral':
      case 'FloatLiteral':
      case 'StringLiteral':
      case 'BooleanLiteral':
      case 'NilLiteral':
        return true;
      case 'UnaryExpression':
        return this.isConstantExpression(expression.operand);
      case 'BinaryExpression':
        return (
          this.isConstantExpression(expression.left) && this.isConstantExpression(expression.right)
        );
      case 'Identifier': {
        const symbol = this.symbolOf(expression);
        return symbol !== undefined && symbol.kind === SymbolKind.Constant;
      }
      case 'ListLiteral':
        return expression.elements.every((element) => this.isConstantExpression(element));
      case 'MapLiteral':
        return expression.entries.every(
          (entry) => this.isConstantExpression(entry.key) && this.isConstantExpression(entry.value),
        );
      case 'StructLiteral':
        return expression.fields.every((field) => this.isConstantExpression(field.value));
      default:
        return false;
    }
  }

  finish(): readonly Diagnostic[] {
    if (this.options.warnUnusedBindings !== false) {
      for (const local of this.declaredLocals) {
        if (local.name.startsWith('_')) continue;
        if (this.used.has(local.symbolId)) continue;
        this.report(
          DiagnosticCode.UnusedBinding,
          `'${local.name}' is declared but never used`,
          local.span,
          'warning',
        );
      }
    }
    this.diagnostics.sort((left, right) => left.span.start.offset - right.span.start.offset);
    return this.diagnostics;
  }

  // --- statements ---------------------------------------------------------------------------

  blockReturns(block: Block): boolean {
    return block.statements.some((statement) => this.statementReturns(statement));
  }

  private statementReturns(statement: Statement): boolean {
    switch (statement.kind) {
      case 'ReturnStatement':
      case 'ThrowStatement':
        return true;
      case 'Block':
        return this.blockReturns(statement);
      case 'IfStatement': {
        const elseBranch = statement.elseBranch;
        if (elseBranch === undefined) return false;
        const thenReturns = this.blockReturns(statement.thenBlock);
        const elseReturns =
          elseBranch.kind === 'Block'
            ? this.blockReturns(elseBranch)
            : this.statementReturns(elseBranch);
        return thenReturns && elseReturns;
      }
      case 'TryStatement':
        return this.blockReturns(statement.tryBlock) && this.blockReturns(statement.catchBlock);
      default:
        return false;
    }
  }

  checkBlock(block: Block): void {
    for (const statement of block.statements) this.checkStatement(statement);
  }

  private checkStatement(statement: Statement): void {
    switch (statement.kind) {
      case 'VariableDeclaration':
        this.checkVariable(statement);
        return;
      case 'ConstantDeclaration':
        this.checkConstant(statement);
        return;
      case 'FunctionDeclaration':
        this.checkFunction(statement, undefined);
        return;
      case 'StructDeclaration':
      case 'EnumDeclaration':
        // A type declared inside a block is parsed and resolved; type checking it is future work
        // and is listed as a limitation rather than silently pretended.
        return;
      case 'Block':
        this.checkBlock(statement);
        return;
      case 'IfStatement':
        this.checkIf(statement);
        return;
      case 'WhileStatement': {
        const condition = this.checkExpression(statement.condition);
        this.requireBool(condition, statement.condition.span, 'while');
        this.loopDepth += 1;
        this.checkBlock(statement.body);
        this.loopDepth -= 1;
        return;
      }
      case 'ForStatement':
        this.checkFor(statement);
        return;
      case 'ReturnStatement': {
        if (statement.value === undefined) {
          if (this.returnType.kind !== 'Unit' && this.returnType.kind !== 'Error') {
            this.report(
              DiagnosticCode.AssignmentTypeMismatch,
              `expected a value of type ${formatType(this.returnType)} after 'return'`,
              statement.span,
            );
          }
          return;
        }
        const valueType = this.checkExpression(statement.value, this.returnType);
        if (this.returnType.kind === 'Unit') {
          this.report(
            DiagnosticCode.ReturnValueFromUnit,
            'this function returns Unit, so it cannot return a value',
            statement.value.span,
          );
          return;
        }
        this.checkAssignable(valueType, this.returnType, statement.value.span);
        return;
      }
      case 'ThrowStatement': {
        const valueType = this.checkExpression(statement.value);
        if (!isAssignable(valueType, ERROR_TYPE)) {
          this.report(
            DiagnosticCode.ThrowNonError,
            `throw requires an Error, found ${formatType(valueType)}`,
            statement.value.span,
          );
        }
        return;
      }
      case 'TryStatement':
        this.checkTry(statement);
        return;
      case 'BreakStatement':
      case 'ContinueStatement':
        if (this.loopDepth === 0) {
          this.report(
            DiagnosticCode.BreakOutsideLoop,
            `'${statement.kind === 'BreakStatement' ? 'break' : 'continue'}' is only allowed inside a loop`,
            statement.span,
          );
        }
        return;
      case 'ExpressionStatement':
        this.checkExpression(statement.expression);
        return;
      default:
        return;
    }
  }

  private checkVariable(statement: VariableDeclaration): void {
    if (statement.name === '_') {
      this.report(
        DiagnosticCode.UnderscoreBinding,
        "'_' cannot be used as a binding name; name it, or use '_name' for an intentionally unused binding",
        statement.nameSpan,
      );
    }

    const annotated =
      statement.typeAnnotation === undefined
        ? undefined
        : this.typeOfAnnotation(statement.typeAnnotation);
    const initializerType =
      statement.initializer === undefined
        ? undefined
        : this.checkExpression(statement.initializer, annotated);

    let type: Type;
    if (annotated !== undefined) {
      type = annotated;
    } else if (initializerType !== undefined) {
      type = initializerType;
    } else {
      this.report(
        DiagnosticCode.UninferrableEmptyCollection,
        `cannot infer the type of '${statement.name}'; add a type annotation`,
        statement.nameSpan,
      );
      type = ERROR;
    }

    if (
      annotated !== undefined &&
      initializerType !== undefined &&
      statement.initializer !== undefined
    ) {
      this.checkAssignable(initializerType, annotated, statement.initializer.span);
    }

    const symbol = this.symbolOf(statement);
    if (symbol !== undefined) {
      this.registry.symbolTypes.set(symbol.id, type);
      this.symbolFunctionDepth.set(symbol.id, this.functionDepth);
      if (statement.keyword === 'var') this.mutable.add(symbol.id);
      if (statement.initializer !== undefined) this.assigned.add(symbol.id);
      this.declaredLocals.push({
        symbolId: symbol.id,
        name: statement.name,
        span: statement.nameSpan,
      });
    }
    this.types.set(statement, type);
  }

  private checkIf(statement: IfStatement): void {
    const condition = this.checkExpression(statement.condition);
    this.requireBool(condition, statement.condition.span, 'if');

    const { whenTrue, whenFalse } = this.narrowingFor(statement.condition);
    this.withNarrowing(whenTrue, () => this.checkBlock(statement.thenBlock));
    if (statement.elseBranch !== undefined) {
      const elseBranch = statement.elseBranch;
      this.withNarrowing(whenFalse, () => {
        if (elseBranch.kind === 'Block') this.checkBlock(elseBranch);
        else this.checkStatement(elseBranch);
      });
    }
  }

  private checkFor(statement: ForStatement): void {
    const iterableType = this.checkExpression(statement.iterable);
    let elementType: Type = ERROR;
    switch (iterableType.kind) {
      case 'Error':
        break;
      case 'List':
        elementType = iterableType.element;
        break;
      case 'Range':
        elementType = INT;
        break;
      case 'Map':
        elementType = mapEntryOf(iterableType.key, iterableType.value);
        break;
      case 'Nullable':
        this.report(
          DiagnosticCode.NullableUsedAsNonNull,
          `${formatType(iterableType)} may be nil and cannot be iterated; check it against nil first`,
          statement.iterable.span,
        );
        break;
      default:
        this.report(
          DiagnosticCode.InvalidOperandTypes,
          `${formatType(iterableType)} is not iterable; a for loop takes a List, a Map or a range`,
          statement.iterable.span,
        );
        break;
    }

    const symbol = this.symbolOf(statement);
    if (symbol !== undefined) {
      this.registry.symbolTypes.set(symbol.id, elementType);
      this.assigned.add(symbol.id);
      this.symbolFunctionDepth.set(symbol.id, this.functionDepth);
    }
    this.loopDepth += 1;
    this.checkBlock(statement.body);
    this.loopDepth -= 1;
  }

  private checkTry(statement: TryStatement): void {
    this.checkBlock(statement.tryBlock);
    const parameter = statement.catchParameter;
    if (parameter !== undefined) {
      const type =
        parameter.type === undefined ? ERROR_TYPE : this.typeOfAnnotation(parameter.type);
      if (!isAssignable(type, ERROR_TYPE)) {
        this.report(
          DiagnosticCode.ThrowNonError,
          `a catch parameter must be Error, found ${formatType(type)}`,
          parameter.nameSpan,
        );
      }
      const symbol = this.symbolOf(parameter);
      if (symbol !== undefined) {
        this.registry.symbolTypes.set(symbol.id, ERROR_TYPE);
        this.assigned.add(symbol.id);
        this.symbolFunctionDepth.set(symbol.id, this.functionDepth);
      }
    }
    this.checkBlock(statement.catchBlock);
  }

  private requireBool(type: Type, span: SourceSpan, construct: string): void {
    if (type.kind === 'Bool' || type.kind === 'Error') return;
    this.report(
      DiagnosticCode.NonBooleanCondition,
      `${construct} requires a Bool condition, found ${formatType(type)}; VScript has no truthiness`,
      span,
    );
  }

  private narrowingFor(condition: Expression): {
    whenTrue: Map<number, Type>;
    whenFalse: Map<number, Type>;
  } {
    const whenTrue = new Map<number, Type>();
    const whenFalse = new Map<number, Type>();
    if (condition.kind !== 'BinaryExpression') return { whenTrue, whenFalse };
    const operator = condition.operator;
    if (operator !== '==' && operator !== '!=') return { whenTrue, whenFalse };

    const nilLeft = condition.left.kind === 'NilLiteral';
    const nilRight = condition.right.kind === 'NilLiteral';
    if (nilLeft === nilRight) return { whenTrue, whenFalse };

    const subject = nilLeft ? condition.right : condition.left;
    if (subject.kind !== 'Identifier') return { whenTrue, whenFalse };
    const symbol = this.symbolOf(subject);
    if (symbol === undefined) return { whenTrue, whenFalse };

    const declared = this.registry.symbolTypes.get(symbol.id);
    if (declared === undefined || declared.kind !== 'Nullable') return { whenTrue, whenFalse };

    const narrowed = declared.base;
    if (operator === '!=') whenTrue.set(symbol.id, narrowed);
    else whenFalse.set(symbol.id, narrowed);
    return { whenTrue, whenFalse };
  }

  private withNarrowing(changes: Map<number, Type>, run: () => void): void {
    if (changes.size === 0) {
      run();
      return;
    }
    const previous = new Map<number, Type | undefined>();
    for (const [id, type] of changes) {
      previous.set(id, this.narrowings.get(id));
      this.narrowings.set(id, type);
    }
    run();
    for (const [id, type] of previous) {
      if (type === undefined) this.narrowings.delete(id);
      else this.narrowings.set(id, type);
    }
  }

  // --- expressions --------------------------------------------------------------------------

  checkExpression(expression: Expression, expected?: Type): Type {
    const type = this.typeOfExpression(expression, expected);
    this.types.set(expression, type);
    return type;
  }

  private typeOfExpression(expression: Expression, expected?: Type): Type {
    switch (expression.kind) {
      case 'IntLiteral':
        return INT;
      case 'FloatLiteral':
        return FLOAT;
      case 'StringLiteral':
        return STRING;
      case 'BooleanLiteral':
        return BOOL;
      case 'NilLiteral':
        return NIL;
      case 'ErrorExpression':
        return ERROR;
      case 'Identifier':
        return this.typeOfIdentifier(expression);
      case 'ListLiteral': {
        const expectedElement = expected?.kind === 'List' ? expected.element : undefined;
        let element: Type | undefined = expectedElement;
        for (const item of expression.elements) {
          const itemType = this.checkExpression(item, element);
          if (element === undefined) {
            element = itemType;
            continue;
          }
          if (
            !sameType(itemType, element) &&
            itemType.kind !== 'Error' &&
            element.kind !== 'Error'
          ) {
            this.report(
              DiagnosticCode.CollectionElementMismatch,
              `this list holds ${formatType(element)}, found ${formatType(itemType)}`,
              item.span,
            );
          }
        }
        if (element === undefined) {
          if (expected?.kind !== 'Error') {
            this.report(
              DiagnosticCode.UninferrableEmptyCollection,
              'cannot infer the element type of an empty list; annotate it, as in let xs: List<Int> = []',
              expression.span,
            );
          }
          return listOf(ERROR);
        }
        return listOf(element);
      }
      case 'MapLiteral': {
        const expectedKey = expected?.kind === 'Map' ? expected.key : undefined;
        const expectedValue = expected?.kind === 'Map' ? expected.value : undefined;
        let key: Type | undefined = expectedKey;
        let value: Type | undefined = expectedValue;
        for (const entry of expression.entries) {
          const keyType = this.checkExpression(entry.key, key);
          const valueType = this.checkExpression(entry.value, value);
          if (key === undefined) key = keyType;
          else if (!sameType(keyType, key) && keyType.kind !== 'Error' && key.kind !== 'Error') {
            this.report(
              DiagnosticCode.CollectionElementMismatch,
              `this map has ${formatType(key)} keys, found ${formatType(keyType)}`,
              entry.key.span,
            );
          }
          if (value === undefined) value = valueType;
          else if (
            !sameType(valueType, value) &&
            valueType.kind !== 'Error' &&
            value.kind !== 'Error'
          ) {
            this.report(
              DiagnosticCode.CollectionElementMismatch,
              `this map holds ${formatType(value)} values, found ${formatType(valueType)}`,
              entry.value.span,
            );
          }
        }
        if (key === undefined || value === undefined) {
          if (expected?.kind !== 'Error')
            this.report(
              DiagnosticCode.UninferrableEmptyCollection,
              'cannot infer the type of an empty map; annotate it, as in let m: Map<String, Int> = Map {}',
              expression.span,
            );
          return mapOf(ERROR, ERROR);
        }
        if (expectedKey === undefined && !isValidMapKey(key)) {
          this.report(
            DiagnosticCode.InvalidMapKeyType,
            `a map key must be Int, Float, String, Bool or an enum, not ${formatType(key)}`,
            expression.span,
          );
        }
        return mapOf(key, value);
      }
      case 'StructLiteral':
        return this.checkStructLiteral(expression);
      case 'UnaryExpression': {
        const operand = this.checkExpression(expression.operand);
        if (operand.kind === 'Error') return expression.operator === '!' ? BOOL : ERROR;
        if (expression.operator === '!') {
          if (operand.kind !== 'Bool') {
            this.report(
              DiagnosticCode.InvalidUnaryOperand,
              `'!' requires a Bool, found ${formatType(operand)}`,
              expression.operand.span,
            );
          }
          return BOOL;
        }
        if (operand.kind !== 'Int' && operand.kind !== 'Float') {
          this.report(
            DiagnosticCode.InvalidUnaryOperand,
            `unary '-' requires Int or Float, found ${formatType(operand)}`,
            expression.operand.span,
          );
          return ERROR;
        }
        return operand;
      }
      case 'BinaryExpression':
        return this.checkBinary(expression);
      case 'AssignmentExpression': {
        const targetType = this.checkAssignmentTarget(expression.target);
        const valueType = this.checkExpression(expression.value, targetType);
        if (expression.operator === '=') {
          this.checkAssignable(valueType, targetType, expression.value.span);
          return targetType;
        }
        const combined = this.checkBinaryOperator(
          expression.operator.slice(0, -1) as BinaryExpression['operator'],
          targetType,
          valueType,
          expression.span,
        );
        this.checkAssignable(combined, targetType, expression.value.span);
        return targetType;
      }
      case 'CallExpression':
        return this.checkCall(expression);
      case 'MemberExpression':
        return this.checkMember(expression, false);
      case 'IndexExpression': {
        const objectType = this.checkExpression(expression.object);
        const indexType = this.checkExpression(expression.index);
        if (objectType.kind === 'Error') return ERROR;
        if (objectType.kind === 'List') {
          if (indexType.kind !== 'Int' && indexType.kind !== 'Error') {
            this.report(
              DiagnosticCode.AssignmentTypeMismatch,
              `a list index must be Int, found ${formatType(indexType)}`,
              expression.index.span,
            );
          }
          return objectType.element;
        }
        if (objectType.kind === 'Map') {
          this.checkAssignable(indexType, objectType.key, expression.index.span);
          return nullableOf(objectType.value);
        }
        this.report(
          DiagnosticCode.NotIndexable,
          `${formatType(objectType)} cannot be indexed`,
          expression.object.span,
        );
        return ERROR;
      }
    }
  }

  private typeOfIdentifier(expression: Identifier): Type {
    const symbol = this.symbolOf(expression);
    if (symbol === undefined) return ERROR;
    this.used.add(symbol.id);

    if (symbol.kind === SymbolKind.Self) {
      const selfType = this.selfType ?? ERROR;
      this.types.set(expression, selfType);
      return selfType;
    }

    const narrowed = this.narrowings.get(symbol.id);
    if (narrowed !== undefined) return narrowed;

    const declared = this.registry.symbolTypes.get(symbol.id);
    if (declared === undefined) return ERROR;

    if (symbol.kind === SymbolKind.Variable && !this.assigned.has(symbol.id)) {
      this.report(
        DiagnosticCode.UninitializedRead,
        `'${symbol.name}' is read before it is assigned`,
        expression.span,
      );
    }

    const depth = this.symbolFunctionDepth.get(symbol.id);
    if (depth !== undefined && depth < this.functionDepth) {
      this.report(
        DiagnosticCode.ClosureCapture,
        `'${symbol.name}' is a local of an enclosing function; VScript 0.1 has no closures, so pass it as a parameter`,
        expression.span,
      );
    }

    return declared;
  }

  private checkStructLiteral(expression: StructLiteral): Type {
    const symbol = this.symbolOf(expression);
    if (symbol === undefined) {
      for (const field of expression.fields) this.checkExpression(field.value);
      return ERROR;
    }
    // `Error` is a prelude type: the resolver binds its name to the prelude symbol, but its type
    // is the canonical built-in Error struct so `throw` and `catch` agree on one type.
    const structId = symbol.kind === SymbolKind.BuiltinType ? ERROR_STRUCT_ID : symbol.id;
    const type = structOf(structId, symbol.name);
    const info = this.registry.structs.get(structId);
    if (info === undefined) {
      for (const field of expression.fields) this.checkExpression(field.value);
      return type;
    }

    const seen = new Set<string>();
    for (const field of expression.fields) {
      if (seen.has(field.name)) {
        this.report(
          DiagnosticCode.StructLiteralFieldMismatch,
          `field '${field.name}' is initialized more than once`,
          field.span,
        );
      }
      seen.add(field.name);
      const fieldType = info.fields.get(field.name);
      const valueType = this.checkExpression(field.value, fieldType);
      if (fieldType === undefined) {
        this.report(
          DiagnosticCode.StructLiteralFieldMismatch,
          `'${info.name}' has no field '${field.name}'`,
          field.span,
        );
        continue;
      }
      this.checkAssignable(valueType, fieldType, field.value.span);
    }

    const missing = [...info.fields.keys()].filter((name) => !seen.has(name));
    if (missing.length > 0) {
      this.report(
        DiagnosticCode.StructLiteralFieldMismatch,
        `'${info.name}' is missing ${missing.length === 1 ? 'field' : 'fields'} ${missing.join(', ')}`,
        expression.typeSpan,
      );
    }
    return type;
  }

  private checkBinary(expression: BinaryExpression): Type {
    const left = this.checkExpression(expression.left);
    const right = this.checkExpression(expression.right);
    return this.checkBinaryOperator(expression.operator, left, right, expression.span);
  }

  private checkBinaryOperator(
    operator: BinaryExpression['operator'],
    left: Type,
    right: Type,
    span: SourceSpan,
  ): Type {
    const both = (kind: Type['kind']): boolean => left.kind === kind && right.kind === kind;
    const anyError = left.kind === 'Error' || right.kind === 'Error';

    switch (operator) {
      case '+':
        if (both('Int')) return INT;
        if (both('Float')) return FLOAT;
        if (both('String')) return STRING;
        if (anyError) return ERROR;
        if (isImplicitNumericConversion(left, right)) {
          this.report(
            DiagnosticCode.ImplicitNumericConversion,
            `${formatType(left)} and ${formatType(right)} do not mix; convert one explicitly`,
            span,
          );
          return ERROR;
        }
        this.report(
          DiagnosticCode.InvalidOperandTypes,
          `'+' is not defined for ${formatType(left)} and ${formatType(right)}`,
          span,
        );
        return ERROR;
      case '-':
      case '*':
      case '/':
        if (both('Int')) return INT;
        if (both('Float')) return FLOAT;
        if (anyError) return ERROR;
        if (isImplicitNumericConversion(left, right)) {
          this.report(
            DiagnosticCode.ImplicitNumericConversion,
            `${formatType(left)} and ${formatType(right)} do not mix; convert one explicitly`,
            span,
          );
          return ERROR;
        }
        this.report(
          DiagnosticCode.InvalidOperandTypes,
          `'${operator}' is not defined for ${formatType(left)} and ${formatType(right)}`,
          span,
        );
        return ERROR;
      case '%':
        if (both('Int')) return INT;
        if (anyError) return ERROR;
        if (left.kind === 'Float' || right.kind === 'Float') {
          this.report(
            DiagnosticCode.RemainderOnFloat,
            "'%' is defined for Int only; Float has no remainder operator",
            span,
          );
          return ERROR;
        }
        this.report(
          DiagnosticCode.InvalidOperandTypes,
          `'%' is not defined for ${formatType(left)} and ${formatType(right)}`,
          span,
        );
        return ERROR;
      case '==':
      case '!=':
        if (anyError) return BOOL;
        if (this.areComparable(left, right)) return BOOL;
        this.report(
          DiagnosticCode.IncomparableTypes,
          `${formatType(left)} and ${formatType(right)} cannot be compared`,
          span,
        );
        return BOOL;
      case '<':
      case '<=':
      case '>':
      case '>=':
        if (anyError) return BOOL;
        if (both('Int') || both('Float')) return BOOL;
        if (both('String') || both('Bool')) {
          this.report(
            DiagnosticCode.UnorderedComparison,
            `${formatType(left)} has no ordering; only Int and Float can be compared with '${operator}'`,
            span,
          );
          return BOOL;
        }
        this.report(
          DiagnosticCode.IncomparableTypes,
          `${formatType(left)} and ${formatType(right)} cannot be compared`,
          span,
        );
        return BOOL;
      case '&&':
      case '||':
        if (anyError) return BOOL;
        if (both('Bool')) return BOOL;
        this.report(
          DiagnosticCode.InvalidOperandTypes,
          `'${operator}' requires Bool operands, found ${formatType(left)} and ${formatType(right)}`,
          span,
        );
        return BOOL;
      case '..':
      case '..=':
        if (anyError) return RANGE;
        if (both('Int')) return RANGE;
        this.report(
          DiagnosticCode.InvalidOperandTypes,
          `'${operator}' requires Int bounds, found ${formatType(left)} and ${formatType(right)}`,
          span,
        );
        return RANGE;
    }
  }

  private areComparable(left: Type, right: Type): boolean {
    if (sameType(left, right)) return true;
    if (left.kind === 'Nil') return isMaybeNil(right);
    if (right.kind === 'Nil') return isMaybeNil(left);
    if (left.kind === 'Nullable' && right.kind === 'Nullable') {
      return sameType(left.base, right.base);
    }
    if (left.kind === 'Nullable') return sameType(left.base, right);
    if (right.kind === 'Nullable') return sameType(right.base, left);
    return false;
  }

  private checkAssignmentTarget(target: Expression): Type {
    switch (target.kind) {
      case 'Identifier': {
        const symbol = this.symbolOf(target);
        if (symbol === undefined) return ERROR;
        this.used.add(symbol.id);
        const type = this.registry.symbolTypes.get(symbol.id) ?? ERROR;
        if (!this.mutable.has(symbol.id)) {
          const label =
            symbol.kind === SymbolKind.Constant
              ? 'a constant'
              : symbol.kind === SymbolKind.Parameter
                ? 'a parameter'
                : symbol.kind === SymbolKind.Self
                  ? 'self'
                  : 'declared with let';
          this.report(
            DiagnosticCode.AssignmentToImmutable,
            `'${symbol.name}' is ${label}, so it cannot be reassigned; declare it with var to change it`,
            target.span,
          );
        }
        this.assigned.add(symbol.id);
        return type;
      }
      case 'MemberExpression': {
        const type = this.checkMember(target, false);
        this.requireMutableRoot(target.object, target.span);
        return type;
      }
      case 'IndexExpression': {
        const type = this.typeOfExpression(target);
        this.requireMutableRoot(target.object, target.span);
        return type;
      }
      default:
        this.report(
          DiagnosticCode.AssignmentTypeMismatch,
          'this expression cannot be assigned to',
          target.span,
        );
        return ERROR;
    }
  }

  /** `const` forbids changing the value; `let` only forbids rebinding the name. */
  private requireMutableRoot(expression: Expression, span: SourceSpan): void {
    let root: Expression = expression;
    while (root.kind === 'MemberExpression') root = root.object;
    while (root.kind === 'IndexExpression') root = root.object;
    if (root.kind !== 'Identifier') return;
    const symbol = this.symbolOf(root);
    if (symbol === undefined) return;
    if (symbol.kind !== SymbolKind.Constant) return;
    this.report(
      DiagnosticCode.AssignmentToImmutable,
      `'${symbol.name}' is a constant, so its value cannot be changed`,
      span,
    );
  }

  private checkCall(expression: CallExpression): Type {
    const callee = expression.callee;

    if (callee.kind === 'Identifier') {
      const symbol = this.symbolOf(callee);
      if (
        symbol !== undefined &&
        symbol.kind === SymbolKind.BuiltinType &&
        isConversionName(symbol.name)
      ) {
        return this.checkConversion(symbol.name, expression);
      }
      if (symbol !== undefined && symbol.kind === SymbolKind.BuiltinType) {
        this.report(
          DiagnosticCode.NotCallable,
          `'${symbol.name}' is a type, not a function; only Int, Float and String convert`,
          callee.span,
        );
        for (const argument of expression.arguments) this.checkExpression(argument.value);
        return ERROR;
      }
      if (symbol !== undefined && symbol.kind === SymbolKind.BuiltinFunction) {
        const contract = preludeFunction(symbol.name);
        if (contract === undefined) {
          this.report(
            DiagnosticCode.NotCallable,
            `'${symbol.name}' is not a prelude function`,
            callee.span,
          );
          for (const argument of expression.arguments) this.checkExpression(argument.value);
          return ERROR;
        }
        const parameters = contract.parameters;
        if (parameters === null) {
          // print and its siblings take exactly one argument of any type.
          if (expression.arguments.length !== 1) {
            this.report(
              DiagnosticCode.ArgumentMismatch,
              `${symbol.name} takes exactly one argument, found ${expression.arguments.length}`,
              expression.span,
            );
          }
          for (const argument of expression.arguments) this.checkExpression(argument.value);
          return contract.returnType;
        }
        if (expression.arguments.length !== parameters.length) {
          this.report(
            DiagnosticCode.ArgumentMismatch,
            `${symbol.name} takes ${parameters.length} argument${parameters.length === 1 ? '' : 's'}, found ${expression.arguments.length}`,
            expression.span,
          );
        }
        expression.arguments.forEach((argument, index) => {
          const parameterType = parameters[index];
          const argumentType = this.checkExpression(argument.value, parameterType);
          if (parameterType !== undefined) {
            this.checkArgument(argumentType, parameterType, argument.value.span, index + 1);
          }
        });
        return contract.returnType;
      }
    }

    const calleeType =
      callee.kind === 'MemberExpression'
        ? this.checkMember(callee, true)
        : this.checkExpression(callee);

    if (callee.kind === 'MemberExpression') {
      // Record the member's own type: later stages read it for the callee of a call.
      this.types.set(callee, calleeType);
      this.requireMutableMethodReceiver(callee);
    }

    if (calleeType.kind === 'Error') {
      for (const argument of expression.arguments) this.checkExpression(argument.value);
      return ERROR;
    }
    if (calleeType.kind !== 'Function') {
      this.report(
        DiagnosticCode.NotCallable,
        `${formatType(calleeType)} is not callable`,
        callee.span,
      );
      for (const argument of expression.arguments) this.checkExpression(argument.value);
      return ERROR;
    }

    const parameters = calleeType.parameters;
    if (expression.arguments.length !== parameters.length) {
      this.report(
        DiagnosticCode.ArgumentMismatch,
        `expected ${parameters.length} argument${parameters.length === 1 ? '' : 's'}, found ${expression.arguments.length}`,
        expression.span,
      );
    }
    expression.arguments.forEach((argument, index) => {
      const parameterType = parameters[index];
      const argumentType = this.checkExpression(argument.value, parameterType);
      if (parameterType !== undefined) {
        this.checkArgument(argumentType, parameterType, argument.value.span, index + 1);
      }
    });
    return calleeType.returnType;
  }

  private checkArgument(from: Type, to: Type, span: SourceSpan, position: number): void {
    if (isAssignable(from, to)) return;
    this.report(
      DiagnosticCode.ArgumentMismatch,
      `argument ${position}: expected ${formatType(to)}, found ${formatType(from)}`,
      span,
    );
  }

  private checkConversion(target: 'Int' | 'Float' | 'String', expression: CallExpression): Type {
    if (expression.arguments.length !== 1) {
      this.report(
        DiagnosticCode.ArgumentMismatch,
        `${target} conversion takes exactly one argument, found ${expression.arguments.length}`,
        expression.span,
      );
      for (const argument of expression.arguments) this.checkExpression(argument.value);
      return ERROR;
    }
    const argument = expression.arguments[0];
    if (argument === undefined) return ERROR;
    const argumentType = this.checkExpression(argument.value);
    const result = conversionResult(target, argumentType);
    if (result === undefined) {
      this.report(
        DiagnosticCode.ArgumentMismatch,
        `${target} cannot convert ${formatType(argumentType)}`,
        argument.value.span,
      );
      return ERROR;
    }
    return result;
  }

  private requireMutableMethodReceiver(callee: MemberExpression): void {
    if (callee.object.kind !== 'Identifier') return;
    const symbol = this.symbolOf(callee.object);
    if (symbol === undefined || symbol.kind !== SymbolKind.Constant) return;
    const receiverType = this.registry.symbolTypes.get(symbol.id);
    if (receiverType === undefined) return;
    const contract = lookupMethod(unwrapNullable(receiverType), callee.property);
    if (contract?.mutates !== true) return;
    this.report(
      DiagnosticCode.AssignmentToImmutable,
      `'${symbol.name}' is a constant, so '${callee.property}' cannot change it`,
      callee.propertySpan,
    );
  }

  private checkMember(expression: MemberExpression, asCallee: boolean): Type {
    if (expression.object.kind === 'Identifier') {
      const objectSymbol = this.symbolOf(expression.object);
      if (objectSymbol !== undefined && objectSymbol.kind === SymbolKind.Import) {
        this.used.add(objectSymbol.id);
        const target = this.symbolOf(expression);
        if (target === undefined) return ERROR;
        const targetType = this.registry.symbolTypes.get(target.id);
        return targetType ?? ERROR;
      }
    }

    const objectType = this.checkExpression(expression.object);
    if (objectType.kind === 'Error') return ERROR;

    if (objectType.kind === 'Struct') {
      const info = this.registry.structs.get(objectType.symbolId);
      const field = info?.fields.get(expression.property);
      if (field !== undefined) return field;
      const method = info?.methods.get(expression.property);
      if (method !== undefined) {
        if (!asCallee) {
          this.report(
            DiagnosticCode.NotCallable,
            `'${expression.property}' is a method; call it as ${expression.property}(...)`,
            expression.propertySpan,
          );
        }
        return functionOf(method.parameters, method.returnType);
      }
      this.report(
        DiagnosticCode.UnknownMember,
        `'${objectType.name}' has no member '${expression.property}'`,
        expression.propertySpan,
      );
      return ERROR;
    }

    if (objectType.kind === 'Enum') {
      const member = this.symbolOf(expression);
      // An unknown enum member is already reported by the resolver as VSC3029.
      return member !== undefined && member.kind === SymbolKind.EnumMember ? objectType : ERROR;
    }

    if (objectType.kind === 'MapEntry') {
      if (expression.property === 'key') return objectType.key;
      if (expression.property === 'value') return objectType.value;
    }

    const contract = lookupMethod(objectType, expression.property);
    if (contract !== undefined) {
      if (!asCallee) {
        this.report(
          DiagnosticCode.NotCallable,
          `'${expression.property}' is a method; call it as ${expression.property}(...)`,
          expression.propertySpan,
        );
      }
      return functionOf(contract.parameters, contract.returnType);
    }

    this.report(
      DiagnosticCode.UnknownMember,
      `${formatType(objectType)} has no member '${expression.property}'`,
      expression.propertySpan,
    );
    return ERROR;
  }
}
