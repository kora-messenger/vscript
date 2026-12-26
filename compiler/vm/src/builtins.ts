/**
 * The standard library at run time.
 *
 * Every entry here has a signature in specification/STDLIB.md. A method receives its receiver as
 * argument zero, exactly as the compiler emits it. Arity and receiver checks are repeated here
 * because bytecode is validated structurally, not by type, so the VM must not trust it.
 */

/* eslint-disable @typescript-eslint/explicit-function-return-type --
 * Every entry below is contextually typed by Map<string, Builtin>, so the return type of each
 * implementation is already fixed by the table's type and cannot drift. */

import { DiagnosticCode } from '@vscript/lexer';

import { RuntimeFault } from './errors.js';
import {
  I64_MAX,
  I64_MIN,
  NIL,
  UNIT,
  boolValue,
  display,
  equals,
  floatValue,
  intValue,
  listValue,
  mapEntryValue,
  mapKey,
  stringValue,
  typeName,
  type MapEntryValue,
  type Value,
} from './values.js';

export interface BuiltinHost {
  /** Append to captured standard output and notify the host callback. */
  write(text: string): void;
  /** Append to captured standard error and notify the host callback. */
  writeError(text: string): void;
  allocate(count: number): void;
}

export type Builtin = (args: readonly Value[], host: BuiltinHost) => Value;

function fault(code: string, message: string): never {
  throw new RuntimeFault(code, message);
}

function arity(name: string, args: readonly Value[], expected: number): void {
  if (args.length !== expected) {
    fault(
      DiagnosticCode.InvalidBytecode,
      `${name} expects ${expected} arguments, received ${args.length}`,
    );
  }
}

function expectKind<T extends Value['kind']>(
  name: string,
  value: Value | undefined,
  kind: T,
): Extract<Value, { kind: T }> {
  if (value === undefined || value.kind !== kind) {
    fault(
      DiagnosticCode.InvalidBytecode,
      `${name} expects a ${kind} argument, received ${value === undefined ? 'nothing' : typeName(value)}`,
    );
  }
  return value as Extract<Value, { kind: T }>;
}

function expectInt(name: string, value: Value | undefined): bigint {
  return expectKind(name, value, 'int').value;
}

/** A one-argument Float method. */
function floatMethod(
  name: string,
  args: readonly Value[],
  count: number,
  operation: (value: number) => number,
): Value {
  arity(name, args, count);
  return floatValue(operation(expectFloat(name, args[0])));
}

function expectFloat(name: string, value: Value | undefined): number {
  return expectKind(name, value, 'float').value;
}

function expectString(name: string, value: Value | undefined): string {
  return expectKind(name, value, 'string').value;
}

function checkIntRange(value: bigint, what: string): bigint {
  if (value < I64_MIN || value > I64_MAX) {
    fault(DiagnosticCode.IntegerOverflow, `${what} overflowed Int`);
  }
  return value;
}

/** Index into a list, rejecting anything outside it. */
function listIndex(name: string, list: readonly Value[], raw: bigint): number {
  if (raw < 0n || raw >= BigInt(list.length)) {
    fault(DiagnosticCode.IndexOutOfRange, `${name}: index ${raw.toString()} is out of range`);
  }
  return Number(raw);
}

function listOf(name: string, args: readonly Value[]): { items: Value[]; version: number } {
  const receiver = expectKind(name, args[0], 'list');
  return { items: receiver.items, version: receiver.version };
}

function mapOf(name: string, args: readonly Value[]): Map<string, MapEntryValue> {
  return expectKind(name, args[0], 'map').entries;
}

const BUILTINS: ReadonlyMap<string, Builtin> = new Map<string, Builtin>([
  [
    'print',
    (args, host) => {
      arity('print', args, 1);
      host.write(display(args[0] ?? NIL));
      return UNIT;
    },
  ],
  [
    'println',
    (args, host) => {
      arity('println', args, 1);
      host.write(`${display(args[0] ?? NIL)}\n`);
      return UNIT;
    },
  ],
  [
    'eprintln',
    (args, host) => {
      arity('eprintln', args, 1);
      host.writeError(`${display(args[0] ?? NIL)}\n`);
      return UNIT;
    },
  ],

  // Float intrinsics (STDLIB.md §4.3). The language cannot compute these from arithmetic alone.
  ['float.sqrt', (args) => floatMethod('Float.sqrt', args, 1, Math.sqrt)],
  ['float.sin', (args) => floatMethod('Float.sin', args, 1, Math.sin)],
  ['float.cos', (args) => floatMethod('Float.cos', args, 1, Math.cos)],
  ['float.tan', (args) => floatMethod('Float.tan', args, 1, Math.tan)],
  ['float.floor', (args) => floatMethod('Float.floor', args, 1, Math.floor)],
  ['float.ceil', (args) => floatMethod('Float.ceil', args, 1, Math.ceil)],
  ['float.round', (args) => floatMethod('Float.round', args, 1, Math.round)],
  ['float.trunc', (args) => floatMethod('Float.trunc', args, 1, Math.trunc)],
  [
    'float.pow',
    (args) => {
      arity('Float.pow', args, 2);
      return floatValue(
        Math.pow(expectFloat('Float.pow', args[0]), expectFloat('Float.pow', args[1])),
      );
    },
  ],

  // String
  [
    'string.length',
    (args) => {
      arity('String.length', args, 1);
      // Unicode scalar values, not UTF-16 code units.
      return intValue(BigInt([...expectString('String.length', args[0])].length));
    },
  ],
  [
    'string.isEmpty',
    (args) => {
      arity('String.isEmpty', args, 1);
      return boolValue(expectString('String.isEmpty', args[0]).length === 0);
    },
  ],
  [
    'string.contains',
    (args) => {
      arity('String.contains', args, 2);
      return boolValue(
        expectString('String.contains', args[0]).includes(expectString('String.contains', args[1])),
      );
    },
  ],
  [
    'string.startsWith',
    (args) => {
      arity('String.startsWith', args, 2);
      return boolValue(
        expectString('String.startsWith', args[0]).startsWith(
          expectString('String.startsWith', args[1]),
        ),
      );
    },
  ],
  [
    'string.endsWith',
    (args) => {
      arity('String.endsWith', args, 2);
      return boolValue(
        expectString('String.endsWith', args[0]).endsWith(expectString('String.endsWith', args[1])),
      );
    },
  ],
  [
    'string.toString',
    (args) => {
      arity('String.toString', args, 1);
      return stringValue(expectString('String.toString', args[0]));
    },
  ],

  [
    'string.toUpperCase',
    (args) => {
      arity('String.toUpperCase', args, 1);
      return stringValue(expectString('String.toUpperCase', args[0]).toUpperCase());
    },
  ],
  [
    'string.toLowerCase',
    (args) => {
      arity('String.toLowerCase', args, 1);
      return stringValue(expectString('String.toLowerCase', args[0]).toLowerCase());
    },
  ],
  [
    'string.trim',
    (args) => {
      arity('String.trim', args, 1);
      return stringValue(expectString('String.trim', args[0]).trim());
    },
  ],
  [
    'string.indexOf',
    (args) => {
      arity('String.indexOf', args, 2);
      return intValue(
        BigInt(
          expectString('String.indexOf', args[0]).indexOf(expectString('String.indexOf', args[1])),
        ),
      );
    },
  ],
  [
    'string.replace',
    (args) => {
      arity('String.replace', args, 3);
      const receiver = expectString('String.replace', args[0]);
      const from = expectString('String.replace', args[1]);
      if (from.length === 0) {
        fault(DiagnosticCode.InvalidBytecode, 'String.replace requires a non-empty pattern');
      }
      return stringValue(receiver.split(from).join(expectString('String.replace', args[2])));
    },
  ],
  [
    'string.split',
    (args) => {
      arity('String.split', args, 2);
      const receiver = expectString('String.split', args[0]);
      const separator = expectString('String.split', args[1]);
      const parts = separator.length === 0 ? [...receiver] : receiver.split(separator);
      return listValue(parts.map((part) => stringValue(part)));
    },
  ],
  [
    'string.substring',
    (args) => {
      arity('String.substring', args, 3);
      const receiver = expectString('String.substring', args[0]);
      const characters = [...receiver];
      const start = expectInt('String.substring', args[1]);
      const end = expectInt('String.substring', args[2]);
      if (start < 0n || end > BigInt(characters.length) || start > end) {
        fault(
          DiagnosticCode.IndexOutOfRange,
          `String.substring: ${start.toString()}..${end.toString()} is out of range for a string of ${characters.length}`,
        );
      }
      return stringValue(characters.slice(Number(start), Number(end)).join(''));
    },
  ],

  [
    'string.compareTo',
    (args) => {
      arity('String.compareTo', args, 2);
      const left = expectString('String.compareTo', args[0]);
      const right = expectString('String.compareTo', args[1]);
      return intValue(BigInt(left < right ? -1 : left > right ? 1 : 0));
    },
  ],

  // Int
  [
    'int.toString',
    (args) => {
      arity('Int.toString', args, 1);
      return stringValue(expectInt('Int.toString', args[0]).toString());
    },
  ],
  [
    'int.abs',
    (args) => {
      arity('Int.abs', args, 1);
      const value = expectInt('Int.abs', args[0]);
      if (value === I64_MIN) fault(DiagnosticCode.IntegerOverflow, 'Int.abs overflowed Int');
      return intValue(value < 0n ? -value : value);
    },
  ],
  [
    'int.min',
    (args) => {
      arity('Int.min', args, 2);
      const left = expectInt('Int.min', args[0]);
      const right = expectInt('Int.min', args[1]);
      return intValue(left < right ? left : right);
    },
  ],
  [
    'int.max',
    (args) => {
      arity('Int.max', args, 2);
      const left = expectInt('Int.max', args[0]);
      const right = expectInt('Int.max', args[1]);
      return intValue(left > right ? left : right);
    },
  ],
  [
    'int.toFloat',
    (args) => {
      arity('Int.toFloat', args, 1);
      return { kind: 'float', value: Number(expectInt('Int.toFloat', args[0])) };
    },
  ],

  // Float
  [
    'float.toString',
    (args) => {
      arity('Float.toString', args, 1);
      return stringValue(display(expectKind('Float.toString', args[0], 'float')));
    },
  ],
  [
    'float.abs',
    (args) => {
      arity('Float.abs', args, 1);
      return { kind: 'float', value: Math.abs(expectKind('Float.abs', args[0], 'float').value) };
    },
  ],
  [
    'float.toInt',
    (args) => {
      arity('Float.toInt', args, 1);
      const value = expectKind('Float.toInt', args[0], 'float').value;
      if (!Number.isFinite(value)) {
        fault(
          DiagnosticCode.FloatToIntOutOfRange,
          'Float.toInt received a value that is not finite',
        );
      }
      const truncated = Math.trunc(value);
      if (truncated < Number(I64_MIN) || truncated > Number(I64_MAX)) {
        fault(
          DiagnosticCode.FloatToIntOutOfRange,
          `Float.toInt: ${display(args[0] ?? NIL)} is out of range`,
        );
      }
      return intValue(BigInt(truncated));
    },
  ],

  // Bool
  [
    'bool.toString',
    (args) => {
      arity('Bool.toString', args, 1);
      return stringValue(expectKind('Bool.toString', args[0], 'bool').value ? 'true' : 'false');
    },
  ],

  // List
  [
    'list.length',
    (args) => {
      arity('List.length', args, 1);
      return intValue(BigInt(listOf('List.length', args).items.length));
    },
  ],
  [
    'list.isEmpty',
    (args) => {
      arity('List.isEmpty', args, 1);
      return boolValue(listOf('List.isEmpty', args).items.length === 0);
    },
  ],
  [
    'list.get',
    (args) => {
      arity('List.get', args, 2);
      const { items } = listOf('List.get', args);
      const index = expectInt('List.get', args[1]);
      return index < 0n || index >= BigInt(items.length) ? NIL : (items[Number(index)] ?? NIL);
    },
  ],
  [
    'list.contains',
    (args) => {
      arity('List.contains', args, 2);
      const { items } = listOf('List.contains', args);
      const needle = args[1] ?? NIL;
      return boolValue(items.some((item) => equals(item, needle)));
    },
  ],
  [
    'list.append',
    (args) => {
      arity('List.append', args, 2);
      const receiver = expectKind('List.append', args[0], 'list');
      receiver.items.push(args[1] ?? NIL);
      receiver.version += 1;
      return UNIT;
    },
  ],
  [
    'list.set',
    (args) => {
      arity('List.set', args, 3);
      const receiver = expectKind('List.set', args[0], 'list');
      const index = listIndex('List.set', receiver.items, expectInt('List.set', args[1]));
      receiver.items[index] = args[2] ?? NIL;
      receiver.version += 1;
      return UNIT;
    },
  ],
  [
    'list.removeAt',
    (args) => {
      arity('List.removeAt', args, 2);
      const receiver = expectKind('List.removeAt', args[0], 'list');
      const index = expectInt('List.removeAt', args[1]);
      if (index < 0n || index >= BigInt(receiver.items.length)) return NIL;
      const removed = receiver.items.splice(Number(index), 1);
      receiver.version += 1;
      return removed[0] ?? NIL;
    },
  ],

  // Map
  [
    'map.size',
    (args) => {
      arity('Map.size', args, 1);
      return intValue(BigInt(mapOf('Map.size', args).size));
    },
  ],
  [
    'map.isEmpty',
    (args) => {
      arity('Map.isEmpty', args, 1);
      return boolValue(mapOf('Map.isEmpty', args).size === 0);
    },
  ],
  [
    'map.get',
    (args) => {
      arity('Map.get', args, 2);
      const entries = mapOf('Map.get', args);
      return entries.get(mapKey(args[1] ?? NIL))?.value ?? NIL;
    },
  ],
  [
    'map.containsKey',
    (args) => {
      arity('Map.containsKey', args, 2);
      return boolValue(mapOf('Map.containsKey', args).has(mapKey(args[1] ?? NIL)));
    },
  ],
  [
    'map.entries',
    (args) => {
      arity('Map.entries', args, 1);
      const entries = mapOf('Map.entries', args);
      return listValue([...entries.values()].map((entry) => mapEntryValue(entry.key, entry.value)));
    },
  ],
  [
    'map.keys',
    (args) => {
      arity('Map.keys', args, 1);
      return listValue([...mapOf('Map.keys', args).values()].map((entry) => entry.key));
    },
  ],
  [
    'map.values',
    (args) => {
      arity('Map.values', args, 1);
      return listValue([...mapOf('Map.values', args).values()].map((entry) => entry.value));
    },
  ],
  [
    'map.set',
    (args) => {
      arity('Map.set', args, 3);
      const receiver = expectKind('Map.set', args[0], 'map');
      receiver.entries.set(mapKey(args[1] ?? NIL), { key: args[1] ?? NIL, value: args[2] ?? NIL });
      receiver.version += 1;
      return UNIT;
    },
  ],
  [
    'map.remove',
    (args) => {
      arity('Map.remove', args, 2);
      const receiver = expectKind('Map.remove', args[0], 'map');
      const key = mapKey(args[1] ?? NIL);
      const existing = receiver.entries.get(key);
      if (existing === undefined) return NIL;
      receiver.entries.delete(key);
      receiver.version += 1;
      return existing.value;
    },
  ],
]);

export function lookupBuiltin(name: string): Builtin | undefined {
  return BUILTINS.get(name);
}

/** Names the VM can dispatch, for the conformance test that compares them with STDLIB.md. */
export function builtinNames(): readonly string[] {
  return [...BUILTINS.keys()].sort();
}

void checkIntRange;
