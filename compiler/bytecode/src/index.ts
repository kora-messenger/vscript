/** Public surface of the VScript bytecode package. */

export {
  BYTECODE_FORMAT_VERSION,
  DecodeError,
  OP_NAMES,
  OPERAND_COUNTS,
  Op,
  decode,
  decodeInstruction,
  encodeInstruction,
  serializeProgram,
} from './format.js';
export type {
  BytecodeModule,
  BytecodeProgram,
  Constant,
  DecodedInstruction,
  EnumDescriptor,
  FunctionPrototype,
  ImportDescriptor,
  SourceMapEntry,
  StructDescriptor,
} from './format.js';
export { CompileError, compileProgram } from './compile.js';
export type { CompileOptions } from './compile.js';
export { analyzeStack, validateProgram } from './validate.js';
export type { StackAnalysis, ValidationResult } from './validate.js';
export { disassemble } from './disassemble.js';
