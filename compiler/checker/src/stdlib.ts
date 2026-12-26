/**
 * The prelude type contracts, as data.
 *
 * Every signature here is normative in `specification/STDLIB.md` §4. The checker looks methods up
 * by receiver kind and name; it never special-cases a method name in control flow, so adding a
 * method is a specification change plus a row in this table.
 */

import {
  BOOL,
  FLOAT,
  INT,
  STRING,
  UNIT,
  listOf,
  mapEntryOf,
  nullableOf,
  type Type,
} from './types.js';

export interface MethodContract {
  readonly name: string;
  /** Parameter types, with the receiver's type arguments already substituted. */
  readonly parameters: readonly Type[];
  readonly returnType: Type;
  /** Mutating methods require a mutable receiver (STDLIB.md §4.7). */
  readonly mutates: boolean;
}

interface MethodShape {
  readonly name: string;
  readonly parameters: readonly (Type | 'T' | 'K' | 'V')[];
  readonly returnType:
    Type | 'T' | 'T?' | 'V?' | 'List<T>' | 'List<K>' | 'List<V>' | 'List<MapEntry>';
  readonly mutates: boolean;
}

const STRING_METHODS: readonly MethodShape[] = [
  { name: 'length', parameters: [], returnType: INT, mutates: false },
  { name: 'isEmpty', parameters: [], returnType: BOOL, mutates: false },
  { name: 'contains', parameters: [STRING], returnType: BOOL, mutates: false },
  { name: 'startsWith', parameters: [STRING], returnType: BOOL, mutates: false },
  { name: 'endsWith', parameters: [STRING], returnType: BOOL, mutates: false },
  { name: 'toString', parameters: [], returnType: STRING, mutates: false },
  { name: 'toUpperCase', parameters: [], returnType: STRING, mutates: false },
  { name: 'toLowerCase', parameters: [], returnType: STRING, mutates: false },
  { name: 'trim', parameters: [], returnType: STRING, mutates: false },
  { name: 'indexOf', parameters: [STRING], returnType: INT, mutates: false },
  { name: 'replace', parameters: [STRING, STRING], returnType: STRING, mutates: false },
  { name: 'split', parameters: [STRING], returnType: listOf(STRING), mutates: false },
  { name: 'substring', parameters: [INT, INT], returnType: STRING, mutates: false },
  { name: 'compareTo', parameters: [STRING], returnType: INT, mutates: false },
];

const INT_METHODS: readonly MethodShape[] = [
  { name: 'toString', parameters: [], returnType: STRING, mutates: false },
  { name: 'abs', parameters: [], returnType: INT, mutates: false },
  { name: 'min', parameters: [INT], returnType: INT, mutates: false },
  { name: 'max', parameters: [INT], returnType: INT, mutates: false },
  { name: 'toFloat', parameters: [], returnType: FLOAT, mutates: false },
];

const FLOAT_METHODS: readonly MethodShape[] = [
  { name: 'sqrt', parameters: [], returnType: FLOAT, mutates: false },
  { name: 'pow', parameters: [FLOAT], returnType: FLOAT, mutates: false },
  { name: 'sin', parameters: [], returnType: FLOAT, mutates: false },
  { name: 'cos', parameters: [], returnType: FLOAT, mutates: false },
  { name: 'tan', parameters: [], returnType: FLOAT, mutates: false },
  { name: 'floor', parameters: [], returnType: FLOAT, mutates: false },
  { name: 'ceil', parameters: [], returnType: FLOAT, mutates: false },
  { name: 'round', parameters: [], returnType: FLOAT, mutates: false },
  { name: 'trunc', parameters: [], returnType: FLOAT, mutates: false },
  { name: 'toString', parameters: [], returnType: STRING, mutates: false },
  { name: 'abs', parameters: [], returnType: FLOAT, mutates: false },
  { name: 'toInt', parameters: [], returnType: INT, mutates: false },
];

const BOOL_METHODS: readonly MethodShape[] = [
  { name: 'toString', parameters: [], returnType: STRING, mutates: false },
  { name: 'toUpperCase', parameters: [], returnType: STRING, mutates: false },
  { name: 'toLowerCase', parameters: [], returnType: STRING, mutates: false },
  { name: 'trim', parameters: [], returnType: STRING, mutates: false },
  { name: 'indexOf', parameters: [STRING], returnType: INT, mutates: false },
  { name: 'replace', parameters: [STRING, STRING], returnType: STRING, mutates: false },
  { name: 'split', parameters: [STRING], returnType: listOf(STRING), mutates: false },
  { name: 'substring', parameters: [INT, INT], returnType: STRING, mutates: false },
  { name: 'compareTo', parameters: [STRING], returnType: INT, mutates: false },
];

const LIST_METHODS: readonly MethodShape[] = [
  { name: 'length', parameters: [], returnType: INT, mutates: false },
  { name: 'isEmpty', parameters: [], returnType: BOOL, mutates: false },
  { name: 'get', parameters: [INT], returnType: 'T?', mutates: false },
  { name: 'contains', parameters: ['T'], returnType: BOOL, mutates: false },
  { name: 'append', parameters: ['T'], returnType: UNIT, mutates: true },
  { name: 'set', parameters: [INT, 'T'], returnType: UNIT, mutates: true },
  { name: 'removeAt', parameters: [INT], returnType: 'T?', mutates: true },
];

const MAP_METHODS: readonly MethodShape[] = [
  { name: 'size', parameters: [], returnType: INT, mutates: false },
  { name: 'isEmpty', parameters: [], returnType: BOOL, mutates: false },
  { name: 'get', parameters: ['K'], returnType: 'V?', mutates: false },
  { name: 'containsKey', parameters: ['K'], returnType: BOOL, mutates: false },
  { name: 'entries', parameters: [], returnType: 'List<MapEntry>', mutates: false },
  { name: 'keys', parameters: [], returnType: 'List<K>', mutates: false },
  { name: 'values', parameters: [], returnType: 'List<V>', mutates: false },
  { name: 'set', parameters: ['K', 'V'], returnType: UNIT, mutates: true },
  { name: 'remove', parameters: ['K'], returnType: 'V?', mutates: true },
];

function substitute(shape: MethodShape, receiver: Type): MethodContract {
  const element = receiver.kind === 'List' ? receiver.element : undefined;
  const key = receiver.kind === 'Map' ? receiver.key : undefined;
  const value = receiver.kind === 'Map' ? receiver.value : undefined;

  type Placeholder =
    'T' | 'K' | 'V' | 'T?' | 'V?' | 'List<T>' | 'List<K>' | 'List<V>' | 'List<MapEntry>';
  const resolveType = (type: Type | Placeholder): Type => {
    switch (type) {
      case 'T':
        return element ?? { kind: 'Error' };
      case 'T?':
        return nullableOf(element ?? { kind: 'Error' });
      case 'V?':
        return nullableOf(value ?? { kind: 'Error' });
      case 'List<T>':
        return listOf(element ?? { kind: 'Error' });
      case 'List<K>':
        return listOf(key ?? { kind: 'Error' });
      case 'List<V>':
        return listOf(value ?? { kind: 'Error' });
      case 'List<MapEntry>':
        return listOf(mapEntryOf(key ?? { kind: 'Error' }, value ?? { kind: 'Error' }));
      case 'K':
        return key ?? { kind: 'Error' };
      case 'V':
        return value ?? { kind: 'Error' };
      default:
        return type;
    }
  };

  return {
    name: shape.name,
    parameters: shape.parameters.map((parameter) => resolveType(parameter)),
    returnType: resolveType(shape.returnType),
    mutates: shape.mutates,
  };
}

function tableFor(receiver: Type): readonly MethodShape[] {
  switch (receiver.kind) {
    case 'String':
      return STRING_METHODS;
    case 'Int':
      return INT_METHODS;
    case 'Float':
      return FLOAT_METHODS;
    case 'Bool':
      return BOOL_METHODS;
    case 'List':
      return LIST_METHODS;
    case 'Map':
      return MAP_METHODS;
    default:
      return [];
  }
}

/** The method `name` on `receiver`, or undefined when the receiver has no such method. */
export function lookupMethod(receiver: Type, name: string): MethodContract | undefined {
  const shape = tableFor(receiver).find((candidate) => candidate.name === name);
  return shape === undefined ? undefined : substitute(shape, receiver);
}

/** True when `receiver` has any methods at all, which decides between VSC3029 and a field error. */
export function hasMethods(receiver: Type): boolean {
  return tableFor(receiver).length > 0;
}

export type ConversionTarget = 'Int' | 'Float' | 'String';

/**
 * The result of a conversion call (`STDLIB.md` §2), or undefined when the argument type is not
 * convertible to the target.
 */
export function conversionResult(target: ConversionTarget, argument: Type): Type | undefined {
  if (argument.kind === 'Error') return { kind: target };
  switch (target) {
    case 'String':
      return STRING;
    case 'Int':
      if (argument.kind === 'Float' || argument.kind === 'String') return INT;
      return undefined;
    case 'Float':
      if (argument.kind === 'Int' || argument.kind === 'String') return FLOAT;
      return undefined;
  }
}

/** Names that are callable conversions rather than ordinary functions. */
export function isConversionName(name: string): name is ConversionTarget {
  return name === 'Int' || name === 'Float' || name === 'String';
}

export interface FunctionContract {
  readonly name: string;
  /** Fixed parameter types, or null when the function takes one argument of any type. */
  readonly parameters: readonly Type[] | null;
  readonly returnType: Type;
}

/**
 * Prelude functions, which need no import (`STDLIB.md` §3). The math ones are intrinsics because
 * the language has no way to compute them from arithmetic alone.
 */
export const PRELUDE_FUNCTIONS: ReadonlyMap<string, FunctionContract> = new Map<
  string,
  FunctionContract
>(
  [
    { name: 'print', parameters: null, returnType: UNIT },
    { name: 'println', parameters: null, returnType: UNIT },
    { name: 'eprintln', parameters: null, returnType: UNIT },
  ].map((contract) => [contract.name, contract]),
);

export const PRELUDE_FUNCTION_NAMES: readonly string[] = [...PRELUDE_FUNCTIONS.keys()];

export function preludeFunction(name: string): FunctionContract | undefined {
  return PRELUDE_FUNCTIONS.get(name);
}
