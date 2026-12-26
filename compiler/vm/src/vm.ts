/**
 * The VScript virtual machine.
 *
 * Architecture (ADR 0017): one frame per call with its own operand stack and slot array, a decoded
 * instruction list per function so jump operands are already instruction indices, and a host object
 * that owns output and allocation accounting. Nothing here evaluates host code: dispatch is a
 * switch over a fixed opcode set, and a program can only reach the built-ins in STDLIB.md.
 */

import {
  DecodeError,
  Op,
  decode,
  validateProgram,
  type BytecodeModule,
  type BytecodeProgram,
  type Constant,
  type DecodedInstruction,
  type FunctionPrototype,
} from '@vscript/bytecode';
import { DiagnosticCode } from '@vscript/lexer';

import { lookupBuiltin, type BuiltinHost } from './builtins.js';
import { RuntimeFault, VmThrow, type RuntimeLocation } from './errors.js';
import {
  I64_MAX,
  I64_MIN,
  NIL,
  UNIT,
  boolValue,
  display,
  equals,
  floatValue,
  functionValue,
  intValue,
  listValue,
  mapKey,
  mapValue,
  rangeValue,
  stringValue,
  structValue,
  enumValue,
  typeName,
  type Value,
} from './values.js';

export interface ExecutionOptions {
  readonly maxSteps?: number;
  readonly maxCallDepth?: number;
  readonly maxAllocations?: number;
  readonly entryModule?: number;
  readonly entryFunction?: string;
  readonly onOutput?: (text: string) => void;
  readonly onErrorOutput?: (text: string) => void;
}

export interface RuntimeFailure {
  readonly code: string;
  readonly message: string;
  readonly location: RuntimeLocation | undefined;
}

export interface ExecutionResult {
  /** 'returned' finished normally, 'threw' ended on an uncaught VScript error, 'faulted' stopped. */
  readonly status: 'returned' | 'threw' | 'faulted';
  readonly value: Value | undefined;
  readonly thrown: Value | undefined;
  readonly output: readonly string[];
  readonly errorOutput: readonly string[];
  readonly failure: RuntimeFailure | undefined;
  readonly steps: number;
  readonly callDepth: number;
  readonly allocations: number;
}

const DEFAULT_MAX_STEPS = 5_000_000;
const DEFAULT_MAX_CALL_DEPTH = 512;
const DEFAULT_MAX_ALLOCATIONS = 1_000_000;

interface Handler {
  readonly target: number;
  readonly stackDepth: number;
}

interface Frame {
  readonly moduleIndex: number;
  readonly module: BytecodeModule;
  readonly prototype: FunctionPrototype;
  readonly instructions: readonly DecodedInstruction[];
  readonly locals: Value[];
  readonly stack: Value[];
  readonly handlers: Handler[];
  ip: number;
}

function fault(code: string, message: string): never {
  throw new RuntimeFault(code, message);
}

export function execute(program: BytecodeProgram, options: ExecutionOptions = {}): ExecutionResult {
  return new Vm(program, options).run();
}

class Vm implements BuiltinHost {
  readonly output: string[] = [];
  readonly errorOutput: string[] = [];
  private steps = 0;
  private allocations = 0;
  private callDepth = 0;
  private deepestCall = 0;
  private readonly decoded = new Map<FunctionPrototype, readonly DecodedInstruction[]>();
  private readonly locations = new Map<
    FunctionPrototype,
    readonly (RuntimeLocation | undefined)[]
  >();

  private readonly maxSteps: number;
  private readonly maxCallDepth: number;
  private readonly maxAllocations: number;

  constructor(
    private readonly program: BytecodeProgram,
    private readonly options: ExecutionOptions,
  ) {
    this.maxSteps = options.maxSteps ?? DEFAULT_MAX_STEPS;
    this.maxCallDepth = options.maxCallDepth ?? DEFAULT_MAX_CALL_DEPTH;
    this.maxAllocations = options.maxAllocations ?? DEFAULT_MAX_ALLOCATIONS;
  }

  write(text: string): void {
    this.output.push(text);
    this.options.onOutput?.(text);
  }

  writeError(text: string): void {
    this.errorOutput.push(text);
    this.options.onErrorOutput?.(text);
  }

  allocate(count = 1): void {
    this.allocations += count;
    if (this.allocations > this.maxAllocations) {
      fault(DiagnosticCode.AllocationLimit, `allocation limit of ${this.maxAllocations} exceeded`);
    }
  }

  run(): ExecutionResult {
    // Never execute bytecode that has not been validated.
    const validation = validateProgram(this.program);
    if (!validation.ok) {
      const first = validation.diagnostics[0];
      return this.result('faulted', {
        failure: {
          code: first?.code ?? DiagnosticCode.InvalidBytecode,
          message: first?.message ?? 'bytecode failed validation',
          location: undefined,
        },
      });
    }

    const moduleIndex = this.options.entryModule ?? this.program.entryModule ?? 0;
    const module = this.program.modules[moduleIndex];
    if (module === undefined) {
      return this.result('faulted', {
        failure: {
          code: DiagnosticCode.InvalidBytecode,
          message: `no module ${moduleIndex}`,
          location: undefined,
        },
      });
    }
    const name = this.options.entryFunction ?? 'main';
    const entryIndex = module.entry ?? module.functions.findIndex((fn) => fn.name === name);
    if (entryIndex < 0 || module.functions[entryIndex] === undefined) {
      return this.result('faulted', {
        failure: {
          code: DiagnosticCode.NoEntryPoint,
          message: `module '${module.moduleId}' has no function '${name}' to run`,
          location: undefined,
        },
      });
    }

    try {
      const value = this.call(moduleIndex, entryIndex, []);
      return this.result('returned', { value });
    } catch (error) {
      if (error instanceof VmThrow) {
        return this.result('threw', { thrown: error.value, location: error.location });
      }
      if (error instanceof RuntimeFault) {
        return this.result('faulted', {
          failure: { code: error.code, message: error.message, location: error.location },
        });
      }
      if (error instanceof DecodeError) {
        return this.result('faulted', {
          failure: {
            code: DiagnosticCode.InvalidBytecode,
            message: error.message,
            location: undefined,
          },
        });
      }
      const message = error instanceof Error ? error.message : String(error);
      return this.result('faulted', {
        failure: { code: DiagnosticCode.InternalCompilerError, message, location: undefined },
      });
    }
  }

  private result(
    status: ExecutionResult['status'],
    extra: {
      readonly value?: Value | undefined;
      readonly thrown?: Value | undefined;
      readonly failure?: RuntimeFailure | undefined;
      readonly location?: RuntimeLocation | undefined;
    },
  ): ExecutionResult {
    const failure = extra.failure;
    return {
      status,
      value: extra.value,
      thrown: extra.thrown,
      output: this.output,
      errorOutput: this.errorOutput,
      failure,
      steps: this.steps,
      callDepth: this.deepestCall,
      allocations: this.allocations,
    };
  }

  private instructionsFor(prototype: FunctionPrototype): readonly DecodedInstruction[] {
    const cached = this.decoded.get(prototype);
    if (cached !== undefined) return cached;
    const decoded = decode(prototype.code);
    this.decoded.set(prototype, decoded);
    return decoded;
  }

  /** Nearest source position at or before an instruction index. */
  private locationAt(
    prototype: FunctionPrototype,
    instruction: number,
  ): RuntimeLocation | undefined {
    let table = this.locations.get(prototype);
    if (table === undefined) {
      const count = this.instructionsFor(prototype).length;
      const built = new Array<RuntimeLocation | undefined>(count);
      let current: RuntimeLocation | undefined;
      const byInstruction = new Map<number, RuntimeLocation>();
      for (const entry of prototype.sourceMap) {
        byInstruction.set(entry.instruction, {
          line: entry.line,
          column: entry.column,
          offset: entry.offset,
        });
      }
      for (let index = 0; index < count; index += 1) {
        const found = byInstruction.get(index);
        if (found !== undefined) current = found;
        built[index] = current;
      }
      this.locations.set(prototype, built);
      table = built;
    }
    return table[instruction];
  }

  private locationOf(frame: Frame): RuntimeLocation | undefined {
    return this.locationAt(frame.prototype, frame.ip);
  }

  private tick(frame: Frame): void {
    this.steps += 1;
    if (this.steps > this.maxSteps) {
      throw new RuntimeFault(
        DiagnosticCode.ResourceLimit,
        `instruction limit of ${this.maxSteps} exceeded`,
        this.locationOf(frame),
      );
    }
  }

  private pop(frame: Frame): Value {
    const value = frame.stack.pop();
    if (value === undefined) {
      fault(DiagnosticCode.InvalidBytecode, 'operand stack underflow');
    }
    return value;
  }

  private popInt(frame: Frame, what: string): bigint {
    const value = this.pop(frame);
    if (value.kind !== 'int') {
      fault(DiagnosticCode.InvalidBytecode, `${what} expects an Int, received ${typeName(value)}`);
    }
    return value.value;
  }

  private popBool(frame: Frame, what: string): boolean {
    const value = this.pop(frame);
    if (value.kind !== 'bool') {
      fault(DiagnosticCode.InvalidBytecode, `${what} expects a Bool, received ${typeName(value)}`);
    }
    return value.value;
  }

  private constant(module: BytecodeModule, index: number, frame: Frame): Constant {
    const value = module.constants[index];
    if (value === undefined) {
      throw new RuntimeFault(
        DiagnosticCode.InvalidBytecode,
        `constant ${index} does not exist`,
        this.locationOf(frame),
      );
    }
    return value;
  }

  private call(moduleIndex: number, functionIndex: number, args: readonly Value[]): Value {
    const module = this.program.modules[moduleIndex];
    if (module === undefined)
      fault(DiagnosticCode.InvalidBytecode, `module ${moduleIndex} does not exist`);
    const prototype = module.functions[functionIndex];
    if (prototype === undefined) {
      fault(
        DiagnosticCode.InvalidBytecode,
        `function ${functionIndex} does not exist in module ${moduleIndex}`,
      );
    }
    if (args.length !== prototype.parameterCount) {
      fault(
        DiagnosticCode.InvalidBytecode,
        `'${prototype.name}' expects ${prototype.parameterCount} arguments, received ${args.length}`,
      );
    }

    this.callDepth += 1;
    this.deepestCall = Math.max(this.deepestCall, this.callDepth);
    if (this.callDepth > this.maxCallDepth) {
      this.callDepth -= 1;
      fault(DiagnosticCode.ResourceLimit, `call depth limit of ${this.maxCallDepth} exceeded`);
    }

    const locals = new Array<Value>(prototype.localCount).fill(NIL);
    for (let index = 0; index < args.length; index += 1) {
      locals[index] = args[index] ?? NIL;
    }
    const frame: Frame = {
      moduleIndex,
      module,
      prototype,
      instructions: this.instructionsFor(prototype),
      locals,
      stack: [],
      handlers: [],
      ip: 0,
    };

    try {
      return this.runFrame(frame);
    } finally {
      this.callDepth -= 1;
    }
  }

  private runFrame(frame: Frame): Value {
    const { instructions, module, prototype } = frame;

    for (;;) {
      const instruction = instructions[frame.ip];
      if (instruction === undefined) {
        throw new RuntimeFault(
          DiagnosticCode.InvalidBytecode,
          `'${prototype.name}' ran past its last instruction`,
          this.locationAt(prototype, instructions.length - 1),
        );
      }
      this.tick(frame);
      const [a = 0, b = 0] = instruction.operands;

      try {
        switch (instruction.op) {
          case Op.Nop:
            break;

          case Op.LoadConst: {
            const constant = this.constant(module, a, frame);
            frame.stack.push(this.valueOfConstant(constant, frame));
            break;
          }

          case Op.LoadLocal: {
            const value = frame.locals[a];
            if (value === undefined) {
              throw new RuntimeFault(
                DiagnosticCode.InvalidBytecode,
                `local ${a} does not exist`,
                this.locationOf(frame),
              );
            }
            frame.stack.push(value);
            break;
          }

          case Op.StoreLocal: {
            const value = this.pop(frame);
            if (a < 0 || a >= frame.locals.length) {
              throw new RuntimeFault(
                DiagnosticCode.InvalidBytecode,
                `local ${a} does not exist`,
                this.locationOf(frame),
              );
            }
            frame.locals[a] = value;
            break;
          }

          case Op.Pop:
            this.pop(frame);
            break;

          case Op.Dup: {
            const value = frame.stack[frame.stack.length - 1];
            if (value === undefined)
              fault(DiagnosticCode.InvalidBytecode, 'operand stack underflow');
            frame.stack.push(value);
            break;
          }

          case Op.Add:
          case Op.Sub:
          case Op.Mul:
          case Op.Div:
          case Op.Mod: {
            const right = this.pop(frame);
            const left = this.pop(frame);
            frame.stack.push(this.arithmetic(instruction.op, left, right, frame));
            break;
          }

          case Op.Neg: {
            const value = this.pop(frame);
            if (value.kind === 'int') {
              if (value.value === I64_MIN) {
                throw new RuntimeFault(
                  DiagnosticCode.IntegerOverflow,
                  'negation overflowed Int',
                  this.locationOf(frame),
                );
              }
              frame.stack.push(intValue(-value.value));
            } else if (value.kind === 'float') {
              frame.stack.push(floatValue(-value.value));
            } else {
              fault(DiagnosticCode.InvalidBytecode, `cannot negate ${typeName(value)}`);
            }
            break;
          }

          case Op.Not: {
            const value = this.pop(frame);
            if (value.kind !== 'bool')
              fault(DiagnosticCode.InvalidBytecode, `cannot apply '!' to ${typeName(value)}`);
            frame.stack.push(boolValue(!value.value));
            break;
          }

          case Op.Eq:
          case Op.Ne: {
            const right = this.pop(frame);
            const left = this.pop(frame);
            const equal = equals(left, right);
            frame.stack.push(boolValue(instruction.op === Op.Eq ? equal : !equal));
            break;
          }

          case Op.Lt:
          case Op.Le:
          case Op.Gt:
          case Op.Ge: {
            const right = this.pop(frame);
            const left = this.pop(frame);
            frame.stack.push(boolValue(this.compare(instruction.op, left, right)));
            break;
          }

          case Op.Jump:
            frame.ip = a;
            continue;

          case Op.JumpIfFalse:
            // Jump when the condition is false; fall through when it is true.
            if (this.popBool(frame, 'jump')) break;
            frame.ip = a;
            continue;

          case Op.JumpIfTrue:
            if (this.popBool(frame, 'jump')) {
              frame.ip = a;
              continue;
            }
            break;

          case Op.JumpIfNil: {
            const value = this.pop(frame);
            if (value.kind === 'nil') {
              frame.ip = a;
              continue;
            }
            break;
          }

          case Op.JumpIfNotNil: {
            const value = this.pop(frame);
            if (value.kind !== 'nil') {
              frame.ip = a;
              continue;
            }
            break;
          }

          case Op.Call: {
            const constant = this.constant(module, a, frame);
            if (constant.kind !== 'Function') {
              throw new RuntimeFault(
                DiagnosticCode.InvalidBytecode,
                `constant ${a} is not a function reference`,
                this.locationOf(frame),
              );
            }
            const args = this.popArguments(frame, b);
            frame.stack.push(this.call(constant.moduleIndex, constant.functionIndex, args));
            break;
          }

          case Op.CallValue: {
            const args = this.popArguments(frame, a);
            const callee = this.pop(frame);
            if (callee.kind !== 'function') {
              throw new RuntimeFault(
                DiagnosticCode.InvalidBytecode,
                `cannot call ${typeName(callee)}`,
                this.locationOf(frame),
              );
            }
            frame.stack.push(this.call(callee.moduleIndex, callee.functionIndex, args));
            break;
          }

          case Op.CallBuiltin: {
            const constant = this.constant(module, a, frame);
            if (constant.kind !== 'Builtin') {
              throw new RuntimeFault(
                DiagnosticCode.InvalidBytecode,
                `constant ${a} is not a built-in reference`,
                this.locationOf(frame),
              );
            }
            const builtin = lookupBuiltin(constant.name);
            if (builtin === undefined) {
              throw new RuntimeFault(
                DiagnosticCode.InvalidBytecode,
                `built-in '${constant.name}' is not implemented`,
                this.locationOf(frame),
              );
            }
            const args = this.popArguments(frame, b);
            frame.stack.push(builtin(args, this));
            break;
          }

          case Op.Return:
            return this.pop(frame);

          case Op.ReturnUnit:
            return UNIT;

          case Op.NewList: {
            const items = this.popArguments(frame, a);
            this.allocate();
            frame.stack.push(listValue([...items]));
            break;
          }

          case Op.NewMap: {
            const pairs = a;
            const values = this.popArguments(frame, pairs * 2);
            const map = mapValue();
            if (map.kind !== 'map') break;
            for (let index = 0; index < values.length; index += 2) {
              const key = values[index] ?? NIL;
              map.entries.set(mapKey(key), { key, value: values[index + 1] ?? NIL });
            }
            this.allocate();
            frame.stack.push(map);
            break;
          }

          case Op.NewStruct: {
            const constant = this.constant(module, a, frame);
            if (constant.kind !== 'Struct') {
              throw new RuntimeFault(
                DiagnosticCode.InvalidBytecode,
                `constant ${a} is not a struct reference`,
                this.locationOf(frame),
              );
            }
            const target =
              this.program.modules[constant.moduleIndex]?.structs[constant.structIndex];
            if (target === undefined) {
              throw new RuntimeFault(
                DiagnosticCode.InvalidBytecode,
                `struct ${constant.structIndex} does not exist in module ${constant.moduleIndex}`,
                this.locationOf(frame),
              );
            }
            const fields = this.popArguments(frame, b);
            this.allocate();
            frame.stack.push(structValue(target.symbolId, target.name, [...fields]));
            break;
          }

          case Op.GetField: {
            const object = this.pop(frame);
            if (object.kind === 'struct') {
              const field = object.fields[a];
              if (field === undefined) {
                throw new RuntimeFault(
                  DiagnosticCode.InvalidBytecode,
                  `'${object.name}' has no field ${a}`,
                  this.locationOf(frame),
                );
              }
              frame.stack.push(field);
            } else if (object.kind === 'mapEntry') {
              frame.stack.push(a === 0 ? object.entry.key : object.entry.value);
            } else {
              fault(DiagnosticCode.InvalidBytecode, `cannot read a field of ${typeName(object)}`);
            }
            break;
          }

          case Op.SetField: {
            const value = this.pop(frame);
            const object = this.pop(frame);
            if (object.kind !== 'struct') {
              fault(DiagnosticCode.InvalidBytecode, `cannot write a field of ${typeName(object)}`);
            }
            if (a < 0 || a >= object.fields.length) {
              throw new RuntimeFault(
                DiagnosticCode.InvalidBytecode,
                `'${object.name}' has no field ${a}`,
                this.locationOf(frame),
              );
            }
            object.fields[a] = value;
            break;
          }

          case Op.IndexGet: {
            const index = this.pop(frame);
            const object = this.pop(frame);
            frame.stack.push(this.indexGet(object, index, frame));
            break;
          }

          case Op.IndexSet: {
            const value = this.pop(frame);
            const index = this.pop(frame);
            const object = this.pop(frame);
            this.indexSet(object, index, value, frame);
            break;
          }

          case Op.LoadEnum: {
            const constant = this.constant(module, a, frame);
            if (constant.kind !== 'EnumMember') {
              throw new RuntimeFault(
                DiagnosticCode.InvalidBytecode,
                `constant ${a} is not an enum member`,
                this.locationOf(frame),
              );
            }
            const descriptor =
              this.program.modules[constant.moduleIndex]?.enums[constant.enumIndex];
            const name = descriptor?.members[constant.memberIndex];
            if (descriptor === undefined || name === undefined) {
              throw new RuntimeFault(
                DiagnosticCode.InvalidBytecode,
                `enum member ${constant.memberIndex} does not exist`,
                this.locationOf(frame),
              );
            }
            frame.stack.push(enumValue(descriptor.symbolId, name, constant.memberIndex));
            break;
          }

          case Op.MakeRange: {
            const end = this.popInt(frame, 'range');
            const start = this.popInt(frame, 'range');
            this.allocate();
            frame.stack.push(rangeValue(start, end, a === 1));
            break;
          }

          case Op.Convert: {
            const value = this.pop(frame);
            frame.stack.push(this.convert(a, value, frame));
            break;
          }

          case Op.Throw: {
            const value = this.pop(frame);
            throw new VmThrow(value, this.locationOf(frame));
          }

          case Op.TryBegin:
            frame.handlers.push({ target: a, stackDepth: frame.stack.length });
            break;

          case Op.TryEnd:
            frame.handlers.pop();
            break;

          case Op.IterInit: {
            const source = this.pop(frame);
            this.allocate();
            const iterator: Value = {
              kind: 'iterator',
              source,
              index: 0,
              version: 'version' in source ? (source.version as number) : 0,
              current: source.kind === 'range' ? source.start : 0n,
            };
            frame.locals[a] = iterator;
            break;
          }

          case Op.IterNext: {
            const iterator = frame.locals[a];
            if (iterator === undefined || iterator.kind !== 'iterator') {
              throw new RuntimeFault(
                DiagnosticCode.InvalidBytecode,
                `local ${a} does not hold an iterator`,
                this.locationOf(frame),
              );
            }
            const next = this.iterate(iterator, frame);
            if (next === undefined) {
              frame.ip = b;
              continue;
            }
            frame.locals[a] = next.iterator;
            frame.stack.push(next.value);
            break;
          }

          case Op.Halt:
            return UNIT;

          default: {
            const exhaustive: never = instruction.op;
            throw new RuntimeFault(
              DiagnosticCode.InvalidBytecode,
              `opcode ${String(exhaustive)} is not implemented`,
              this.locationOf(frame),
            );
          }
        }
      } catch (error) {
        if (error instanceof VmThrow) {
          const handler = frame.handlers.pop();
          if (handler !== undefined) {
            frame.stack.length = handler.stackDepth;
            frame.stack.push(error.value);
            frame.ip = handler.target;
            continue;
          }
        }
        throw error;
      }

      frame.ip += 1;
    }
  }

  private popArguments(frame: Frame, count: number): Value[] {
    if (count < 0 || count > frame.stack.length) {
      fault(DiagnosticCode.InvalidBytecode, `cannot pop ${count} arguments from the operand stack`);
    }
    return frame.stack.splice(frame.stack.length - count, count);
  }

  private valueOfConstant(constant: Constant, frame: Frame): Value {
    switch (constant.kind) {
      case 'Int':
        return intValue(BigInt(constant.value));
      case 'Float':
        return floatValue(constant.value);
      case 'String':
        return stringValue(constant.value);
      case 'Bool':
        return boolValue(constant.value);
      case 'Nil':
        return NIL;
      case 'Function':
        return functionValue(constant.moduleIndex, constant.functionIndex);
      case 'Builtin':
        return stringValue(constant.name);
      case 'Struct':
      case 'EnumMember':
        throw new RuntimeFault(
          DiagnosticCode.InvalidBytecode,
          `constant of kind ${constant.kind} cannot be loaded as a value`,
          this.locationOf(frame),
        );
    }
  }

  private arithmetic(op: Op, left: Value, right: Value, frame: Frame): Value {
    if (left.kind === 'int' && right.kind === 'int') {
      const a = left.value;
      const b = right.value;
      switch (op) {
        case Op.Add:
          return intValue(this.checkRange(a + b, 'addition'));
        case Op.Sub:
          return intValue(this.checkRange(a - b, 'subtraction'));
        case Op.Mul:
          return intValue(this.checkRange(a * b, 'multiplication'));
        case Op.Div:
          if (b === 0n) {
            throw new RuntimeFault(
              DiagnosticCode.DivisionByZero,
              'division by zero',
              this.locationOf(frame),
            );
          }
          if (a === I64_MIN && b === -1n) {
            throw new RuntimeFault(
              DiagnosticCode.IntegerOverflow,
              'division overflowed Int',
              this.locationOf(frame),
            );
          }
          return intValue(a / b);
        case Op.Mod:
          if (b === 0n) {
            throw new RuntimeFault(
              DiagnosticCode.DivisionByZero,
              'remainder by zero',
              this.locationOf(frame),
            );
          }
          return intValue(a % b);
        default:
          return fault(DiagnosticCode.InvalidBytecode, `opcode ${op} is not arithmetic`);
      }
    }

    if (left.kind === 'float' && right.kind === 'float') {
      const a = left.value;
      const b = right.value;
      switch (op) {
        case Op.Add:
          return floatValue(a + b);
        case Op.Sub:
          return floatValue(a - b);
        case Op.Mul:
          return floatValue(a * b);
        case Op.Div:
          if (b === 0) {
            throw new RuntimeFault(
              DiagnosticCode.DivisionByZero,
              'division by zero',
              this.locationOf(frame),
            );
          }
          return floatValue(a / b);
        case Op.Mod:
          throw new RuntimeFault(
            DiagnosticCode.InvalidBytecode,
            'remainder is not defined for Float',
            this.locationOf(frame),
          );
        default:
          return fault(DiagnosticCode.InvalidBytecode, `opcode ${op} is not arithmetic`);
      }
    }

    if (op === Op.Add && left.kind === 'string' && right.kind === 'string') {
      this.allocate();
      return stringValue(left.value + right.value);
    }

    return fault(
      DiagnosticCode.InvalidBytecode,
      `cannot apply ${op} to ${typeName(left)} and ${typeName(right)}`,
    );
  }

  private checkRange(value: bigint, what: string): bigint {
    if (value < I64_MIN || value > I64_MAX) {
      throw new RuntimeFault(DiagnosticCode.IntegerOverflow, `${what} overflowed Int`);
    }
    return value;
  }

  private compare(op: Op, left: Value, right: Value): boolean {
    if (left.kind === 'int' && right.kind === 'int') {
      const a = left.value;
      const b = right.value;
      return op === Op.Lt ? a < b : op === Op.Le ? a <= b : op === Op.Gt ? a > b : a >= b;
    }
    if (left.kind === 'float' && right.kind === 'float') {
      const a = left.value;
      const b = right.value;
      return op === Op.Lt ? a < b : op === Op.Le ? a <= b : op === Op.Gt ? a > b : a >= b;
    }
    if (left.kind === 'string' && right.kind === 'string') {
      const a = left.value;
      const b = right.value;
      return op === Op.Lt ? a < b : op === Op.Le ? a <= b : op === Op.Gt ? a > b : a >= b;
    }
    return fault(
      DiagnosticCode.InvalidBytecode,
      `cannot order ${typeName(left)} and ${typeName(right)}`,
    );
  }

  private indexGet(object: Value, index: Value, frame: Frame): Value {
    if (object.kind === 'list') {
      if (index.kind !== 'int') {
        throw new RuntimeFault(
          DiagnosticCode.InvalidBytecode,
          `a list index must be Int, received ${typeName(index)}`,
          this.locationOf(frame),
        );
      }
      if (index.value < 0n || index.value >= BigInt(object.items.length)) {
        throw new RuntimeFault(
          DiagnosticCode.IndexOutOfRange,
          `index ${index.value.toString()} is out of range for a list of ${object.items.length}`,
          this.locationOf(frame),
        );
      }
      return object.items[Number(index.value)] ?? NIL;
    }
    if (object.kind === 'map') {
      return object.entries.get(mapKey(index))?.value ?? NIL;
    }
    return fault(DiagnosticCode.InvalidBytecode, `cannot index ${typeName(object)}`);
  }

  private indexSet(object: Value, index: Value, value: Value, frame: Frame): void {
    if (object.kind === 'list') {
      if (index.kind !== 'int') {
        throw new RuntimeFault(
          DiagnosticCode.InvalidBytecode,
          `a list index must be Int, received ${typeName(index)}`,
          this.locationOf(frame),
        );
      }
      if (index.value < 0n || index.value >= BigInt(object.items.length)) {
        throw new RuntimeFault(
          DiagnosticCode.IndexOutOfRange,
          `index ${index.value.toString()} is out of range for a list of ${object.items.length}`,
          this.locationOf(frame),
        );
      }
      object.items[Number(index.value)] = value;
      object.version += 1;
      return;
    }
    if (object.kind === 'map') {
      object.entries.set(mapKey(index), { key: index, value });
      object.version += 1;
      return;
    }
    fault(DiagnosticCode.InvalidBytecode, `cannot index ${typeName(object)}`);
  }

  private convert(kind: number, value: Value, frame: Frame): Value {
    switch (kind) {
      case 0: {
        if (value.kind === 'int') return value;
        if (value.kind === 'float') {
          if (!Number.isFinite(value.value)) {
            throw new RuntimeFault(
              DiagnosticCode.FloatToIntOutOfRange,
              'Int() received a value that is not finite',
              this.locationOf(frame),
            );
          }
          const truncated = Math.trunc(value.value);
          if (truncated < Number(I64_MIN) || truncated > Number(I64_MAX)) {
            throw new RuntimeFault(
              DiagnosticCode.FloatToIntOutOfRange,
              `Int(${display(value)}) is out of range`,
              this.locationOf(frame),
            );
          }
          return intValue(BigInt(truncated));
        }
        if (value.kind === 'string') {
          const text = value.value.trim();
          if (!/^[+-]?\d+$/.test(text)) {
            throw new RuntimeFault(
              DiagnosticCode.InvalidIntegerText,
              `Int("${value.value}") is not an integer`,
              this.locationOf(frame),
            );
          }
          const parsed = BigInt(text);
          if (parsed < I64_MIN || parsed > I64_MAX) {
            throw new RuntimeFault(
              DiagnosticCode.IntegerOverflow,
              `Int("${value.value}") is out of range`,
              this.locationOf(frame),
            );
          }
          return intValue(parsed);
        }
        return fault(DiagnosticCode.InvalidBytecode, `cannot convert ${typeName(value)} to Int`);
      }
      case 1: {
        if (value.kind === 'float') return value;
        if (value.kind === 'int') return floatValue(Number(value.value));
        if (value.kind === 'string') {
          const text = value.value.trim();
          const parsed = Number(text);
          if (text.length === 0 || Number.isNaN(parsed)) {
            throw new RuntimeFault(
              DiagnosticCode.InvalidIntegerText,
              `Float("${value.value}") is not a number`,
              this.locationOf(frame),
            );
          }
          return floatValue(parsed);
        }
        return fault(DiagnosticCode.InvalidBytecode, `cannot convert ${typeName(value)} to Float`);
      }
      case 2:
        this.allocate();
        return stringValue(display(value));
      default:
        return fault(DiagnosticCode.InvalidBytecode, `conversion kind ${kind} does not exist`);
    }
  }

  private iterate(
    iterator: Extract<Value, { kind: 'iterator' }>,
    frame: Frame,
  ): { value: Value; iterator: Value } | undefined {
    const source = iterator.source;
    if (source.kind === 'list') {
      if (source.version !== iterator.version) {
        throw new RuntimeFault(
          DiagnosticCode.MutationDuringIteration,
          'the list changed while it was being iterated',
          this.locationOf(frame),
        );
      }
      const item = source.items[iterator.index];
      if (item === undefined) return undefined;
      return { value: item, iterator: { ...iterator, index: iterator.index + 1 } };
    }
    if (source.kind === 'map') {
      if (source.version !== iterator.version) {
        throw new RuntimeFault(
          DiagnosticCode.MutationDuringIteration,
          'the map changed while it was being iterated',
          this.locationOf(frame),
        );
      }
      const entry = [...source.entries.values()][iterator.index];
      if (entry === undefined) return undefined;
      return {
        value: { kind: 'mapEntry', entry },
        iterator: { ...iterator, index: iterator.index + 1 },
      };
    }
    if (source.kind === 'range') {
      const current = iterator.current;
      const finished = source.inclusive ? current > source.end : current >= source.end;
      if (finished) return undefined;
      return {
        value: intValue(current),
        iterator: { ...iterator, current: current + 1n },
      };
    }
    return fault(DiagnosticCode.InvalidBytecode, `cannot iterate over ${typeName(source)}`);
  }
}
