/**
 * The VScript type representation.
 *
 * Types are immutable values, not classes: two types are the same when their shapes match, except
 * for structs and enums, which are nominal and compare by the symbol id of their declaration.
 *
 * `Error` is a poison type. Any expression the checker could not type becomes `Error`, and `Error`
 * is assignable to and from everything, so one mistake does not produce a cascade of follow-up
 * diagnostics. A program with an `Error` type anywhere has already been reported.
 */

export interface IntType {
  readonly kind: 'Int';
}
export interface FloatType {
  readonly kind: 'Float';
}
export interface StringType {
  readonly kind: 'String';
}
export interface BoolType {
  readonly kind: 'Bool';
}
export interface UnitType {
  readonly kind: 'Unit';
}
export interface NilType {
  readonly kind: 'Nil';
}
export interface ErrorType {
  readonly kind: 'Error';
}
export interface RangeType {
  readonly kind: 'Range';
}
export interface ListType {
  readonly kind: 'List';
  readonly element: Type;
}
export interface MapType {
  readonly kind: 'Map';
  readonly key: Type;
  readonly value: Type;
}
export interface MapEntryType {
  readonly kind: 'MapEntry';
  readonly key: Type;
  readonly value: Type;
}
export interface StructType {
  readonly kind: 'Struct';
  readonly symbolId: number;
  readonly name: string;
}
export interface EnumType {
  readonly kind: 'Enum';
  readonly symbolId: number;
  readonly name: string;
}
export interface NullableType {
  readonly kind: 'Nullable';
  readonly base: Type;
}
export interface FunctionType {
  readonly kind: 'Function';
  readonly parameters: readonly Type[];
  readonly returnType: Type;
}

export type Type =
  | IntType
  | FloatType
  | StringType
  | BoolType
  | UnitType
  | NilType
  | ErrorType
  | RangeType
  | ListType
  | MapType
  | MapEntryType
  | StructType
  | EnumType
  | NullableType
  | FunctionType;

export const INT: IntType = { kind: 'Int' };
export const FLOAT: FloatType = { kind: 'Float' };
export const STRING: StringType = { kind: 'String' };
export const BOOL: BoolType = { kind: 'Bool' };
export const UNIT: UnitType = { kind: 'Unit' };
export const NIL: NilType = { kind: 'Nil' };
export const ERROR: ErrorType = { kind: 'Error' };
export const RANGE: RangeType = { kind: 'Range' };

export function listOf(element: Type): ListType {
  return { kind: 'List', element };
}

export function mapOf(key: Type, value: Type): MapType {
  return { kind: 'Map', key, value };
}

export function mapEntryOf(key: Type, value: Type): MapEntryType {
  return { kind: 'MapEntry', key, value };
}

export function structOf(symbolId: number, name: string): StructType {
  return { kind: 'Struct', symbolId, name };
}

export function enumOf(symbolId: number, name: string): EnumType {
  return { kind: 'Enum', symbolId, name };
}

export function nullableOf(base: Type): NullableType {
  return { kind: 'Nullable', base };
}

export function functionOf(parameters: readonly Type[], returnType: Type): FunctionType {
  return { kind: 'Function', parameters, returnType };
}

/** Strip at most one level of nullability. */
export function unwrapNullable(type: Type): Type {
  return type.kind === 'Nullable' ? type.base : type;
}

export function isNullable(type: Type): boolean {
  return type.kind === 'Nullable';
}

/** The name used in diagnostics. */
export function formatType(type: Type): string {
  switch (type.kind) {
    case 'Int':
    case 'Float':
    case 'String':
    case 'Bool':
    case 'Unit':
    case 'Nil':
    case 'Range':
      return type.kind;
    case 'Error':
      return '<error>';
    case 'List':
      return `List<${formatType(type.element)}>`;
    case 'Map':
      return `Map<${formatType(type.key)}, ${formatType(type.value)}>`;
    case 'MapEntry':
      return `MapEntry<${formatType(type.key)}, ${formatType(type.value)}>`;
    case 'Struct':
    case 'Enum':
      return type.name;
    case 'Nullable':
      return `${formatType(type.base)}?`;
    case 'Function':
      return `fn(${type.parameters.map(formatType).join(', ')}) -> ${formatType(type.returnType)}`;
  }
}

/** Structural equality, nominal for structs and enums. */
export function sameType(left: Type, right: Type): boolean {
  if (left === right) return true;
  if (left.kind !== right.kind) return false;
  switch (left.kind) {
    case 'List':
      return sameType(left.element, (right as ListType).element);
    case 'Map':
      return (
        sameType(left.key, (right as MapType).key) && sameType(left.value, (right as MapType).value)
      );
    case 'MapEntry':
      return (
        sameType(left.key, (right as MapEntryType).key) &&
        sameType(left.value, (right as MapEntryType).value)
      );
    case 'Struct':
      return left.symbolId === (right as StructType).symbolId;
    case 'Enum':
      return left.symbolId === (right as EnumType).symbolId;
    case 'Nullable':
      return sameType(left.base, (right as NullableType).base);
    case 'Function': {
      const other = right as FunctionType;
      if (left.parameters.length !== other.parameters.length) return false;
      return (
        left.parameters.every((parameter, index) =>
          sameType(parameter, other.parameters[index]!),
        ) && sameType(left.returnType, other.returnType)
      );
    }
    default:
      return true;
  }
}

/**
 * Assignability (`TYPES.md` §3).
 *
 * - `Error` is compatible with everything, in both directions, to stop cascades.
 * - `nil` is assignable only to a nullable type.
 * - `T` is assignable to `T?`; `T?` is never assignable to `T` without narrowing.
 * - `Int` and `Float` do not convert implicitly (`VSC3012` is reported by the caller).
 * - Collections are invariant: `List<Int>` and `List<Float>` are different types, because a list
 *   can be mutated through either binding.
 */
export function isAssignable(from: Type, to: Type): boolean {
  if (from.kind === 'Error' || to.kind === 'Error') return true;
  if (sameType(from, to)) return true;

  if (from.kind === 'Nil') return to.kind === 'Nullable';
  if (to.kind === 'Nullable') {
    return isAssignable(from, to.base);
  }
  if (from.kind === 'Nullable') return false;

  return false;
}

/** True when the two types are different numeric primitives, which VScript never converts. */
export function isImplicitNumericConversion(from: Type, to: Type): boolean {
  const numeric = (type: Type): boolean => type.kind === 'Int' || type.kind === 'Float';
  return numeric(from) && numeric(to) && from.kind !== to.kind;
}

/** True when `type` is nullable or `nil`, i.e. may hold no value. */
export function isMaybeNil(type: Type): boolean {
  return type.kind === 'Nullable' || type.kind === 'Nil' || type.kind === 'Error';
}

/** Types a map key may have (`STDLIB.md` §1.2). */
export function isValidMapKey(type: Type): boolean {
  switch (type.kind) {
    case 'Int':
    case 'Float':
    case 'String':
    case 'Bool':
    case 'Enum':
      return true;
    case 'Error':
      return true;
    default:
      return false;
  }
}
