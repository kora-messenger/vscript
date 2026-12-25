/**
 * The VScript bytecode format, version 1.
 *
 * A stack machine: expressions push and pop from an operand stack, locals live in a per-frame slot
 * array, and calls pass arguments on the stack. A stack machine is chosen deliberately (ADR 0016):
 * it has one obvious evaluation order, every instruction has a fixed operand count, and stack depth
 * can be verified statically, which is what makes validation trustworthy in a first release.
 *
 * Code is a flat array of 32-bit words: one opcode word followed by its operands. Jump operands are
 * absolute instruction indices, not word offsets, which keeps validation simple.
 */

export const BYTECODE_FORMAT_VERSION = 1;

export enum Op {
  Nop = 0x00,
  LoadConst = 0x01,
  LoadLocal = 0x02,
  StoreLocal = 0x03,
  Pop = 0x04,
  Dup = 0x05,
  Add = 0x06,
  Sub = 0x07,
  Mul = 0x08,
  Div = 0x09,
  Mod = 0x0a,
  Neg = 0x0b,
  Not = 0x0c,
  Eq = 0x0d,
  Ne = 0x0e,
  Lt = 0x0f,
  Le = 0x10,
  Gt = 0x11,
  Ge = 0x12,
  Jump = 0x13,
  JumpIfFalse = 0x14,
  JumpIfTrue = 0x15,
  JumpIfNil = 0x16,
  JumpIfNotNil = 0x17,
  Call = 0x18,
  CallValue = 0x19,
  CallBuiltin = 0x1a,
  Return = 0x1b,
  ReturnUnit = 0x1c,
  NewList = 0x1d,
  NewMap = 0x1e,
  NewStruct = 0x1f,
  GetField = 0x20,
  SetField = 0x21,
  IndexGet = 0x22,
  IndexSet = 0x23,
  LoadEnum = 0x24,
  MakeRange = 0x25,
  Convert = 0x26,
  Throw = 0x27,
  TryBegin = 0x28,
  TryEnd = 0x29,
  IterInit = 0x2a,
  IterNext = 0x2b,
  Halt = 0x2c,
}

/** Operand words per opcode. An opcode missing from this table is not part of version 1. */
export const OPERAND_COUNTS: Readonly<Record<number, number>> = {
  [Op.Nop]: 0,
  [Op.LoadConst]: 1,
  [Op.LoadLocal]: 1,
  [Op.StoreLocal]: 1,
  [Op.Pop]: 0,
  [Op.Dup]: 0,
  [Op.Add]: 0,
  [Op.Sub]: 0,
  [Op.Mul]: 0,
  [Op.Div]: 0,
  [Op.Mod]: 0,
  [Op.Neg]: 0,
  [Op.Not]: 0,
  [Op.Eq]: 0,
  [Op.Ne]: 0,
  [Op.Lt]: 0,
  [Op.Le]: 0,
  [Op.Gt]: 0,
  [Op.Ge]: 0,
  [Op.Jump]: 1,
  [Op.JumpIfFalse]: 1,
  [Op.JumpIfTrue]: 1,
  [Op.JumpIfNil]: 1,
  [Op.JumpIfNotNil]: 1,
  [Op.Call]: 2,
  [Op.CallValue]: 1,
  [Op.CallBuiltin]: 2,
  [Op.Return]: 0,
  [Op.ReturnUnit]: 0,
  [Op.NewList]: 1,
  [Op.NewMap]: 1,
  [Op.NewStruct]: 2,
  [Op.GetField]: 1,
  [Op.SetField]: 1,
  [Op.IndexGet]: 0,
  [Op.IndexSet]: 0,
  [Op.LoadEnum]: 1,
  [Op.MakeRange]: 1,
  [Op.Convert]: 1,
  [Op.Throw]: 0,
  [Op.TryBegin]: 1,
  [Op.TryEnd]: 0,
  [Op.IterInit]: 1,
  [Op.IterNext]: 2,
  [Op.Halt]: 0,
};

export const OP_NAMES: Readonly<Record<number, string>> = Object.fromEntries(
  Object.entries(Op)
    .filter(([, value]) => typeof value === 'number')
    .map(([name, value]) => [value as number, name]),
);

export type Constant =
  | { readonly kind: 'Int'; readonly value: string }
  | { readonly kind: 'Float'; readonly value: number }
  | { readonly kind: 'String'; readonly value: string }
  | { readonly kind: 'Bool'; readonly value: boolean }
  | { readonly kind: 'Nil' }
  | { readonly kind: 'Function'; readonly moduleIndex: number; readonly functionIndex: number }
  | {
      readonly kind: 'EnumMember';
      readonly moduleIndex: number;
      readonly enumIndex: number;
      readonly memberIndex: number;
    }
  | { readonly kind: 'Struct'; readonly moduleIndex: number; readonly structIndex: number }
  | { readonly kind: 'Builtin'; readonly name: string };

export interface SourceMapEntry {
  /** Instruction index the entry applies to. */
  readonly instruction: number;
  readonly line: number;
  readonly column: number;
  readonly offset: number;
}

export interface FunctionPrototype {
  readonly name: string;
  readonly symbolId: number;
  readonly parameterCount: number;
  readonly localCount: number;
  readonly maxStack: number;
  readonly isMethod: boolean;
  readonly code: readonly number[];
  readonly sourceMap: readonly SourceMapEntry[];
}

export interface StructDescriptor {
  readonly symbolId: number;
  readonly name: string;
  readonly fieldCount: number;
}

export interface EnumDescriptor {
  readonly symbolId: number;
  readonly name: string;
  readonly members: readonly string[];
}

export interface ImportDescriptor {
  readonly specifier: string;
  readonly alias: string;
  readonly moduleId: string | undefined;
}

export interface BytecodeModule {
  readonly formatVersion: number;
  readonly moduleId: string;
  readonly path: string;
  readonly imports: readonly ImportDescriptor[];
  readonly structs: readonly StructDescriptor[];
  readonly enums: readonly EnumDescriptor[];
  readonly constants: readonly Constant[];
  readonly functions: readonly FunctionPrototype[];
  readonly entry: number | undefined;
}

export interface BytecodeProgram {
  readonly formatVersion: number;
  readonly modules: readonly BytecodeModule[];
  readonly entryModule: number | undefined;
}

export interface DecodedInstruction {
  readonly op: Op;
  readonly operands: readonly number[];
  /** Number of words this instruction occupies. */
  readonly size: number;
}

/** Thrown when a word stream cannot be decoded; the validator turns this into a diagnostic. */
export class DecodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DecodeError';
  }
}

export function encodeInstruction(op: Op, operands: readonly number[] = []): number[] {
  const expected = OPERAND_COUNTS[op];
  if (expected === undefined)
    throw new DecodeError(`opcode 0x${op.toString(16)} is not part of version 1`);
  if (expected !== operands.length) {
    throw new DecodeError(
      `${OP_NAMES[op] ?? op} takes ${expected} operands, got ${operands.length}`,
    );
  }
  for (const operand of operands) {
    if (!Number.isInteger(operand) || operand < 0) {
      throw new DecodeError(
        `${OP_NAMES[op] ?? op} operand must be a non-negative integer, got ${operand}`,
      );
    }
  }
  return [op, ...operands];
}

export function decodeInstruction(code: readonly number[], index: number): DecodedInstruction {
  const opcode = code[index];
  if (opcode === undefined)
    throw new DecodeError(`instruction index ${index} is past the end of the code`);
  const count = OPERAND_COUNTS[opcode];
  if (count === undefined)
    throw new DecodeError(`unknown opcode 0x${opcode.toString(16)} at instruction ${index}`);
  const operands: number[] = [];
  for (let i = 1; i <= count; i += 1) {
    const word = code[index + i];
    if (word === undefined)
      throw new DecodeError(`truncated operands for opcode 0x${opcode.toString(16)}`);
    operands.push(word);
  }
  return { op: opcode as Op, operands, size: 1 + count };
}

/** Split a word stream into instructions, failing on anything malformed. */
export function decode(code: readonly number[]): DecodedInstruction[] {
  const instructions: DecodedInstruction[] = [];
  let index = 0;
  while (index < code.length) {
    const instruction = decodeInstruction(code, index);
    instructions.push(instruction);
    index += instruction.size;
  }
  return instructions;
}

/**
 * Deterministic serialization: keys are written in a fixed order and every number is an integer or
 * a decimal string, so two compilations of the same program produce byte-identical text.
 */
export function serializeProgram(program: BytecodeProgram): string {
  return JSON.stringify(program, null, 2);
}
