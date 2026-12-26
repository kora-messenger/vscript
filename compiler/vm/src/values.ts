/**
 * Runtime values.
 *
 * Int is a 64-bit signed integer held as a bigint so overflow is detectable, Float is an IEEE
 * double, and every aggregate is a plain object the VM owns. Nothing here reaches the host.
 */

export const I64_MIN = -9223372036854775808n;
export const I64_MAX = 9223372036854775807n;

export interface MapEntryValue {
  readonly key: Value;
  readonly value: Value;
}

export type Value =
  | { readonly kind: 'int'; readonly value: bigint }
  | { readonly kind: 'float'; readonly value: number }
  | { readonly kind: 'string'; readonly value: string }
  | { readonly kind: 'bool'; readonly value: boolean }
  | { readonly kind: 'unit' }
  | { readonly kind: 'nil' }
  | { readonly kind: 'list'; readonly items: Value[]; version: number }
  | { readonly kind: 'map'; readonly entries: Map<string, MapEntryValue>; version: number }
  | {
      readonly kind: 'range';
      readonly start: bigint;
      readonly end: bigint;
      readonly inclusive: boolean;
    }
  | {
      readonly kind: 'struct';
      readonly structId: number;
      readonly name: string;
      readonly fields: Value[];
    }
  | { readonly kind: 'mapEntry'; readonly entry: MapEntryValue }
  | {
      readonly kind: 'enum';
      readonly enumId: number;
      readonly name: string;
      readonly memberIndex: number;
    }
  | { readonly kind: 'function'; readonly moduleIndex: number; readonly functionIndex: number }
  /** VM internal: produced only by IterInit, never by user code. */
  | {
      readonly kind: 'iterator';
      readonly source: Value;
      readonly index: number;
      readonly version: number;
      readonly current: bigint;
    };

export const UNIT: Value = { kind: 'unit' };
export const NIL: Value = { kind: 'nil' };

export const intValue = (value: bigint): Value => ({ kind: 'int', value });
export const floatValue = (value: number): Value => ({ kind: 'float', value });
export const stringValue = (value: string): Value => ({ kind: 'string', value });
export const boolValue = (value: boolean): Value => ({ kind: 'bool', value });
export const listValue = (items: Value[] = []): Value => ({ kind: 'list', items, version: 0 });
export const mapValue = (): Value => ({ kind: 'map', entries: new Map(), version: 0 });
export const rangeValue = (start: bigint, end: bigint, inclusive: boolean): Value => ({
  kind: 'range',
  start,
  end,
  inclusive,
});
export const structValue = (structId: number, name: string, fields: Value[]): Value => ({
  kind: 'struct',
  structId,
  name,
  fields,
});
export const mapEntryValue = (key: Value, value: Value): Value => ({
  kind: 'mapEntry',
  entry: { key, value },
});
export const enumValue = (enumId: number, name: string, memberIndex: number): Value => ({
  kind: 'enum',
  enumId,
  name,
  memberIndex,
});
export const functionValue = (moduleIndex: number, functionIndex: number): Value => ({
  kind: 'function',
  moduleIndex,
  functionIndex,
});

/** The name a program sees in diagnostics. */
export function typeName(value: Value): string {
  switch (value.kind) {
    case 'int':
      return 'Int';
    case 'float':
      return 'Float';
    case 'string':
      return 'String';
    case 'bool':
      return 'Bool';
    case 'unit':
      return 'Unit';
    case 'nil':
      return 'nil';
    case 'list':
      return 'List';
    case 'map':
      return 'Map';
    case 'range':
      return 'Range';
    case 'struct':
      return value.name;
    case 'mapEntry':
      return 'MapEntry';
    case 'enum':
      return value.name;
    case 'function':
      return 'function';
    case 'iterator':
      return 'iterator';
  }
}

/** A Float prints with a decimal point so it never reads back as an Int. */
export function formatFloat(value: number): string {
  if (Number.isNaN(value)) return 'NaN';
  if (value === Number.POSITIVE_INFINITY) return 'Infinity';
  if (value === Number.NEGATIVE_INFINITY) return '-Infinity';
  const text = String(value);
  return text.includes('.') || text.includes('e') || text.includes('E') ? text : `${text}.0`;
}

export function display(value: Value): string {
  switch (value.kind) {
    case 'int':
      return value.value.toString();
    case 'float':
      return formatFloat(value.value);
    case 'string':
      return value.value;
    case 'bool':
      return value.value ? 'true' : 'false';
    case 'unit':
      return 'unit';
    case 'nil':
      return 'nil';
    case 'list':
      return `[${value.items.map(display).join(', ')}]`;
    case 'map': {
      const parts = [...value.entries.values()].map(
        (entry) => `${display(entry.key)}: ${display(entry.value)}`,
      );
      return `Map { ${parts.join(', ')} }`;
    }
    case 'range':
      return `${value.start.toString()}..${value.inclusive ? '=' : ''}${value.end.toString()}`;
    case 'struct':
      return `${value.name} { ${value.fields.map(display).join(', ')} }`;
    case 'mapEntry':
      return `${display(value.entry.key)}: ${display(value.entry.value)}`;
    case 'enum':
      return value.name;
    case 'function':
      return '<function>';
    case 'iterator':
      return '<iterator>';
  }
}

/** Structural equality. Aggregates compare by content so programs behave predictably. */
export function equals(left: Value, right: Value): boolean {
  if (left.kind !== right.kind) return false;
  switch (left.kind) {
    case 'int':
      return left.value === (right as { value: bigint }).value;
    case 'float':
      return left.value === (right as { value: number }).value;
    case 'string':
      return left.value === (right as { value: string }).value;
    case 'bool':
      return left.value === (right as { value: boolean }).value;
    case 'unit':
    case 'nil':
      return true;
    case 'list': {
      const other = right as { items: Value[] };
      return (
        left.items.length === other.items.length &&
        left.items.every((item, index) => {
          const counterpart = other.items[index];
          return counterpart !== undefined && equals(item, counterpart);
        })
      );
    }
    case 'map': {
      const other = right as { entries: Map<string, MapEntryValue> };
      if (left.entries.size !== other.entries.size) return false;
      for (const [key, entry] of left.entries) {
        const counterpart = other.entries.get(key);
        if (counterpart === undefined || !equals(entry.value, counterpart.value)) return false;
      }
      return true;
    }
    case 'range':
      return (
        left.start === (right as { start: bigint }).start &&
        left.end === (right as { end: bigint }).end &&
        left.inclusive === (right as { inclusive: boolean }).inclusive
      );
    case 'struct': {
      const other = right as { structId: number; fields: Value[] };
      return (
        left.structId === other.structId &&
        left.fields.length === other.fields.length &&
        left.fields.every((field, index) => {
          const counterpart = other.fields[index];
          return counterpart !== undefined && equals(field, counterpart);
        })
      );
    }
    case 'enum': {
      const other = right as { enumId: number; memberIndex: number };
      return left.enumId === other.enumId && left.memberIndex === other.memberIndex;
    }
    case 'mapEntry':
      return (
        equals(left.entry.key, (right as { entry: MapEntryValue }).entry.key) &&
        equals(left.entry.value, (right as { entry: MapEntryValue }).entry.value)
      );
    case 'function': {
      const other = right as { moduleIndex: number; functionIndex: number };
      return left.moduleIndex === other.moduleIndex && left.functionIndex === other.functionIndex;
    }
    case 'iterator':
      return left === right;
  }
}

/** A stable key for map lookups. Map keys are limited to scalar and enum types. */
export function mapKey(value: Value): string {
  switch (value.kind) {
    case 'int':
      return `i:${value.value.toString()}`;
    case 'float':
      return `f:${Object.is(value.value, -0) ? '0' : String(value.value)}`;
    case 'string':
      return `s:${value.value}`;
    case 'bool':
      return `b:${value.value ? '1' : '0'}`;
    case 'enum':
      return `e:${value.enumId}:${value.memberIndex}`;
    default:
      return `x:${display(value)}`;
  }
}
