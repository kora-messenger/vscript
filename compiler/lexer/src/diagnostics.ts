/**
 * Diagnostics.
 *
 * Codes are fixed by specification/ERRORS.md. A code is never reused for a different condition.
 */

import type { SourceFile, SourceSpan } from './source.js';

/** Every diagnostic code defined by specification/ERRORS.md. */
export const DiagnosticCode = {
  // Lexical (VSC1xxx)
  InvalidEncoding: 'VSC1001',
  MissingDigitsAfterBasePrefix: 'VSC1002',
  MalformedNumericLiteral: 'VSC1003',
  NumericLiteralOutOfRange: 'VSC1004',
  UnterminatedLiteral: 'VSC1005',
  MalformedFloatLiteral: 'VSC1006',
  NonAsciiIdentifier: 'VSC1007',
  InvalidEscapeSequence: 'VSC1008',
  UnexpectedCharacter: 'VSC1009',
  SingleQuotedText: 'VSC1010',
  ReservedWord: 'VSC1011',
  InvalidDigitForBase: 'VSC1012',
  InternalLexerError: 'VSC1099',

  // Syntax (VSC2xxx)
  TopLevelStatement: 'VSC2001',
  NonAssociativeOperator: 'VSC2002',
  StatementBeginsWithLiteral: 'VSC2003',
  ReservedConstruct: 'VSC2004',
  ImportAfterDeclaration: 'VSC2005',
  InvalidExportTarget: 'VSC2006',
  ExpectedStatementTerminator: 'VSC2007',
  UnexpectedToken: 'VSC2008',
  UnclosedDelimiter: 'VSC2009',
  MissingExpression: 'VSC2010',
  NestingTooDeep: 'VSC2011',

  // Types (VSC3xxx)
  UnderscoreBinding: 'VSC3001',
  AssignmentTypeMismatch: 'VSC3002',
  NullableUsedAsNonNull: 'VSC3003',
  AssignmentToImmutable: 'VSC3004',
  DuplicateDeclaration: 'VSC3005',
  UndeclaredName: 'VSC3006',
  NonConstantInitializer: 'VSC3007',
  InvalidMapKeyType: 'VSC3008',
  DoubleNullable: 'VSC3009',
  UninferrableEmptyCollection: 'VSC3010',
  InvalidUnaryOperand: 'VSC3011',
  ImplicitNumericConversion: 'VSC3012',
  IncomparableTypes: 'VSC3013',
  LaterUseInference: 'VSC3014',
  ArgumentMismatch: 'VSC3015',
  MissingReturn: 'VSC3016',
  ReturnValueFromUnit: 'VSC3017',
  ClosureCapture: 'VSC3018',
  StructLiteralFieldMismatch: 'VSC3019',
  RecursiveStructField: 'VSC3020',
  NonBooleanCondition: 'VSC3021',
  BreakOutsideLoop: 'VSC3022',
  ThrowNonError: 'VSC3023',
  InvalidMainSignature: 'VSC3024',
  CollectionElementMismatch: 'VSC3025',
  RemainderOnFloat: 'VSC3026',
  UnorderedComparison: 'VSC3027',
  UninitializedRead: 'VSC3028',
  UnknownMember: 'VSC3029',
  NotIndexable: 'VSC3030',
  NotCallable: 'VSC3031',
  InvalidOperandTypes: 'VSC3032',
  ShadowsPreludeType: 'VSC3101',
  UnusedBinding: 'VSC3102',
  UnusedImport: 'VSC3103',

  // Modules (VSC4xxx)
  PrivateDeclaration: 'VSC4001',
  ImportCycle: 'VSC4002',
  UnresolvedModule: 'VSC4003',
  DuplicateImportAlias: 'VSC4004',
  MalformedModuleSpecifier: 'VSC4005',
  MissingExport: 'VSC4006',
  ModuleUsedAsValue: 'VSC4007',

  // Compilation and execution setup (VSC6xxx)
  UnsupportedConstruct: 'VSC6001',
  NoEntryPoint: 'VSC6002',

  // Runtime (VSC5xxx)
  IntegerOverflow: 'VSC5001',
  DivisionByZero: 'VSC5002',
  IndexOutOfRange: 'VSC5003',
  FloatComparisonNote: 'VSC5004',
  MutationDuringIteration: 'VSC5005',
  ResourceLimit: 'VSC5006',
  FloatToIntOutOfRange: 'VSC5007',
  InvalidIntegerText: 'VSC5008',
  AllocationLimit: 'VSC5009',
  BytecodeVersionMismatch: 'VSC5010',
  InvalidBytecode: 'VSC5011',
  NilDereference: 'VSC5012',

  // Internal (VSC9xxx)
  InternalCompilerError: 'VSC9001',
} as const;

export type DiagnosticCode = (typeof DiagnosticCode)[keyof typeof DiagnosticCode];

export type Severity = 'error' | 'warning';

/** One problem found in a source file. */
export interface Diagnostic {
  readonly code: DiagnosticCode;
  readonly severity: Severity;
  readonly message: string;
  readonly span: SourceSpan;
}

/** True when any diagnostic is an error (warnings do not fail a build). */
export function hasErrors(diagnostics: readonly Diagnostic[]): boolean {
  return diagnostics.some((diagnostic) => diagnostic.severity === 'error');
}

/** Sort diagnostics by position, as specification/ERRORS.md requires. */
export function sortDiagnostics(diagnostics: readonly Diagnostic[]): Diagnostic[] {
  return [...diagnostics].sort((a, b) => {
    if (a.span.start.offset !== b.span.start.offset) {
      return a.span.start.offset - b.span.start.offset;
    }
    return a.code.localeCompare(b.code);
  });
}

/**
 * Render a diagnostic in the format of specification/ERRORS.md section 1:
 *
 *   path:12:7: error[VSC1003]: invalid numeric literal: misplaced '_'
 *      |
 *   12 |   let n = 1__0
 *      |           ^^
 */
export function formatDiagnostic(diagnostic: Diagnostic, source: SourceFile): string {
  const { line, column } = diagnostic.span.start;
  const header = `${source.path}:${line}:${column}: ${diagnostic.severity}[${diagnostic.code}]: ${diagnostic.message}`;
  const text = source.lineText(line);
  const gutter = String(line);
  const padding = ' '.repeat(gutter.length);
  const width = Math.max(1, diagnostic.span.end.column - diagnostic.span.start.column);
  const caret = ' '.repeat(Math.max(0, column - 1)) + '^'.repeat(width);
  return [header, `${padding} |`, `${gutter} | ${text}`, `${padding} | ${caret}`].join('\n');
}
