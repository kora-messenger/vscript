/**
 * The VScript intermediate representation.
 *
 * The IR is the boundary between analysis and code generation. It is lowered: constructs the AST
 * expresses in several ways (a for loop, a compound assignment, a method call) appear here in
 * exactly one form, and every node carries the type the checker computed, so code generation never
 * has to ask a question about types.
 *
 * Design rules (ADR 0015):
 *  - every node keeps the SourceSpan of the syntax it came from;
 *  - every declaration keeps the resolver symbolId, so later stages can correlate;
 *  - types are the checker Type, not a parallel type model;
 *  - nothing here is executable: the IR has no evaluation semantics of its own.
 */

import type { Type } from '@vscript/checker';
import type { SourceSpan } from '@vscript/lexer';

export interface IrNode {
  readonly span: SourceSpan;
}

/** A folded constant value. Constant declarations are evaluated during lowering. */
export type IrConstantValue =
  | { readonly kind: 'Int'; readonly value: bigint }
  | { readonly kind: 'Float'; readonly value: number }
  | { readonly kind: 'String'; readonly value: string }
  | { readonly kind: 'Bool'; readonly value: boolean }
  | { readonly kind: 'Nil' }
  | { readonly kind: 'List'; readonly items: readonly IrConstantValue[] }
  | {
      readonly kind: 'Map';
      readonly entries: readonly (readonly [IrConstantValue, IrConstantValue])[];
    }
  | {
      readonly kind: 'Struct';
      readonly structId: number;
      readonly fields: readonly (readonly [string, IrConstantValue])[];
    };

export interface IrImport extends IrNode {
  readonly specifier: string;
  readonly alias: string;
  readonly moduleId: string | undefined;
}

export interface IrStructField {
  readonly name: string;
  readonly index: number;
  readonly type: Type;
}

export interface IrStruct {
  readonly symbolId: number;
  readonly name: string;
  readonly moduleId: string;
  readonly fields: readonly IrStructField[];
  readonly span: SourceSpan;
}

export interface IrEnum {
  readonly symbolId: number;
  readonly name: string;
  readonly moduleId: string;
  readonly members: readonly string[];
  readonly span: SourceSpan;
}

export interface IrLocal {
  readonly slot: number;
  readonly name: string;
  readonly symbolId: number;
  readonly type: Type;
  readonly mutable: boolean;
}

export interface IrFunction {
  readonly symbolId: number;
  readonly name: string;
  readonly parameters: readonly IrLocal[];
  readonly locals: readonly IrLocal[];
  readonly returnType: Type;
  readonly body: IrBlock;
  readonly isMethod: boolean;
  readonly ownerStructId: number | undefined;
  readonly span: SourceSpan;
}

export type IrPlace =
  | {
      readonly kind: 'LocalPlace';
      readonly slot: number;
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'FieldPlace';
      readonly object: IrExpression;
      readonly fieldIndex: number;
      readonly fieldName: string;
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'IndexPlace';
      readonly object: IrExpression;
      readonly index: IrExpression;
      readonly type: Type;
      readonly span: SourceSpan;
    };

export type IrBinaryOperator =
  'Add' | 'Sub' | 'Mul' | 'Div' | 'Mod' | 'Eq' | 'Ne' | 'Lt' | 'Le' | 'Gt' | 'Ge' | 'And' | 'Or';

export type IrUnaryOperator = 'Neg' | 'Not';

export type IrBuiltin =
  | 'print'
  | 'println'
  | 'eprintln'
  | 'string.length'
  | 'string.isEmpty'
  | 'string.contains'
  | 'string.startsWith'
  | 'string.endsWith'
  | 'string.toInt'
  | 'int.toString'
  | 'int.abs'
  | 'int.min'
  | 'int.max'
  | 'int.toFloat'
  | 'float.toString'
  | 'float.toInt'
  | 'float.abs'
  | 'bool.toString'
  | 'list.length'
  | 'list.isEmpty'
  | 'list.append'
  | 'list.get'
  | 'list.set'
  | 'list.contains'
  | 'list.removeAt'
  | 'map.size'
  | 'map.isEmpty'
  | 'map.get'
  | 'map.set'
  | 'map.containsKey'
  | 'map.remove'
  | 'map.keys'
  | 'map.values'
  | 'map.entries';

export type IrExpression =
  | {
      readonly kind: 'Constant';
      readonly value: IrConstantValue;
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'Local';
      readonly slot: number;
      readonly name: string;
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | { readonly kind: 'Self'; readonly type: Type; readonly span: SourceSpan }
  | {
      readonly kind: 'FunctionRef';
      readonly symbolId: number;
      readonly name: string;
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'Binary';
      readonly operator: IrBinaryOperator;
      readonly left: IrExpression;
      readonly right: IrExpression;
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'Unary';
      readonly operator: IrUnaryOperator;
      readonly operand: IrExpression;
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'Call';
      readonly callee: IrExpression;
      readonly calleeSymbolId: number | undefined;
      readonly arguments: readonly IrExpression[];
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'BuiltinCall';
      readonly builtin: IrBuiltin;
      readonly receiver: IrExpression | undefined;
      readonly arguments: readonly IrExpression[];
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'Member';
      readonly object: IrExpression;
      readonly fieldIndex: number;
      readonly fieldName: string;
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'Index';
      readonly object: IrExpression;
      readonly index: IrExpression;
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'List';
      readonly elements: readonly IrExpression[];
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'Map';
      readonly entries: readonly (readonly [IrExpression, IrExpression])[];
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'Struct';
      readonly structId: number;
      readonly structName: string;
      readonly values: readonly IrExpression[];
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'EnumMember';
      readonly enumId: number;
      readonly enumName: string;
      readonly memberIndex: number;
      readonly memberName: string;
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'Convert';
      readonly target: 'Int' | 'Float' | 'String';
      readonly operand: IrExpression;
      readonly type: Type;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'Range';
      readonly start: IrExpression;
      readonly end: IrExpression;
      readonly inclusive: boolean;
      readonly type: Type;
      readonly span: SourceSpan;
    };

export type IrStatement =
  | {
      readonly kind: 'Let';
      readonly slot: number;
      readonly initializer: IrExpression | undefined;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'Assign';
      readonly place: IrPlace;
      readonly value: IrExpression;
      /** Set for compound assignment (a += b); the code generator reads, combines and stores. */
      readonly operator: IrBinaryOperator | undefined;
      readonly span: SourceSpan;
    }
  | { readonly kind: 'Emit'; readonly expression: IrExpression; readonly span: SourceSpan }
  | {
      readonly kind: 'Block';
      readonly statements: readonly IrStatement[];
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'If';
      readonly condition: IrExpression;
      readonly thenBlock: IrBlock;
      readonly elseBlock: IrBlock | undefined;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'While';
      readonly condition: IrExpression;
      readonly body: IrBlock;
      readonly span: SourceSpan;
    }
  | {
      readonly kind: 'For';
      readonly iteratorSlot: number;
      readonly bindingSlot: number;
      readonly iterable: IrExpression;
      readonly body: IrBlock;
      readonly span: SourceSpan;
    }
  | { readonly kind: 'Return'; readonly value: IrExpression | undefined; readonly span: SourceSpan }
  | { readonly kind: 'Throw'; readonly value: IrExpression; readonly span: SourceSpan }
  | {
      readonly kind: 'Try';
      readonly body: IrBlock;
      readonly catchSlot: number | undefined;
      readonly catchBody: IrBlock;
      readonly span: SourceSpan;
    }
  | { readonly kind: 'Break'; readonly span: SourceSpan }
  | { readonly kind: 'Continue'; readonly span: SourceSpan };

export interface IrBlock extends IrNode {
  readonly statements: readonly IrStatement[];
}

export interface IrConstantDeclaration {
  readonly symbolId: number;
  readonly name: string;
  readonly type: Type;
  readonly value: IrConstantValue;
  readonly span: SourceSpan;
}

export interface IrModule {
  readonly id: string;
  readonly path: string;
  readonly imports: readonly IrImport[];
  readonly constants: readonly IrConstantDeclaration[];
  readonly structs: readonly IrStruct[];
  readonly enums: readonly IrEnum[];
  readonly functions: readonly IrFunction[];
  readonly entry: string | undefined;
  readonly span: SourceSpan;
}

export interface IrProgram {
  /** Modules in dependency-first order, which is also their index order. */
  readonly modules: readonly IrModule[];
  readonly entryModule: number | undefined;
}
