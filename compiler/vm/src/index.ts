/** Public surface of the VScript virtual machine. */

export { execute } from './vm.js';
export type { ExecutionOptions, ExecutionResult, RuntimeFailure } from './vm.js';
export { runFile, runProgram, runSource, stdout, succeeded } from './run.js';
export type { RunOptions, RunResult } from './run.js';
export { builtinNames, lookupBuiltin } from './builtins.js';
export type { Builtin, BuiltinHost } from './builtins.js';
export { RuntimeFault, VmThrow } from './errors.js';
export type { RuntimeLocation } from './errors.js';
export * from './values.js';
