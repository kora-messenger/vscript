/** A readable listing of bytecode, used by tests and by anyone debugging a compiled module. */

import { OP_NAMES, decode, type BytecodeProgram, type Constant } from './format.js';

function constantText(constant: Constant | undefined): string {
  if (constant === undefined) return '<missing>';
  switch (constant.kind) {
    case 'Int':
    case 'Float':
    case 'String':
      return `${constant.kind} ${JSON.stringify(constant.value)}`;
    case 'Bool':
      return `Bool ${constant.value}`;
    case 'Nil':
      return 'Nil';
    case 'Function':
      return `Function m${constant.moduleIndex}:f${constant.functionIndex}`;
    case 'EnumMember':
      return `EnumMember m${constant.moduleIndex}:e${constant.enumIndex}#${constant.memberIndex}`;
    case 'Struct':
      return `Struct m${constant.moduleIndex}:s${constant.structIndex}`;
    case 'Builtin':
      return `Builtin ${constant.name}`;
  }
}

export function disassemble(program: BytecodeProgram): string {
  const lines: string[] = [`bytecode version ${program.formatVersion}`];
  for (const [moduleIndex, module] of program.modules.entries()) {
    lines.push(`module ${moduleIndex}: ${module.moduleId} (${module.path})`);
    for (const [index, constant] of module.constants.entries()) {
      lines.push(`  const ${index} = ${constantText(constant)}`);
    }
    for (const [functionIndex, fn] of module.functions.entries()) {
      lines.push(
        `  fn ${functionIndex} ${fn.name} params=${fn.parameterCount} locals=${fn.localCount} stack=${fn.maxStack}${fn.isMethod ? ' method' : ''}`,
      );
      let word = 0;
      for (const instruction of decode(fn.code)) {
        const operands = instruction.operands.join(', ');
        lines.push(
          `    ${String(word).padStart(4, ' ')}  ${OP_NAMES[instruction.op] ?? '?'} ${operands}`.trimEnd(),
        );
        word += instruction.size;
      }
    }
  }
  return lines.join('\n');
}
