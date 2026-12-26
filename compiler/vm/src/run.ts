/**
 * The execution pipeline: source to result.
 *
 * Source -> compile -> validate -> execute. A program with lexical, syntax, resolution or type
 * errors never reaches the VM: each stage returns its diagnostics and the pipeline stops.
 */

import {
  compileProgram,
  CompileError,
  validateProgram,
  type BytecodeProgram,
} from '@vscript/bytecode';
import { check } from '@vscript/checker';
import { lower } from '@vscript/ir';
import { sortDiagnostics, type Diagnostic } from '@vscript/lexer';
import {
  createCompositeFileSystem,
  createDiskFileSystem,
  createMemoryFileSystem,
  createStandardLibraryFileSystem,
  type ModuleFileSystem,
} from '@vscript/modules';

import { execute, type ExecutionOptions, type ExecutionResult } from './vm.js';

export interface RunOptions extends ExecutionOptions {
  readonly maxDiagnostics?: number;
  /** Set false to stop after validation: check and build never run the program. */
  readonly execute?: boolean;
}

export interface RunResult {
  /** The last stage that ran. 'execute' means the program actually ran. */
  readonly stage: 'analysis' | 'compile' | 'validate' | 'checked' | 'execute';
  readonly diagnostics: readonly Diagnostic[];
  readonly program: BytecodeProgram | undefined;
  readonly execution: ExecutionResult | undefined;
}

export function runProgram(
  entryPath: string,
  fs: ModuleFileSystem,
  options: RunOptions = {},
): RunResult {
  // `std/...` resolves to the shipped standard library; everything else to the project.
  const project = createCompositeFileSystem(fs, createStandardLibraryFileSystem());
  const checked = check(entryPath, project, options);
  if (checked.hasErrors) {
    return {
      stage: 'analysis',
      diagnostics: checked.diagnostics,
      program: undefined,
      execution: undefined,
    };
  }

  const lowered = lower(checked);
  if (lowered.hasErrors) {
    return {
      stage: 'compile',
      diagnostics: lowered.diagnostics,
      program: undefined,
      execution: undefined,
    };
  }

  let program: BytecodeProgram;
  try {
    program = compileProgram(lowered.program);
  } catch (error) {
    const message = error instanceof CompileError ? error.message : String(error);
    return {
      stage: 'compile',
      diagnostics: [
        {
          code: 'VSC9001',
          severity: 'error',
          message,
          span: {
            start: { offset: 0, line: 1, column: 1 },
            end: { offset: 0, line: 1, column: 1 },
          },
        },
      ],
      program: undefined,
      execution: undefined,
    };
  }

  const validation = validateProgram(program);
  if (!validation.ok) {
    return {
      stage: 'validate',
      diagnostics: validation.diagnostics,
      program,
      execution: undefined,
    };
  }

  if (options.execute === false) {
    // check and build stop after validation: an analysed program is never run.
    return {
      stage: 'checked',
      diagnostics: sortDiagnostics([...checked.diagnostics]),
      program,
      execution: undefined,
    };
  }

  return {
    stage: 'execute',
    diagnostics: sortDiagnostics([...checked.diagnostics]),
    program,
    execution: execute(program, options),
  };
}

/** Convenience for a single-file program held in memory. */
export function runSource(source: string, options: RunOptions = {}): RunResult {
  return runProgram('main.vs', createMemoryFileSystem({ 'main.vs': source }), options);
}

/** Run a file from disk, resolving imports relative to its directory. */
export function runFile(path: string, options: RunOptions = {}): RunResult {
  const separator = path.lastIndexOf('/');
  const directory = separator < 0 ? '.' : path.slice(0, separator);
  const name = separator < 0 ? path : path.slice(separator + 1);
  return runProgram(name, createDiskFileSystem(directory), options);
}

/** True when the program ran to a normal return. */
export function succeeded(result: RunResult): boolean {
  return result.execution?.status === 'returned';
}

/** Everything the program printed, joined. */
export function stdout(result: RunResult): string {
  return result.execution?.output.join('') ?? '';
}
