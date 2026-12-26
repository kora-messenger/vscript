/**
 * Lowering: checked AST to IR.
 *
 * Lowering is the only stage that knows both the AST and the checker results, which is why it is
 * also the stage that refuses to continue: if analysis reported any error, no IR is produced, so a
 * broken program can never reach code generation.
 */

import type {
  Block,
  CallExpression,
  ConstantDeclaration,
  EnumDeclaration,
  Expression,
  FunctionDeclaration,
  IfStatement,
  ImportDeclaration,
  MemberExpression,
  Parameter,
  Program,
  Statement,
  StructDeclaration,
  StructLiteral,
  TryStatement,
  TypeExpression,
  VariableDeclaration,
} from '@vscript/ast';
import { formatType, type CheckResult, type Type } from '@vscript/checker';
import { DiagnosticCode, type Diagnostic, type SourceSpan } from '@vscript/lexer';
import { SymbolKind, type Symbol } from '@vscript/symbols';

import type {
  IrBinaryOperator,
  IrBlock,
  IrBuiltin,
  IrConstantDeclaration,
  IrConstantValue,
  IrEnum,
  IrExpression,
  IrFunction,
  IrImport,
  IrLocal,
  IrModule,
  IrPlace,
  IrProgram,
  IrStatement,
  IrStruct,
} from './types.js';

export interface LowerOptions {
  readonly maxErrors?: number;
}

export interface LowerResult {
  readonly program: IrProgram;
  readonly diagnostics: readonly Diagnostic[];
  readonly hasErrors: boolean;
}

const DEFAULT_MAX_ERRORS = 100;

/** Lower a fully checked program. Returns no IR at all when analysis reported an error. */
export function lower(checked: CheckResult, options: LowerOptions = {}): LowerResult {
  if (checked.hasErrors) {
    return {
      program: { modules: [], entryModule: undefined },
      diagnostics: checked.diagnostics,
      hasErrors: true,
    };
  }
  const lowering = new ProgramLowering(checked, options);
  return lowering.run();
}

interface FunctionLocation {
  readonly moduleIndex: number;
  readonly functionIndex: number;
}

class ProgramLowering {
  private readonly diagnostics: Diagnostic[] = [];
  private readonly maxErrors: number;
  /** symbolId of a function or method to its place in the program. */
  private readonly functionLocations = new Map<number, FunctionLocation>();
  /** "structId:methodName" to the method symbolId. */
  readonly methodSymbols = new Map<string, number>();
  private readonly constantValues = new Map<number, IrConstantValue>();
  private readonly modules: IrModule[] = [];
  private entryModule: number | undefined;

  constructor(
    readonly checked: CheckResult,
    options: LowerOptions,
  ) {
    this.maxErrors = options.maxErrors ?? DEFAULT_MAX_ERRORS;
  }

  run(): LowerResult {
    const analyses = this.checked.analysis.modules;
    // Pass 1: enumerate declarations so every call target has an index before any body is lowered.
    for (const [moduleIndex, analysis] of analyses.entries()) {
      this.indexDeclarations(moduleIndex, analysis.module.program, analysis.module.id);
    }
    // Pass 1b: fold every module's constants, so a module that reads `alias.NAME` sees the value
    // even when it is lowered before the module that declares it.
    for (const [, analysis] of analyses.entries()) {
      for (const declaration of analysis.module.program.declarations) {
        if (declaration.kind !== 'ConstantDeclaration') continue;
        const constant = this.lowerConstant(declaration);
        if (constant.symbolId >= 0) this.constantValues.set(constant.symbolId, constant.value);
      }
    }
    // Pass 2: lower bodies, module by module in dependency order.
    for (const [moduleIndex, analysis] of analyses.entries()) {
      this.modules.push(this.lowerModule(moduleIndex, analysis));
    }
    const program: IrProgram = { modules: this.modules, entryModule: this.entryModule };
    return {
      program,
      diagnostics: this.diagnostics,
      hasErrors: this.diagnostics.some((diagnostic) => diagnostic.severity === 'error'),
    };
  }

  report(code: DiagnosticCode, message: string, span: SourceSpan): void {
    if (this.diagnostics.length >= this.maxErrors) return;
    this.diagnostics.push({ code, severity: 'error', message, span });
  }

  private indexDeclarations(moduleIndex: number, program: Program, moduleId: string): void {
    let next = 0;
    for (const declaration of program.declarations) {
      if (declaration.kind === 'FunctionDeclaration') {
        const symbol = this.symbolOf(declaration);
        if (symbol !== undefined)
          this.functionLocations.set(symbol.id, { moduleIndex, functionIndex: next });
        next += 1;
      }
      if (declaration.kind === 'StructDeclaration') {
        const structSymbol = this.symbolOf(declaration);
        for (const member of declaration.members) {
          if (member.kind !== 'FunctionDeclaration') continue;
          const symbol = this.symbolOf(member);
          if (symbol !== undefined) {
            this.functionLocations.set(symbol.id, { moduleIndex, functionIndex: next });
            if (structSymbol !== undefined) {
              this.methodSymbols.set(`${structSymbol.id}:${member.name}`, symbol.id);
            }
          }
          next += 1;
        }
      }
    }
    void moduleId;
  }

  symbolOf(node: object): Symbol | undefined {
    return this.checked.analysis.declarations.get(node) ?? this.checked.analysis.bindings.get(node);
  }

  typeOf(node: object, span: SourceSpan): Type {
    const type = this.checked.types.get(node);
    if (type === undefined) {
      this.report(
        DiagnosticCode.InternalCompilerError,
        'the checker did not record a type for this node',
        span,
      );
      return { kind: 'Error' };
    }
    return type;
  }

  /** Value of a constant declaration, folded during lowering. */
  constantValue(symbolId: number): IrConstantValue | undefined {
    return this.constantValues.get(symbolId);
  }

  private lowerModule(
    moduleIndex: number,
    analysis: CheckResult['analysis']['modules'][number],
  ): IrModule {
    const program = analysis.module.program;
    const moduleId = analysis.module.id;
    const imports: IrImport[] = program.imports.map((declaration: ImportDeclaration) => {
      const binding = analysis.module.imports.find(
        (candidate) => candidate.alias === declaration.alias,
      );
      return {
        specifier: declaration.specifier,
        alias: declaration.alias,
        moduleId: binding?.targetId,
        span: declaration.span,
      };
    });

    const structs: IrStruct[] = [];
    const enums: IrEnum[] = [];
    const constants: IrConstantDeclaration[] = [];
    const functions: IrFunction[] = [];
    let entry: string | undefined;

    for (const declaration of program.declarations) {
      switch (declaration.kind) {
        case 'StructDeclaration':
          structs.push(this.lowerStruct(declaration, moduleId));
          break;
        case 'EnumDeclaration':
          enums.push(this.lowerEnum(declaration, moduleId));
          break;
        case 'ConstantDeclaration': {
          const constant = this.lowerConstant(declaration);
          this.constantValues.set(constant.symbolId, constant.value);
          constants.push(constant);
          break;
        }
        default:
          break;
      }
    }
    for (const declaration of program.declarations) {
      if (declaration.kind !== 'FunctionDeclaration') continue;
      functions.push(this.lowerFunction(declaration, undefined));
      if (declaration.name === 'main' && entry === undefined) {
        entry = declaration.name;
        if (this.entryModule === undefined) this.entryModule = moduleIndex;
      }
    }
    for (const declaration of program.declarations) {
      if (declaration.kind !== 'StructDeclaration') continue;
      const structSymbol = this.symbolOf(declaration);
      for (const member of declaration.members) {
        if (member.kind !== 'FunctionDeclaration') continue;
        functions.push(this.lowerFunction(member, structSymbol?.id));
      }
    }

    return {
      id: moduleId,
      path: analysis.module.path,
      imports,
      constants,
      structs,
      enums,
      functions,
      entry,
      span: program.span,
    };
  }

  private lowerStruct(declaration: StructDeclaration, moduleId: string): IrStruct {
    const symbol = this.symbolOf(declaration);
    const info = symbol === undefined ? undefined : this.checked.structs.get(symbol.id);
    const fields =
      info === undefined
        ? []
        : [...info.fields.entries()].map(([name, type], index) => ({ name, index, type }));
    return {
      symbolId: symbol?.id ?? -1,
      name: declaration.name,
      moduleId,
      fields,
      span: declaration.span,
    };
  }

  private lowerEnum(declaration: EnumDeclaration, moduleId: string): IrEnum {
    const symbol = this.symbolOf(declaration);
    return {
      symbolId: symbol?.id ?? -1,
      name: declaration.name,
      moduleId,
      members: declaration.members.map((member) => member.name),
      span: declaration.span,
    };
  }

  private lowerConstant(declaration: ConstantDeclaration): IrConstantDeclaration {
    const symbol = this.symbolOf(declaration);
    const type =
      symbol === undefined
        ? { kind: 'Error' as const }
        : (this.checked.symbols.get(symbol.id) ?? { kind: 'Error' as const });
    return {
      symbolId: symbol?.id ?? -1,
      name: declaration.name,
      type,
      value: this.foldConstant(declaration),
      span: declaration.span,
    };
  }

  private foldConstant(declaration: ConstantDeclaration): IrConstantValue {
    const value = this.foldExpression(declaration.value);
    if (value === undefined) {
      this.report(
        DiagnosticCode.UnsupportedConstruct,
        `the initializer of constant '${declaration.name}' cannot be evaluated at compile time`,
        declaration.value.span,
      );
      return { kind: 'Nil' };
    }
    return value;
  }

  /** Constant declarations are folded, because VSC3007 guarantees a literal-only initializer. */
  private foldExpression(expression: Expression): IrConstantValue | undefined {
    switch (expression.kind) {
      case 'IntLiteral':
        return { kind: 'Int', value: expression.value };
      case 'FloatLiteral':
        return { kind: 'Float', value: expression.value };
      case 'StringLiteral':
        return { kind: 'String', value: expression.value };
      case 'BooleanLiteral':
        return { kind: 'Bool', value: expression.value };
      case 'NilLiteral':
        return { kind: 'Nil' };
      case 'ListLiteral': {
        const items: IrConstantValue[] = [];
        for (const element of expression.elements) {
          const item = this.foldExpression(element);
          if (item === undefined) return undefined;
          items.push(item);
        }
        return { kind: 'List', items };
      }
      case 'MapLiteral': {
        const entries: [IrConstantValue, IrConstantValue][] = [];
        for (const entry of expression.entries) {
          const key = this.foldExpression(entry.key);
          const value = this.foldExpression(entry.value);
          if (key === undefined || value === undefined) return undefined;
          entries.push([key, value]);
        }
        return { kind: 'Map', entries };
      }
      case 'StructLiteral': {
        const symbol = this.symbolOf(expression);
        const fields: [string, IrConstantValue][] = [];
        for (const field of expression.fields) {
          const value = this.foldExpression(field.value);
          if (value === undefined) return undefined;
          fields.push([field.name, value]);
        }
        return { kind: 'Struct', structId: symbol?.id ?? -1, fields };
      }
      default:
        return undefined;
    }
  }

  lowerFunction(declaration: FunctionDeclaration, ownerStructId: number | undefined): IrFunction {
    return new FunctionLowering(this, declaration, ownerStructId).lower();
  }
}

class FunctionLowering {
  private readonly locals: IrLocal[] = [];
  private readonly slotOf = new Map<number, number>();
  private nextSlot = 0;

  constructor(
    private readonly owner: ProgramLowering,
    private readonly declaration: FunctionDeclaration,
    private readonly ownerStructId: number | undefined,
  ) {}

  lower(): IrFunction {
    const symbol = this.owner.symbolOf(this.declaration);
    const isMethod = this.ownerStructId !== undefined;
    if (isMethod) {
      const structName = this.owner.checked.structs.get(this.ownerStructId ?? -1)?.name ?? '<self>';
      this.declare(
        'self',
        -1,
        { kind: 'Struct', symbolId: this.ownerStructId ?? -1, name: structName },
        false,
      );
    }
    const parameters = this.declaration.parameters.map((parameter) =>
      this.declareParameter(parameter),
    );
    const body = this.lowerBlock(this.declaration.body);
    return {
      symbolId: symbol?.id ?? -1,
      name: this.declaration.name,
      parameters,
      locals: this.locals,
      returnType: this.returnTypeOf(),
      body,
      isMethod,
      ownerStructId: this.ownerStructId,
      span: this.declaration.span,
    };
  }

  private returnTypeOf(): Type {
    const signature = this.owner.checked.types.get(this.declaration);
    if (signature !== undefined && signature.kind === 'Function') return signature.returnType;
    const symbol = this.owner.symbolOf(this.declaration);
    const fromSymbol = symbol === undefined ? undefined : this.owner.checked.symbols.get(symbol.id);
    if (fromSymbol !== undefined && fromSymbol.kind === 'Function') return fromSymbol.returnType;
    return { kind: 'Unit' };
  }

  private declare(name: string, symbolId: number, type: Type, mutable: boolean): IrLocal {
    const local: IrLocal = { slot: this.nextSlot, name, symbolId, type, mutable };
    this.nextSlot += 1;
    this.locals.push(local);
    if (symbolId >= 0) this.slotOf.set(symbolId, local.slot);
    return local;
  }

  private declareParameter(parameter: Parameter): IrLocal {
    const symbol = this.owner.symbolOf(parameter);
    const symbolId = symbol?.id ?? -1;
    const type =
      symbolId >= 0
        ? (this.owner.checked.symbols.get(symbolId) ?? this.annotationType(parameter.type))
        : this.annotationType(parameter.type);
    return this.declare(parameter.name, symbolId, type, false);
  }

  /** Fallback used only when the checker did not record a symbol type for an annotation. */
  private annotationType(annotation: TypeExpression): Type {
    const recorded = this.owner.checked.types.get(annotation);
    return recorded ?? { kind: 'Error' };
  }

  private slotFor(node: object): number {
    const symbol = this.owner.symbolOf(node);
    const slot = symbol === undefined ? undefined : this.slotOf.get(symbol.id);
    if (slot === undefined) {
      const span = (node as { span?: SourceSpan }).span;
      if (span !== undefined) {
        this.owner.report(
          DiagnosticCode.InternalCompilerError,
          'a local binding has no stack slot; the declaration was not lowered',
          span,
        );
      }
      return 0;
    }
    return slot;
  }

  private tempSlot(name: string, type: Type): number {
    return this.declare(name, -1, type, true).slot;
  }

  private lowerBlock(block: Block): IrBlock {
    const statements: IrStatement[] = [];
    for (const statement of block.statements) {
      const lowered = this.lowerStatement(statement);
      if (lowered !== undefined) statements.push(lowered);
    }
    return { statements, span: block.span };
  }

  private lowerStatement(statement: Statement): IrStatement | undefined {
    switch (statement.kind) {
      case 'VariableDeclaration':
        return this.lowerVariable(statement);
      case 'ConstantDeclaration':
        return undefined;
      case 'FunctionDeclaration':
      case 'StructDeclaration':
      case 'EnumDeclaration':
        return undefined;
      case 'Block': {
        const block = this.lowerBlock(statement);
        return { kind: 'Block', statements: block.statements, span: block.span };
      }
      case 'IfStatement':
        return this.lowerIf(statement);
      case 'WhileStatement':
        return {
          kind: 'While',
          condition: this.lowerExpression(statement.condition),
          body: this.lowerBlock(statement.body),
          span: statement.span,
        };
      case 'ForStatement':
        return this.lowerFor(statement);
      case 'ReturnStatement':
        return {
          kind: 'Return',
          value: statement.value === undefined ? undefined : this.lowerExpression(statement.value),
          span: statement.span,
        };
      case 'ThrowStatement':
        return {
          kind: 'Throw',
          value: this.lowerExpression(statement.value),
          span: statement.span,
        };
      case 'TryStatement':
        return this.lowerTry(statement);
      case 'BreakStatement':
        return { kind: 'Break', span: statement.span };
      case 'ContinueStatement':
        return { kind: 'Continue', span: statement.span };
      case 'ExpressionStatement':
        if (statement.expression.kind === 'AssignmentExpression') {
          return this.lowerAssign(statement.expression, statement.span);
        }
        return {
          kind: 'Emit',
          expression: this.lowerExpression(statement.expression),
          span: statement.span,
        };
      default:
        this.owner.report(
          DiagnosticCode.UnsupportedConstruct,
          'this statement is not supported by the compiler',
          statement.span,
        );
        return undefined;
    }
  }

  private lowerAssign(
    expression: Expression & { kind: 'AssignmentExpression' },
    span: SourceSpan,
  ): IrStatement {
    const place = this.lowerPlace(expression.target);
    const value = this.lowerExpression(expression.value);
    const operator =
      expression.operator === '='
        ? undefined
        : COMPOUND_OPERATORS[expression.operator.replace('=', '')];
    return { kind: 'Assign', place, value, operator, span };
  }

  private lowerPlace(target: Expression): IrPlace {
    switch (target.kind) {
      case 'Identifier': {
        // Assignment targets are not typed by the checker as expressions, so the binding's type is
        // read from the symbol table instead.
        const symbol = this.owner.symbolOf(target);
        const bindingType =
          symbol === undefined ? undefined : this.owner.checked.symbols.get(symbol.id);
        return {
          kind: 'LocalPlace',
          slot: this.slotFor(target),
          type: bindingType ?? { kind: 'Error' },
          span: target.span,
        };
      }
      case 'MemberExpression': {
        const objectType = this.owner.typeOf(target.object, target.object.span);
        const info =
          objectType.kind === 'Struct'
            ? this.owner.checked.structs.get(objectType.symbolId)
            : undefined;
        const fieldNames = info === undefined ? [] : [...info.fields.keys()];
        const fieldIndex = fieldNames.indexOf(target.property);
        const fieldTypes = info === undefined ? [] : [...info.fields.values()];
        return {
          kind: 'FieldPlace',
          object: this.lowerExpression(target.object),
          fieldIndex,
          fieldName: target.property,
          type: fieldTypes[fieldIndex] ?? { kind: 'Error' },
          span: target.span,
        };
      }
      case 'IndexExpression': {
        const objectType = this.owner.typeOf(target.object, target.object.span);
        const elementType =
          objectType.kind === 'List'
            ? objectType.element
            : objectType.kind === 'Map'
              ? ({ kind: 'Nullable', base: objectType.value } as const)
              : ({ kind: 'Error' } as const);
        return {
          kind: 'IndexPlace',
          object: this.lowerExpression(target.object),
          index: this.lowerExpression(target.index),
          type: elementType,
          span: target.span,
        };
      }
      default:
        this.owner.report(
          DiagnosticCode.UnsupportedConstruct,
          'this assignment target is not supported by the compiler',
          target.span,
        );
        return { kind: 'LocalPlace', slot: 0, type: { kind: 'Error' }, span: target.span };
    }
  }

  private lowerVariable(statement: VariableDeclaration): IrStatement {
    const symbol = this.owner.symbolOf(statement);
    const symbolId = symbol?.id ?? -1;
    const type =
      symbolId >= 0
        ? (this.owner.checked.symbols.get(symbolId) ?? { kind: 'Error' as const })
        : { kind: 'Error' as const };
    const local = this.declare(statement.name, symbolId, type, statement.keyword === 'var');
    return {
      kind: 'Let',
      slot: local.slot,
      initializer:
        statement.initializer === undefined
          ? undefined
          : this.lowerExpression(statement.initializer),
      span: statement.span,
    };
  }

  private lowerIf(statement: IfStatement): IrStatement {
    const condition = this.lowerExpression(statement.condition);
    const thenBlock = this.lowerBlock(statement.thenBlock);
    const elseBlock =
      statement.elseBranch === undefined
        ? undefined
        : statement.elseBranch.kind === 'Block'
          ? this.lowerBlock(statement.elseBranch)
          : {
              statements: [this.lowerIf(statement.elseBranch)],
              span: statement.elseBranch.span,
            };
    return { kind: 'If', condition, thenBlock, elseBlock, span: statement.span };
  }

  private lowerFor(statement: Statement & { kind: 'ForStatement' }): IrStatement {
    const iterable = this.lowerExpression(statement.iterable);
    const bindingSymbol = this.owner.symbolOf(statement);
    const bindingSymbolId = bindingSymbol?.id ?? -1;
    const existingSlot = bindingSymbolId >= 0 ? this.slotOf.get(bindingSymbolId) : undefined;
    const bindingType =
      bindingSymbolId >= 0
        ? (this.owner.checked.symbols.get(bindingSymbolId) ?? { kind: 'Error' as const })
        : { kind: 'Error' as const };
    const bindingSlot =
      existingSlot ?? this.declare(statement.bindingName, bindingSymbolId, bindingType, false).slot;
    const iteratorSlot = this.tempSlot('$iterator', { kind: 'Int' });
    return {
      kind: 'For',
      iteratorSlot,
      bindingSlot,
      iterable,
      body: this.lowerBlock(statement.body),
      span: statement.span,
    };
  }

  private lowerTry(statement: TryStatement): IrStatement {
    const body = this.lowerBlock(statement.tryBlock);
    const catchParameter = statement.catchParameter;
    let catchSlot: number | undefined;
    if (catchParameter !== undefined) {
      const symbol = this.owner.symbolOf(catchParameter);
      const symbolId = symbol?.id ?? -1;
      const type =
        symbolId >= 0
          ? (this.owner.checked.symbols.get(symbolId) ?? { kind: 'Error' as const })
          : { kind: 'Error' as const };
      catchSlot = this.declare(catchParameter.name, symbolId, type, false).slot;
    }
    return {
      kind: 'Try',
      body,
      catchSlot,
      catchBody: this.lowerBlock(statement.catchBlock),
      span: statement.span,
    };
  }

  private lowerExpression(expression: Expression): IrExpression {
    const type = this.owner.typeOf(expression, expression.span);
    switch (expression.kind) {
      case 'IntLiteral':
        return {
          kind: 'Constant',
          value: { kind: 'Int', value: expression.value },
          type,
          span: expression.span,
        };
      case 'FloatLiteral':
        return {
          kind: 'Constant',
          value: { kind: 'Float', value: expression.value },
          type,
          span: expression.span,
        };
      case 'StringLiteral':
        return {
          kind: 'Constant',
          value: { kind: 'String', value: expression.value },
          type,
          span: expression.span,
        };
      case 'BooleanLiteral':
        return {
          kind: 'Constant',
          value: { kind: 'Bool', value: expression.value },
          type,
          span: expression.span,
        };
      case 'NilLiteral':
        return { kind: 'Constant', value: { kind: 'Nil' }, type, span: expression.span };
      case 'Identifier':
        return this.lowerIdentifier(expression, type);
      case 'ListLiteral':
        return {
          kind: 'List',
          elements: expression.elements.map((element) => this.lowerExpression(element)),
          type,
          span: expression.span,
        };
      case 'MapLiteral':
        return {
          kind: 'Map',
          entries: expression.entries.map(
            (entry) =>
              [this.lowerExpression(entry.key), this.lowerExpression(entry.value)] as const,
          ),
          type,
          span: expression.span,
        };
      case 'StructLiteral':
        return this.lowerStructLiteral(expression, type);
      case 'UnaryExpression':
        return {
          kind: 'Unary',
          operator: expression.operator === '-' ? 'Neg' : 'Not',
          operand: this.lowerExpression(expression.operand),
          type,
          span: expression.span,
        };
      case 'BinaryExpression': {
        const operator = expression.operator;
        if (operator === '..' || operator === '..=') {
          return {
            kind: 'Range',
            start: this.lowerExpression(expression.left),
            end: this.lowerExpression(expression.right),
            inclusive: operator === '..=',
            type,
            span: expression.span,
          };
        }
        const mapped = BINARY_OPERATORS[operator];
        if (mapped === undefined) {
          this.owner.report(
            DiagnosticCode.UnsupportedConstruct,
            `operator '${operator}' is not supported by the compiler`,
            expression.span,
          );
          return { kind: 'Constant', value: { kind: 'Nil' }, type, span: expression.span };
        }
        return {
          kind: 'Binary',
          operator: mapped,
          left: this.lowerExpression(expression.left),
          right: this.lowerExpression(expression.right),
          type,
          span: expression.span,
        };
      }
      case 'CallExpression':
        return this.lowerCall(expression, type);
      case 'MemberExpression':
        return this.lowerMember(expression, type);
      case 'IndexExpression':
        return {
          kind: 'Index',
          object: this.lowerExpression(expression.object),
          index: this.lowerExpression(expression.index),
          type,
          span: expression.span,
        };
      case 'AssignmentExpression':
        this.owner.report(
          DiagnosticCode.UnsupportedConstruct,
          'an assignment used as a value is not supported; write it as a statement',
          expression.span,
        );
        return { kind: 'Constant', value: { kind: 'Nil' }, type, span: expression.span };
      default:
        this.owner.report(
          DiagnosticCode.InternalCompilerError,
          'unknown expression in the tree',
          expression.span,
        );
        return { kind: 'Constant', value: { kind: 'Nil' }, type, span: expression.span };
    }
  }

  private lowerIdentifier(
    expression: Expression & { kind: 'Identifier' },
    type: Type,
  ): IrExpression {
    const symbol = this.owner.symbolOf(expression);
    if (symbol === undefined) {
      this.owner.report(
        DiagnosticCode.InternalCompilerError,
        `'${expression.name}' has no symbol; name resolution did not bind it`,
        expression.span,
      );
      return { kind: 'Constant', value: { kind: 'Nil' }, type, span: expression.span };
    }
    if (symbol.kind === SymbolKind.Self) return { kind: 'Self', type, span: expression.span };
    if (symbol.kind === SymbolKind.Function) {
      return {
        kind: 'FunctionRef',
        symbolId: symbol.id,
        name: symbol.name,
        type,
        span: expression.span,
      };
    }
    if (symbol.kind === SymbolKind.Constant) {
      const value = this.owner.constantValue(symbol.id);
      if (value !== undefined) return { kind: 'Constant', value, type, span: expression.span };
    }
    return {
      kind: 'Local',
      slot: this.slotFor(expression),
      name: symbol.name,
      type,
      span: expression.span,
    };
  }

  private lowerStructLiteral(expression: StructLiteral, type: Type): IrExpression {
    const symbol = this.owner.symbolOf(expression);
    // The checker canonicalizes the prelude Error type to ERROR_STRUCT_ID, so the type wins.
    const structId = type.kind === 'Struct' ? type.symbolId : (symbol?.id ?? -1);
    const info = this.owner.checked.structs.get(structId);
    const values: IrExpression[] = [];
    if (info !== undefined) {
      for (const fieldName of info.fields.keys()) {
        const initializer = expression.fields.find((field) => field.name === fieldName);
        if (initializer === undefined) {
          this.owner.report(
            DiagnosticCode.UnsupportedConstruct,
            `struct literal for '${expression.typeName}' does not initialize '${fieldName}'`,
            expression.span,
          );
          continue;
        }
        values.push(this.lowerExpression(initializer.value));
      }
    }
    return {
      kind: 'Struct',
      structId,
      structName: expression.typeName,
      values,
      type,
      span: expression.span,
    };
  }

  private lowerMember(expression: MemberExpression, type: Type): IrExpression {
    // A constant reached through a module alias is already folded, so it lowers to its value.
    const boundConstant = this.owner.checked.analysis.bindings.get(expression);
    if (boundConstant !== undefined && boundConstant.kind === SymbolKind.Constant) {
      const folded = this.owner.constantValue(boundConstant.id);
      if (folded !== undefined)
        return { kind: 'Constant', value: folded, type, span: expression.span };
    }
    // An import alias is not a value, so it has no recorded type; the member decides.
    const objectType = this.owner.checked.types.get(expression.object) ?? {
      kind: 'Error' as const,
    };
    if (
      objectType.kind === 'MapEntry' &&
      (expression.property === 'key' || expression.property === 'value')
    ) {
      return {
        kind: 'Member',
        object: this.lowerExpression(expression.object),
        fieldIndex: expression.property === 'key' ? 0 : 1,
        fieldName: expression.property,
        type,
        span: expression.span,
      };
    }
    if (objectType.kind === 'Struct') {
      const info = this.owner.checked.structs.get(objectType.symbolId);
      const fieldNames = info === undefined ? [] : [...info.fields.keys()];
      const fieldIndex = fieldNames.indexOf(expression.property);
      return {
        kind: 'Member',
        object: this.lowerExpression(expression.object),
        fieldIndex,
        fieldName: expression.property,
        type,
        span: expression.span,
      };
    }
    if (objectType.kind === 'Enum') {
      const info = this.owner.checked.enums.get(objectType.symbolId);
      const members = info === undefined ? [] : Array.from(info.members);
      return {
        kind: 'EnumMember',
        enumId: objectType.symbolId,
        enumName: objectType.name,
        memberIndex: members.indexOf(expression.property),
        memberName: expression.property,
        type,
        span: expression.span,
      };
    }
    this.owner.report(
      DiagnosticCode.UnsupportedConstruct,
      `member access on ${formatType(objectType)} is only supported in a call`,
      expression.span,
    );
    return { kind: 'Constant', value: { kind: 'Nil' }, type, span: expression.span };
  }

  private lowerCall(expression: CallExpression, type: Type): IrExpression {
    const callee = expression.callee;
    const args = expression.arguments.map((argument) => this.lowerExpression(argument.value));
    const calleeSymbol = callee.kind === 'Identifier' ? this.owner.symbolOf(callee) : undefined;
    if (calleeSymbol !== undefined && calleeSymbol.kind === SymbolKind.BuiltinType) {
      const target = calleeSymbol.name;
      if (target === 'Int' || target === 'Float' || target === 'String') {
        const operand = args[0];
        if (operand === undefined) {
          this.owner.report(
            DiagnosticCode.UnsupportedConstruct,
            `'${target}' needs one argument`,
            expression.span,
          );
          return { kind: 'Constant', value: { kind: 'Nil' }, type, span: expression.span };
        }
        return { kind: 'Convert', target, operand, type, span: expression.span };
      }
    }
    if (calleeSymbol !== undefined && calleeSymbol.kind === SymbolKind.BuiltinFunction) {
      return {
        kind: 'BuiltinCall',
        builtin: calleeSymbol.name as IrBuiltin,
        receiver: undefined,
        arguments: args,
        type,
        span: expression.span,
      };
    }
    if (calleeSymbol !== undefined && calleeSymbol.kind === SymbolKind.Function) {
      return {
        kind: 'Call',
        callee: this.lowerIdentifier(
          callee as Expression & { kind: 'Identifier' },
          this.owner.typeOf(callee, callee.span),
        ),
        calleeSymbolId: calleeSymbol.id,
        arguments: args,
        type,
        span: expression.span,
      };
    }
    if (callee.kind === 'MemberExpression') {
      // A name reached through a module alias is bound to the declaration it names, so it is a
      // direct call and its receiver is not a value that needs a type.
      const imported = this.owner.checked.analysis.bindings.get(callee);
      if (imported !== undefined && imported.kind === SymbolKind.Function) {
        return {
          kind: 'Call',
          callee: {
            kind: 'FunctionRef',
            symbolId: imported.id,
            name: imported.name,
            type,
            span: callee.span,
          },
          calleeSymbolId: imported.id,
          arguments: args,
          type,
          span: expression.span,
        };
      }

      const objectType = this.owner.checked.types.get(callee.object) ?? { kind: 'Error' };
      if (objectType.kind === 'Struct') {
        const methodId = this.owner.methodSymbols.get(`${objectType.symbolId}:${callee.property}`);
        if (methodId !== undefined) {
          return {
            kind: 'Call',
            callee: {
              kind: 'FunctionRef',
              symbolId: methodId,
              name: callee.property,
              type,
              span: callee.span,
            },
            calleeSymbolId: methodId,
            arguments: [this.lowerExpression(callee.object), ...args],
            type,
            span: expression.span,
          };
        }
      }
      const bound = this.owner.checked.analysis.bindings.get(callee);
      if (bound !== undefined && bound.kind === SymbolKind.Function) {
        return {
          kind: 'Call',
          callee: {
            kind: 'FunctionRef',
            symbolId: bound.id,
            name: bound.name,
            type,
            span: callee.span,
          },
          calleeSymbolId: bound.id,
          arguments: args,
          type,
          span: expression.span,
        };
      }
      const prefix = BUILTIN_RECEIVERS[objectType.kind];
      if (prefix !== undefined) {
        return {
          kind: 'BuiltinCall',
          builtin: `${prefix}.${callee.property}` as IrBuiltin,
          receiver: this.lowerExpression(callee.object),
          arguments: args,
          type,
          span: expression.span,
        };
      }
    }
    return {
      kind: 'Call',
      callee: this.lowerExpression(callee),
      calleeSymbolId: undefined,
      arguments: args,
      type,
      span: expression.span,
    };
  }
}

const BINARY_OPERATORS: Record<string, IrBinaryOperator | undefined> = {
  '+': 'Add',
  '-': 'Sub',
  '*': 'Mul',
  '/': 'Div',
  '%': 'Mod',
  '==': 'Eq',
  '!=': 'Ne',
  '<': 'Lt',
  '<=': 'Le',
  '>': 'Gt',
  '>=': 'Ge',
  '&&': 'And',
  '||': 'Or',
};

const COMPOUND_OPERATORS: Readonly<Record<string, IrBinaryOperator | undefined>> = {
  '+': 'Add',
  '-': 'Sub',
  '*': 'Mul',
  '/': 'Div',
  '%': 'Mod',
};

const BUILTIN_RECEIVERS: Record<string, string | undefined> = {
  String: 'string',
  Int: 'int',
  Float: 'float',
  Bool: 'bool',
  List: 'list',
  Map: 'map',
};
