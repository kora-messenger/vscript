/**
 * The bytecode compiler: typed IR to validated, deterministic bytecode.
 *
 * Determinism comes from three rules: modules keep the IR order (dependency first), functions keep
 * declaration order, and the constant pool is interned in first-use order while a function is
 * emitted. Nothing depends on hash iteration order or on wall-clock state.
 */

import type {
  IrBlock,
  IrConstantValue,
  IrExpression,
  IrFunction,
  IrModule,
  IrPlace,
  IrProgram,
  IrStatement,
} from '@vscript/ir';

import { analyzeStack } from './validate.js';
import {
  BYTECODE_FORMAT_VERSION,
  Op,
  encodeInstruction,
  type BytecodeModule,
  type BytecodeProgram,
  type Constant,
  type FunctionPrototype,
  type SourceMapEntry,
} from './format.js';

export interface CompileOptions {
  /** Hard cap on instructions per function; keeps a runaway program from exhausting memory. */
  readonly maxInstructionsPerFunction?: number;
}

const DEFAULT_MAX_INSTRUCTIONS = 200_000;

export function compileProgram(program: IrProgram, options: CompileOptions = {}): BytecodeProgram {
  const context = new ProgramCompiler(program, options);
  const modules = program.modules.map((module, index) => context.compileModule(module, index));
  return {
    formatVersion: BYTECODE_FORMAT_VERSION,
    modules,
    entryModule: program.entryModule,
  };
}

interface FunctionLocation {
  readonly moduleIndex: number;
  readonly functionIndex: number;
}

class ProgramCompiler {
  private readonly locations = new Map<number, FunctionLocation>();
  private readonly moduleIndexById = new Map<string, number>();
  private readonly moduleIds: string[] = [];
  private readonly maxInstructions: number;

  constructor(
    private readonly program: IrProgram,
    options: CompileOptions,
  ) {
    this.maxInstructions = options.maxInstructionsPerFunction ?? DEFAULT_MAX_INSTRUCTIONS;
    for (const [index, module] of program.modules.entries()) {
      this.moduleIndexById.set(module.id, index);
      this.moduleIds.push(module.id);
      for (const [functionIndex, fn] of module.functions.entries()) {
        this.locations.set(fn.symbolId, { moduleIndex: index, functionIndex });
      }
    }
  }

  compileModule(module: IrModule, moduleIndex: number): BytecodeModule {
    const structIndexById = new Map<number, number>();
    const structDescriptors = module.structs.map((struct) => ({
      symbolId: struct.symbolId,
      name: struct.name,
      fieldCount: struct.fields.length,
    }));
    for (const [index, struct] of module.structs.entries())
      structIndexById.set(struct.symbolId, index);
    if (!structIndexById.has(BUILTIN_ERROR_STRUCT_ID)) {
      structIndexById.set(BUILTIN_ERROR_STRUCT_ID, structDescriptors.length);
      structDescriptors.push({ symbolId: BUILTIN_ERROR_STRUCT_ID, name: 'Error', fieldCount: 2 });
    }
    const enumIndexById = new Map<number, number>();
    for (const [index, enumDeclaration] of module.enums.entries())
      enumIndexById.set(enumDeclaration.symbolId, index);

    const pool: Constant[] = module.constants.map((constant) => this.constantOf(constant.value));
    const intern = (constant: Constant): number => {
      const key = JSON.stringify(constant);
      const existing = pool.findIndex((candidate) => JSON.stringify(candidate) === key);
      if (existing >= 0) return existing;
      pool.push(constant);
      return pool.length - 1;
    };
    const functions = module.functions.map((fn) =>
      new FunctionCompiler(fn, {
        intern,
        moduleIndex,
        locationOf: (symbolId): FunctionLocation | undefined => this.locations.get(symbolId),
        structIndexOf: (structId): { moduleIndex: number; structIndex: number } | undefined =>
          this.structIndexOf(structId, structIndexById, moduleIndex),
        enumIndexOf: (enumId): { moduleIndex: number; enumIndex: number } | undefined =>
          this.enumIndexOf(enumId, enumIndexById, moduleIndex),
        maxInstructions: this.maxInstructions,
      }).compile(),
    );

    const entryIndex =
      module.entry === undefined
        ? undefined
        : module.functions.findIndex((fn) => fn.name === module.entry);

    return {
      formatVersion: BYTECODE_FORMAT_VERSION,
      moduleId: module.id,
      path: module.path,
      imports: module.imports.map((entry) => ({
        specifier: entry.specifier,
        alias: entry.alias,
        moduleId: entry.moduleId,
      })),
      structs: structDescriptors,
      enums: module.enums.map((enumDeclaration) => ({
        symbolId: enumDeclaration.symbolId,
        name: enumDeclaration.name,
        members: enumDeclaration.members,
      })),
      constants: pool,
      functions,
      entry: entryIndex === undefined || entryIndex < 0 ? undefined : entryIndex,
    };
  }

  private constantOf(value: IrConstantValue): Constant {
    switch (value.kind) {
      case 'Int':
        return { kind: 'Int', value: value.value.toString() };
      case 'Float':
        return { kind: 'Float', value: value.value };
      case 'String':
        return { kind: 'String', value: value.value };
      case 'Bool':
        return { kind: 'Bool', value: value.value };
      case 'Nil':
        return { kind: 'Nil' };
      case 'List':
      case 'Map':
      case 'Struct':
        // Folded aggregates are materialized at each use site, so they carry no pool entry.
        return { kind: 'Nil' };
    }
  }

  private structIndexOf(
    structId: number,
    local: Map<number, number>,
    moduleIndex: number,
  ): { moduleIndex: number; structIndex: number } | undefined {
    const localIndex = local.get(structId);
    if (localIndex !== undefined) return { moduleIndex, structIndex: localIndex };
    // A struct from another module: find which module declares it.
    for (const [index, module] of this.program.modules.entries()) {
      const found = module.structs.findIndex((struct) => struct.symbolId === structId);
      if (found >= 0) return { moduleIndex: index, structIndex: found };
    }
    return undefined;
  }

  private enumIndexOf(
    enumId: number,
    local: Map<number, number>,
    moduleIndex: number,
  ): { moduleIndex: number; enumIndex: number } | undefined {
    const localIndex = local.get(enumId);
    if (localIndex !== undefined) return { moduleIndex, enumIndex: localIndex };
    for (const [index, module] of this.program.modules.entries()) {
      const found = module.enums.findIndex(
        (enumDeclaration) => enumDeclaration.symbolId === enumId,
      );
      if (found >= 0) return { moduleIndex: index, enumIndex: found };
    }
    return undefined;
  }
}

/** The prelude Error struct, shared by every module (matches the checker's ERROR_STRUCT_ID). */
const BUILTIN_ERROR_STRUCT_ID = -1;

interface FunctionContext {
  readonly intern: (constant: Constant) => number;
  readonly moduleIndex: number;
  readonly locationOf: (symbolId: number) => FunctionLocation | undefined;
  readonly structIndexOf: (
    structId: number,
  ) => { moduleIndex: number; structIndex: number } | undefined;
  readonly enumIndexOf: (enumId: number) => { moduleIndex: number; enumIndex: number } | undefined;
  readonly maxInstructions: number;
}

export class CompileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'CompileError';
  }
}

class FunctionCompiler {
  private readonly code: number[] = [];
  private readonly sourceMap: SourceMapEntry[] = [];
  private readonly labels = new Map<string, number>();
  private readonly pendingJumps: { readonly operandIndex: number; readonly label: string }[] = [];
  private readonly loops: { readonly start: string; readonly end: string }[] = [];
  private labelCounter = 0;
  private tempCount = 0;
  private instructionIndex = 0;

  constructor(
    private readonly fn: IrFunction,
    private readonly context: FunctionContext,
  ) {}

  compile(): FunctionPrototype {
    this.emitBlock(this.fn.body);
    if (this.code.length === 0 || !this.endsWithTerminator()) {
      this.emit(Op.ReturnUnit);
    }
    this.patchJumps();
    const localCount = this.fn.locals.length + this.tempCount;
    // The required stack depth is measured, not guessed: validation recomputes it and compares.
    const analysis = analyzeStack(this.code);
    if (analysis.problem !== undefined) {
      throw new CompileError(
        `function '${this.fn.name}' produced invalid bytecode: ${analysis.problem}`,
      );
    }
    return {
      name: this.fn.name,
      symbolId: this.fn.symbolId,
      parameterCount: this.fn.parameters.length + (this.fn.isMethod ? 1 : 0),
      localCount,
      maxStack: Math.max(analysis.maxDepth, 1),
      isMethod: this.fn.isMethod,
      code: this.code,
      sourceMap: this.sourceMap,
    };
  }

  private endsWithTerminator(): boolean {
    const last = this.code[this.code.length - 1];
    return (
      last === Op.Return ||
      last === Op.ReturnUnit ||
      last === Op.Halt ||
      last === Op.Jump ||
      last === Op.Throw
    );
  }

  private emit(op: Op, operands: readonly number[] = []): number {
    if (this.code.length > this.context.maxInstructions) {
      throw new CompileError(
        `function '${this.fn.name}' exceeds ${this.context.maxInstructions} instructions`,
      );
    }
    this.code.push(...encodeInstruction(op, operands));
    this.instructionIndex += 1;
    return this.code.length - 1;
  }

  /** Record that the next instruction emitted comes from this source position. */
  private recordSource(position: {
    readonly line: number;
    readonly column: number;
    readonly offset: number;
  }): void {
    this.sourceMap.push({
      instruction: this.instructionIndex,
      line: position.line,
      column: position.column,
      offset: position.offset,
    });
  }

  private emitAt(
    op: Op,
    span: { readonly line: number; readonly column: number; readonly offset: number },
  ): number {
    this.recordSource(span);
    return this.emit(op);
  }

  private newLabel(): string {
    this.labelCounter += 1;
    return `L${this.labelCounter}`;
  }

  private bind(label: string): void {
    this.labels.set(label, this.instructionIndex);
  }

  private emitJump(op: Op, label: string): void {
    this.emit(op, [0]);
    this.pendingJumps.push({ operandIndex: this.code.length - 1, label });
  }

  private patchJumps(): void {
    for (const jump of this.pendingJumps) {
      const target = this.labels.get(jump.label);
      if (target === undefined)
        throw new CompileError(`unbound label ${jump.label} in '${this.fn.name}'`);
      this.code[jump.operandIndex] = target;
    }
    this.pendingJumps.length = 0;
  }

  private allocTemp(): number {
    const slot = this.fn.locals.length + this.tempCount;
    this.tempCount += 1;
    return slot;
  }

  private emitBlock(block: IrBlock): void {
    for (const statement of block.statements) this.emitStatement(statement);
  }

  private emitStatement(statement: IrStatement): void {
    switch (statement.kind) {
      case 'Let':
        if (statement.initializer !== undefined) {
          this.emitExpression(statement.initializer);
          this.recordSource(statement.span.start);
          this.emit(Op.StoreLocal, [statement.slot]);
        }
        return;
      case 'Assign':
        this.emitAssign(statement);
        return;
      case 'Emit':
        this.emitExpression(statement.expression);
        this.emitAt(Op.Pop, statement.span.start);
        return;
      case 'Block':
        this.emitBlock({ statements: statement.statements, span: statement.span });
        return;
      case 'If': {
        const elseLabel = this.newLabel();
        const endLabel = this.newLabel();
        this.emitExpression(statement.condition);
        this.emitJump(Op.JumpIfFalse, elseLabel);
        this.emitBlock(statement.thenBlock);
        if (statement.elseBlock !== undefined) {
          this.emitJump(Op.Jump, endLabel);
          this.bind(elseLabel);
          this.emitBlock(statement.elseBlock);
          this.bind(endLabel);
        } else {
          this.bind(elseLabel);
        }
        return;
      }
      case 'While': {
        const start = this.newLabel();
        const end = this.newLabel();
        this.bind(start);
        this.emitExpression(statement.condition);
        this.emitJump(Op.JumpIfFalse, end);
        this.loops.push({ start, end });
        this.emitBlock(statement.body);
        this.loops.pop();
        this.emitJump(Op.Jump, start);
        this.bind(end);
        return;
      }
      case 'For': {
        const start = this.newLabel();
        const end = this.newLabel();
        this.emitExpression(statement.iterable);
        this.emit(Op.IterInit, [statement.iteratorSlot]);
        this.bind(start);
        this.emit(Op.IterNext, [statement.iteratorSlot, 0]);
        this.pendingJumps.push({ operandIndex: this.code.length - 1, label: end });
        this.emit(Op.StoreLocal, [statement.bindingSlot]);
        this.loops.push({ start, end });
        this.emitBlock(statement.body);
        this.loops.pop();
        this.emitJump(Op.Jump, start);
        this.bind(end);
        return;
      }
      case 'Return':
        if (statement.value === undefined) {
          this.emitAt(Op.ReturnUnit, statement.span.start);
        } else {
          this.emitExpression(statement.value);
          this.emitAt(Op.Return, statement.span.start);
        }
        return;
      case 'Throw':
        this.emitExpression(statement.value);
        this.emitAt(Op.Throw, statement.span.start);
        return;
      case 'Try': {
        const catchLabel = this.newLabel();
        const endLabel = this.newLabel();
        this.emitJump(Op.TryBegin, catchLabel);
        this.emitBlock(statement.body);
        this.emit(Op.TryEnd);
        this.emitJump(Op.Jump, endLabel);
        this.bind(catchLabel);
        if (statement.catchSlot !== undefined) this.emit(Op.StoreLocal, [statement.catchSlot]);
        this.emitBlock(statement.catchBody);
        this.bind(endLabel);
        return;
      }
      case 'Break': {
        const loop = this.loops[this.loops.length - 1];
        if (loop === undefined)
          throw new CompileError("'break' outside a loop reached the compiler");
        this.emitJump(Op.Jump, loop.end);
        return;
      }
      case 'Continue': {
        const loop = this.loops[this.loops.length - 1];
        if (loop === undefined)
          throw new CompileError("'continue' outside a loop reached the compiler");
        this.emitJump(Op.Jump, loop.start);
        return;
      }
      default:
        throw new CompileError('unknown IR statement reached the compiler');
    }
  }

  private emitAssign(statement: IrStatement & { kind: 'Assign' }): void {
    const place: IrPlace = statement.place;
    const operator = statement.operator;
    switch (place.kind) {
      case 'LocalPlace':
        if (operator === undefined) {
          this.emitExpression(statement.value);
          this.emit(Op.StoreLocal, [place.slot]);
        } else {
          this.emit(Op.LoadLocal, [place.slot]);
          this.emitExpression(statement.value);
          this.emit(BINARY_OPS[operator] ?? Op.Nop);
          this.emit(Op.StoreLocal, [place.slot]);
        }
        return;
      case 'FieldPlace':
        this.emitExpression(place.object);
        if (operator === undefined) {
          this.emitExpression(statement.value);
        } else {
          this.emit(Op.Dup);
          this.emit(Op.GetField, [place.fieldIndex]);
          this.emitExpression(statement.value);
          this.emit(BINARY_OPS[operator] ?? Op.Nop);
        }
        this.emit(Op.SetField, [place.fieldIndex]);
        return;
      case 'IndexPlace': {
        if (operator === undefined) {
          this.emitExpression(place.object);
          this.emitExpression(place.index);
          this.emitExpression(statement.value);
          this.emit(Op.IndexSet);
          return;
        }
        const objectSlot = this.allocTemp();
        const indexSlot = this.allocTemp();
        const valueSlot = this.allocTemp();
        this.emitExpression(place.object);
        this.emit(Op.StoreLocal, [objectSlot]);
        this.emitExpression(place.index);
        this.emit(Op.StoreLocal, [indexSlot]);
        this.emit(Op.LoadLocal, [objectSlot]);
        this.emit(Op.LoadLocal, [indexSlot]);
        this.emit(Op.IndexGet);
        this.emitExpression(statement.value);
        this.emit(BINARY_OPS[operator] ?? Op.Nop);
        this.emit(Op.StoreLocal, [valueSlot]);
        this.emit(Op.LoadLocal, [objectSlot]);
        this.emit(Op.LoadLocal, [indexSlot]);
        this.emit(Op.LoadLocal, [valueSlot]);
        this.emit(Op.IndexSet);
        return;
      }
      default:
        throw new CompileError('unknown assignment place reached the compiler');
    }
  }

  private emitExpression(expression: IrExpression): void {
    switch (expression.kind) {
      case 'Constant':
        this.emitConstantValue(expression.value);
        return;
      case 'Local':
        this.emit(Op.LoadLocal, [expression.slot]);
        return;
      case 'Self':
        this.emit(Op.LoadLocal, [0]);
        return;
      case 'FunctionRef':
        this.emit(Op.LoadConst, [this.functionConstant(expression.symbolId, expression.name)]);
        return;
      case 'Binary': {
        if (expression.operator === 'And' || expression.operator === 'Or') {
          const end = this.newLabel();
          this.emitExpression(expression.left);
          this.emit(Op.Dup);
          this.emitJump(expression.operator === 'And' ? Op.JumpIfFalse : Op.JumpIfTrue, end);
          this.emit(Op.Pop);
          this.emitExpression(expression.right);
          this.bind(end);
          return;
        }
        this.emitExpression(expression.left);
        this.emitExpression(expression.right);
        this.emit(Op[expression.operator]);
        return;
      }
      case 'Unary':
        this.emitExpression(expression.operand);
        this.emit(expression.operator === 'Neg' ? Op.Neg : Op.Not);
        return;
      case 'Call': {
        if (expression.calleeSymbolId !== undefined) {
          const constantIndex = this.functionConstant(expression.calleeSymbolId, 'call');
          for (const argument of expression.arguments) this.emitExpression(argument);
          this.emit(Op.Call, [constantIndex, expression.arguments.length]);
          return;
        }
        this.emitExpression(expression.callee);
        for (const argument of expression.arguments) this.emitExpression(argument);
        this.emit(Op.CallValue, [expression.arguments.length]);
        return;
      }
      case 'BuiltinCall': {
        if (expression.receiver !== undefined) this.emitExpression(expression.receiver);
        for (const argument of expression.arguments) this.emitExpression(argument);
        const count = expression.arguments.length + (expression.receiver === undefined ? 0 : 1);
        const constantIndex = this.context.intern({ kind: 'Builtin', name: expression.builtin });
        this.emit(Op.CallBuiltin, [constantIndex, count]);
        return;
      }
      case 'Member':
        this.emitExpression(expression.object);
        this.emit(Op.GetField, [expression.fieldIndex]);
        return;
      case 'Index':
        this.emitExpression(expression.object);
        this.emitExpression(expression.index);
        this.emit(Op.IndexGet);
        return;
      case 'List':
        for (const element of expression.elements) this.emitExpression(element);
        this.emit(Op.NewList, [expression.elements.length]);
        return;
      case 'Map':
        for (const [key, value] of expression.entries) {
          this.emitExpression(key);
          this.emitExpression(value);
        }
        this.emit(Op.NewMap, [expression.entries.length]);
        return;
      case 'Struct': {
        for (const value of expression.values) this.emitExpression(value);
        const constantIndex = this.structConstant(expression.structId, expression.structName);
        this.emit(Op.NewStruct, [constantIndex, expression.values.length]);
        return;
      }
      case 'EnumMember': {
        const constantIndex = this.enumConstant(
          expression.enumId,
          expression.memberIndex,
          expression.enumName,
        );
        this.emit(Op.LoadEnum, [constantIndex]);
        return;
      }
      case 'Convert':
        this.emitExpression(expression.operand);
        this.emit(Op.Convert, [
          expression.target === 'Int' ? 0 : expression.target === 'Float' ? 1 : 2,
        ]);
        return;
      case 'Range':
        this.emitExpression(expression.start);
        this.emitExpression(expression.end);
        this.emit(Op.MakeRange, [expression.inclusive ? 1 : 0]);
        return;
      default:
        throw new CompileError('unknown IR expression reached the compiler');
    }
  }

  private emitConstantValue(value: IrConstantValue): void {
    switch (value.kind) {
      case 'Int':
        this.emit(Op.LoadConst, [
          this.context.intern({ kind: 'Int', value: value.value.toString() }),
        ]);
        return;
      case 'Float':
        this.emit(Op.LoadConst, [this.context.intern({ kind: 'Float', value: value.value })]);
        return;
      case 'String':
        this.emit(Op.LoadConst, [this.context.intern({ kind: 'String', value: value.value })]);
        return;
      case 'Bool':
        this.emit(Op.LoadConst, [this.context.intern({ kind: 'Bool', value: value.value })]);
        return;
      case 'Nil':
        this.emit(Op.LoadConst, [this.context.intern({ kind: 'Nil' })]);
        return;
      case 'List':
        for (const item of value.items) this.emitConstantValue(item);
        this.emit(Op.NewList, [value.items.length]);
        return;
      case 'Map':
        for (const [key, item] of value.entries) {
          this.emitConstantValue(key);
          this.emitConstantValue(item);
        }
        this.emit(Op.NewMap, [value.entries.length]);
        return;
      case 'Struct': {
        for (const [, item] of value.fields) this.emitConstantValue(item);
        this.emit(Op.NewStruct, [
          this.structConstant(value.structId, '<const>'),
          value.fields.length,
        ]);
        return;
      }
    }
  }

  private functionConstant(symbolId: number, name: string): number {
    const location = this.context.locationOf(symbolId);
    if (location === undefined)
      throw new CompileError(`no compiled function for '${name}' (symbol ${symbolId})`);
    return this.context.intern({
      kind: 'Function',
      moduleIndex: location.moduleIndex,
      functionIndex: location.functionIndex,
    });
  }

  private structConstant(structId: number, name: string): number {
    const location = this.context.structIndexOf(structId);
    if (location === undefined)
      throw new CompileError(`no compiled struct for '${name}' (symbol ${structId})`);
    return this.context.intern({
      kind: 'Struct',
      moduleIndex: location.moduleIndex,
      structIndex: location.structIndex,
    });
  }

  private enumConstant(enumId: number, memberIndex: number, name: string): number {
    const location = this.context.enumIndexOf(enumId);
    if (location === undefined)
      throw new CompileError(`no compiled enum for '${name}' (symbol ${enumId})`);
    return this.context.intern({
      kind: 'EnumMember',
      moduleIndex: location.moduleIndex,
      enumIndex: location.enumIndex,
      memberIndex,
    });
  }
}

/** Binary operator to opcode. Logical and/or never reach here: they become jumps. */
const BINARY_OPS: Readonly<Record<string, Op | undefined>> = {
  Add: Op.Add,
  Sub: Op.Sub,
  Mul: Op.Mul,
  Div: Op.Div,
  Mod: Op.Mod,
  Eq: Op.Eq,
  Ne: Op.Ne,
  Lt: Op.Lt,
  Le: Op.Le,
  Gt: Op.Gt,
  Ge: Op.Ge,
};
