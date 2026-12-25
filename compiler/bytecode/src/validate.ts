/**
 * Bytecode validation.
 *
 * Arbitrary bytecode is never trusted: a program is decoded, every operand is range-checked against
 * the module it belongs to, every jump must land on an instruction boundary, and the operand stack
 * is abstractly interpreted so underflow and overflow are caught before anything executes.
 */

import { DiagnosticCode, type Diagnostic, type SourceSpan } from '@vscript/lexer';

import {
  BYTECODE_FORMAT_VERSION,
  DecodeError,
  OP_NAMES,
  Op,
  OPERAND_COUNTS,
  decode,
  type BytecodeProgram,
  type Constant,
  type DecodedInstruction,
  type FunctionPrototype,
} from './format.js';

export interface ValidationResult {
  readonly ok: boolean;
  readonly diagnostics: readonly Diagnostic[];
}

const SYNTHETIC_SPAN: SourceSpan = {
  start: { offset: 0, line: 1, column: 1 },
  end: { offset: 0, line: 1, column: 1 },
};

export interface StackAnalysis {
  readonly maxDepth: number;
  readonly problem: string | undefined;
}

/** Stack effect of an instruction, excluding control flow. */
function stackDelta(instruction: DecodedInstruction): number {
  const { op, operands } = instruction;
  switch (op) {
    case Op.LoadConst:
    case Op.LoadLocal:
    case Op.LoadEnum:
    case Op.Dup:
      return 1;
    case Op.StoreLocal:
    case Op.Pop:
    case Op.JumpIfFalse:
    case Op.JumpIfTrue:
    case Op.JumpIfNil:
    case Op.JumpIfNotNil:
    case Op.Return:
    case Op.Throw:
      return -1;
    case Op.Add:
    case Op.Sub:
    case Op.Mul:
    case Op.Div:
    case Op.Mod:
    case Op.Eq:
    case Op.Ne:
    case Op.Lt:
    case Op.Le:
    case Op.Gt:
    case Op.Ge:
    case Op.MakeRange:
    case Op.IndexGet:
      return -1;
    case Op.SetField:
    case Op.IndexSet:
      return op === Op.SetField ? -2 : -3;
    case Op.Call:
    case Op.CallBuiltin:
      return 1 - (operands[1] ?? 0);
    case Op.CallValue:
      return -(operands[0] ?? 0);
    case Op.NewList:
      return 1 - (operands[0] ?? 0);
    case Op.NewMap:
      return 1 - 2 * (operands[0] ?? 0);
    case Op.NewStruct:
      return 1 - (operands[1] ?? 0);
    case Op.IterNext:
      return 1;
    case Op.Neg:
    case Op.Not:
    case Op.GetField:
    case Op.Convert:
    case Op.Jump:
    case Op.Nop:
    case Op.TryBegin:
    case Op.TryEnd:
    case Op.IterInit:
    case Op.ReturnUnit:
    case Op.Halt:
      return 0;
    default:
      return 0;
  }
}

/** Abstract interpretation of the operand stack over every reachable path. */
export function analyzeStack(code: readonly number[]): StackAnalysis {
  let instructions: DecodedInstruction[];
  try {
    instructions = decode(code);
  } catch (error) {
    return {
      maxDepth: 0,
      problem: error instanceof DecodeError ? error.message : 'malformed code',
    };
  }
  const boundaries = new Map<number, number>();
  let word = 0;
  for (const [index, instruction] of instructions.entries()) {
    boundaries.set(word, index);
    word += instruction.size;
  }
  const depths = new Map<number, number>();
  const worklist: number[] = [];
  const enter = (index: number, depth: number): string | undefined => {
    if (depth < 0) return `operand stack underflow at instruction ${index}`;
    const known = depths.get(index);
    if (known === undefined) {
      depths.set(index, depth);
      worklist.push(index);
      return undefined;
    }
    if (known !== depth) {
      return `inconsistent stack depth at instruction ${index}: ${known} and ${depth}`;
    }
    return undefined;
  };
  const startProblem = enter(0, 0);
  if (startProblem !== undefined) return { maxDepth: 0, problem: startProblem };

  let maxDepth = 0;
  while (worklist.length > 0) {
    const index = worklist.pop();
    if (index === undefined) break;
    const instruction = instructions[index];
    if (instruction === undefined) continue;
    const depth = depths.get(index) ?? 0;
    maxDepth = Math.max(maxDepth, depth);
    const next = depth + stackDelta(instruction);
    const wordOf = (target: number): number | undefined => {
      for (const [start, instructionIndex] of boundaries) {
        if (instructionIndex === target) return start;
      }
      return undefined;
    };
    switch (instruction.op) {
      case Op.Return:
      case Op.ReturnUnit:
      case Op.Halt:
      case Op.Throw:
        break;
      case Op.Jump: {
        const target = instruction.operands[0] ?? -1;
        const problem =
          wordOf(target) === undefined
            ? `jump to ${target} is not an instruction`
            : enter(target, next);
        if (problem !== undefined) return { maxDepth, problem };
        break;
      }
      case Op.JumpIfFalse:
      case Op.JumpIfTrue:
      case Op.JumpIfNil:
      case Op.JumpIfNotNil:
      case Op.IterNext: {
        const target =
          instruction.op === Op.IterNext
            ? (instruction.operands[1] ?? -1)
            : (instruction.operands[0] ?? -1);
        const targetDepth = instruction.op === Op.IterNext ? depth : next;
        const problem =
          wordOf(target) === undefined
            ? `jump to ${target} is not an instruction`
            : enter(target, targetDepth);
        if (problem !== undefined) return { maxDepth, problem };
        const fallthrough = enter(index + 1, next);
        if (fallthrough !== undefined) return { maxDepth, problem: fallthrough };
        break;
      }
      case Op.TryBegin: {
        const target = instruction.operands[0] ?? -1;
        if (wordOf(target) === undefined)
          return { maxDepth, problem: `handler ${target} is not an instruction` };
        const handler = enter(target, depth + 1);
        if (handler !== undefined) return { maxDepth, problem: handler };
        const fallthrough = enter(index + 1, next);
        if (fallthrough !== undefined) return { maxDepth, problem: fallthrough };
        break;
      }
      default: {
        const fallthrough = enter(index + 1, next);
        if (fallthrough !== undefined) return { maxDepth, problem: fallthrough };
      }
    }
  }
  return { maxDepth, problem: undefined };
}

function constantOf(
  program: BytecodeProgram,
  moduleIndex: number,
  index: number,
): Constant | undefined {
  const module = program.modules[moduleIndex];
  return module?.constants[index];
}

export function validateProgram(program: BytecodeProgram): ValidationResult {
  const diagnostics: Diagnostic[] = [];
  const fail = (message: string): void => {
    diagnostics.push({
      code: DiagnosticCode.InvalidBytecode,
      severity: 'error',
      message,
      span: SYNTHETIC_SPAN,
    });
  };

  if (program.formatVersion !== BYTECODE_FORMAT_VERSION) {
    diagnostics.push({
      code: DiagnosticCode.BytecodeVersionMismatch,
      severity: 'error',
      message: `bytecode format version ${program.formatVersion} is not supported; this compiler emits version ${BYTECODE_FORMAT_VERSION}`,
      span: SYNTHETIC_SPAN,
    });
    return { ok: false, diagnostics };
  }

  if (program.modules.length === 0) fail('a bytecode program must contain at least one module');

  if (program.entryModule !== undefined) {
    const entryModule = program.modules[program.entryModule];
    if (entryModule === undefined) fail(`entry module ${program.entryModule} does not exist`);
    else if (
      entryModule.entry !== undefined &&
      entryModule.functions[entryModule.entry] === undefined
    ) {
      fail(
        `entry function ${entryModule.entry} does not exist in module '${entryModule.moduleId}'`,
      );
    }
  }

  for (const [moduleIndex, module] of program.modules.entries()) {
    if (module.formatVersion !== BYTECODE_FORMAT_VERSION) {
      fail(`module '${module.moduleId}' declares bytecode version ${module.formatVersion}`);
    }
    for (const [functionIndex, fn] of module.functions.entries()) {
      validateFunction(program, moduleIndex, functionIndex, fn, fail);
    }
  }

  return { ok: diagnostics.length === 0, diagnostics };
}

function validateFunction(
  program: BytecodeProgram,
  moduleIndex: number,
  functionIndex: number,
  fn: FunctionPrototype,
  fail: (message: string) => void,
): void {
  const where = `module ${moduleIndex} function ${functionIndex} ('${fn.name}')`;
  let instructions: DecodedInstruction[];
  try {
    instructions = decode(fn.code);
  } catch (error) {
    fail(`${where}: ${error instanceof DecodeError ? error.message : 'malformed code'}`);
    return;
  }
  if (instructions.length === 0) {
    fail(`${where}: function has no instructions`);
    return;
  }
  // Jump operands are instruction indices, so every instruction index is a legal boundary.
  const boundaries = new Set<number>(instructions.map((_, index) => index));
  const checkTarget = (target: number, what: string): void => {
    if (!boundaries.has(target))
      fail(`${where}: ${what} target ${target} is not an instruction boundary`);
  };
  const checkSlot = (slot: number): void => {
    if (slot >= fn.localCount)
      fail(`${where}: local slot ${slot} is outside the ${fn.localCount} slots declared`);
  };

  for (const [index, instruction] of instructions.entries()) {
    const name = OP_NAMES[instruction.op] ?? `0x${instruction.op.toString(16)}`;
    if (OPERAND_COUNTS[instruction.op] === undefined) {
      fail(`${where}: instruction ${index} uses unknown opcode ${name}`);
      continue;
    }
    switch (instruction.op) {
      case Op.LoadConst: {
        const constantIndex = instruction.operands[0] ?? -1;
        if (constantOf(program, moduleIndex, constantIndex) === undefined) {
          fail(
            `${where}: instruction ${index} references constant ${constantIndex}, which does not exist`,
          );
        }
        break;
      }
      case Op.Call: {
        const constant = constantOf(program, moduleIndex, instruction.operands[0] ?? -1);
        if (constant?.kind !== 'Function') {
          fail(
            `${where}: instruction ${index} calls constant ${instruction.operands[0]}, which is not a function`,
          );
          break;
        }
        const target = program.modules[constant.moduleIndex];
        if (target === undefined)
          fail(
            `${where}: instruction ${index} calls a function in module ${constant.moduleIndex}, which does not exist`,
          );
        else if (target.functions[constant.functionIndex] === undefined) {
          fail(
            `${where}: instruction ${index} calls function ${constant.functionIndex} of module ${constant.moduleIndex}, which does not exist`,
          );
        }
        break;
      }
      case Op.CallBuiltin: {
        const constant = constantOf(program, moduleIndex, instruction.operands[0] ?? -1);
        if (constant?.kind !== 'Builtin') {
          fail(`${where}: instruction ${index} calls a builtin constant that is not a builtin`);
        }
        break;
      }
      case Op.LoadEnum: {
        const constant = constantOf(program, moduleIndex, instruction.operands[0] ?? -1);
        if (constant?.kind !== 'EnumMember') {
          fail(
            `${where}: instruction ${index} loads an enum member from a constant that is not an enum member`,
          );
          break;
        }
        const target = program.modules[constant.moduleIndex];
        const enumDescriptor = target?.enums[constant.enumIndex];
        if (enumDescriptor === undefined)
          fail(`${where}: instruction ${index} references an enum that does not exist`);
        else if (enumDescriptor.members[constant.memberIndex] === undefined) {
          fail(
            `${where}: instruction ${index} references member ${constant.memberIndex} of enum '${enumDescriptor.name}', which does not exist`,
          );
        }
        break;
      }
      case Op.NewStruct: {
        const constant = constantOf(program, moduleIndex, instruction.operands[0] ?? -1);
        if (constant?.kind !== 'Struct') {
          fail(
            `${where}: instruction ${index} builds a struct from a constant that is not a struct`,
          );
          break;
        }
        const target = program.modules[constant.moduleIndex];
        const descriptor = target?.structs[constant.structIndex];
        if (descriptor === undefined)
          fail(`${where}: instruction ${index} references a struct that does not exist`);
        else if ((instruction.operands[1] ?? -1) !== descriptor.fieldCount) {
          fail(
            `${where}: instruction ${index} builds '${descriptor.name}' with ${instruction.operands[1]} fields, but it has ${descriptor.fieldCount}`,
          );
        }
        break;
      }
      case Op.LoadLocal:
      case Op.StoreLocal:
      case Op.IterInit:
        checkSlot(instruction.operands[0] ?? -1);
        break;
      case Op.IterNext:
        checkSlot(instruction.operands[0] ?? -1);
        checkTarget(instruction.operands[1] ?? -1, 'iteration exit');
        break;
      case Op.Jump:
      case Op.JumpIfFalse:
      case Op.JumpIfTrue:
      case Op.JumpIfNil:
      case Op.JumpIfNotNil:
      case Op.TryBegin:
        checkTarget(instruction.operands[0] ?? -1, 'jump');
        break;
      case Op.Convert: {
        const kind = instruction.operands[0] ?? -1;
        if (kind > 2) fail(`${where}: instruction ${index} converts to unknown kind ${kind}`);
        break;
      }
      case Op.MakeRange: {
        const flag = instruction.operands[0] ?? -1;
        if (flag > 1) fail(`${where}: instruction ${index} has an invalid range flag ${flag}`);
        break;
      }
      default:
        break;
    }
  }

  const last = instructions[instructions.length - 1];
  if (
    last !== undefined &&
    ![Op.Return, Op.ReturnUnit, Op.Halt, Op.Throw, Op.Jump].includes(last.op)
  ) {
    fail(
      `${where}: the last instruction (${OP_NAMES[last.op]}) can fall off the end of the function`,
    );
  }

  const analysis = analyzeStack(fn.code);
  if (analysis.problem !== undefined) fail(`${where}: ${analysis.problem}`);
  else if (analysis.maxDepth > fn.maxStack) {
    fail(`${where}: needs ${analysis.maxDepth} stack slots but declares ${fn.maxStack}`);
  }
}
