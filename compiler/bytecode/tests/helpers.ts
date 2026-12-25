/** Shared helpers: compile a source string all the way to validated bytecode. */

import { check } from '@vscript/checker';
import { lower, type LowerResult } from '@vscript/ir';
import { createMemoryFileSystem } from '@vscript/modules';
import {
  compileProgram,
  validateProgram,
  type BytecodeProgram,
  type ValidationResult,
} from '@vscript/bytecode';

export interface Compiled {
  readonly lowered: LowerResult;
  readonly program: BytecodeProgram;
  readonly validation: ValidationResult;
}

export function compileSource(source: string): Compiled {
  const checked = check('main.vs', createMemoryFileSystem({ 'main.vs': source }));
  const lowered = lower(checked);
  const program = compileProgram(lowered.program);
  return { lowered, program, validation: validateProgram(program) };
}

export function main(body: string): string {
  return `fn main() {\n${body}\n}\n`;
}

export function codes(compiled: Compiled): string[] {
  return compiled.validation.diagnostics.map((diagnostic) => diagnostic.code);
}

/** Every opcode that appears in any function of the program. */
export function opcodesOf(program: BytecodeProgram): Set<number> {
  const found = new Set<number>();
  for (const module of program.modules) {
    for (const fn of module.functions) {
      let index = 0;
      while (index < fn.code.length) {
        const opcode = fn.code[index] ?? 0;
        found.add(opcode);
        index += 1 + (OPERAND_COUNTS[opcode] ?? 0);
      }
    }
  }
  return found;
}

const OPERAND_COUNTS: Readonly<Record<number, number>> = {
  0x01: 1,
  0x02: 1,
  0x03: 1,
  0x13: 1,
  0x14: 1,
  0x15: 1,
  0x16: 1,
  0x17: 1,
  0x18: 2,
  0x19: 1,
  0x1a: 2,
  0x1d: 1,
  0x1e: 1,
  0x1f: 2,
  0x20: 1,
  0x21: 1,
  0x24: 1,
  0x25: 1,
  0x26: 1,
  0x28: 1,
  0x2a: 1,
  0x2b: 2,
};
