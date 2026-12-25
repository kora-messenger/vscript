/** Public surface of the VScript type checker. */

export { check, ERROR_STRUCT_ID } from './checker.js';
export type {
  CheckOptions,
  CheckResult,
  EnumInfo,
  FunctionSignature,
  StructInfo,
} from './checker.js';
export { lookupMethod, conversionResult, isConversionName } from './stdlib.js';
export type { MethodContract, ConversionTarget } from './stdlib.js';
export * from './types.js';
