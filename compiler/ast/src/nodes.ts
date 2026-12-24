/**
 * VScript abstract syntax tree, 0.1.
 *
 * The AST is the contract between the parser and every later stage (resolver, checker, bytecode
 * compiler, formatter, language server). Two rules keep that contract usable:
 *
 *  1. Every node carries a `span` covering exactly the source text it was built from.
 *  2. Nodes are plain immutable data with a string `kind`. No methods, no hidden state, so a node
 *     can be serialised, compared and copied without surprises.
 *
 * Parentheses are not nodes: the parser drops them and widens the inner expression's span to
 * cover them, so a span still points at real source text and the formatter can re-insert
 * parentheses from precedence.
 *
 * The tree contains only what the parser could prove from the grammar. Semantic questions such as
 * "is this assignment target mutable" belong to the checker, so `AssignmentExpression` accepts any
 * expression as a target here.
 *
 * Two nodes exist only for error recovery: `ErrorExpression` and `ErrorStatement`. A tree that
 * contains one was produced from a file with syntax errors, and `ParseResult.hasErrors` is true.
 */

import type { SourceSpan } from '@vscript/lexer';

/** Fields shared by every node. */
export interface NodeBase {
  readonly span: SourceSpan;
}

// --- expressions ----------------------------------------------------------------------------

export interface IntLiteral extends NodeBase {
  readonly kind: 'IntLiteral';
  /** The exact source text, without separators removed. */
  readonly raw: string;
  readonly value: bigint;
}

export interface FloatLiteral extends NodeBase {
  readonly kind: 'FloatLiteral';
  readonly raw: string;
  readonly value: number;
}

export interface StringLiteral extends NodeBase {
  readonly kind: 'StringLiteral';
  readonly raw: string;
  readonly value: string;
}

export interface BooleanLiteral extends NodeBase {
  readonly kind: 'BooleanLiteral';
  readonly value: boolean;
}

export interface NilLiteral extends NodeBase {
  readonly kind: 'NilLiteral';
}

export interface Identifier extends NodeBase {
  readonly kind: 'Identifier';
  readonly name: string;
}

export interface ListLiteral extends NodeBase {
  readonly kind: 'ListLiteral';
  readonly elements: readonly Expression[];
}

export interface MapEntry extends NodeBase {
  readonly kind: 'MapEntry';
  readonly key: Expression;
  readonly value: Expression;
}

export interface MapLiteral extends NodeBase {
  readonly kind: 'MapLiteral';
  readonly entries: readonly MapEntry[];
}

export interface StructFieldInitializer extends NodeBase {
  readonly kind: 'StructFieldInitializer';
  readonly name: string;
  readonly value: Expression;
}

export interface StructLiteral extends NodeBase {
  readonly kind: 'StructLiteral';
  readonly typeName: string;
  readonly typeSpan: SourceSpan;
  readonly fields: readonly StructFieldInitializer[];
}

/** Unary '-' or '!'. */
export interface UnaryExpression extends NodeBase {
  readonly kind: 'UnaryExpression';
  readonly operator: '-' | '!';
  readonly operand: Expression;
}

/** Every binary operator of the grammar, including the two range operators. */
export type BinaryOperator =
  '+' | '-' | '*' | '/' | '%' | '==' | '!=' | '<' | '<=' | '>' | '>=' | '&&' | '||' | '..' | '..=';

export interface BinaryExpression extends NodeBase {
  readonly kind: 'BinaryExpression';
  readonly operator: BinaryOperator;
  readonly left: Expression;
  readonly right: Expression;
}

/** Compound assignment operators. '=' is plain assignment. */
export type AssignmentOperator = '=' | '+=' | '-=' | '*=' | '/=' | '%=';

export interface AssignmentExpression extends NodeBase {
  readonly kind: 'AssignmentExpression';
  readonly operator: AssignmentOperator;
  readonly target: Expression;
  readonly value: Expression;
}

export interface CallArgument extends NodeBase {
  readonly kind: 'CallArgument';
  /** The label of a named argument, as in `scaled(by: 2)`, or undefined for a positional one. */
  readonly label: string | undefined;
  readonly labelSpan: SourceSpan | undefined;
  readonly value: Expression;
}

export interface CallExpression extends NodeBase {
  readonly kind: 'CallExpression';
  readonly callee: Expression;
  readonly arguments: readonly CallArgument[];
}

export interface MemberExpression extends NodeBase {
  readonly kind: 'MemberExpression';
  readonly object: Expression;
  readonly property: string;
  readonly propertySpan: SourceSpan;
}

export interface IndexExpression extends NodeBase {
  readonly kind: 'IndexExpression';
  readonly object: Expression;
  readonly index: Expression;
}

/** Placeholder produced when an expression could not be parsed. Never appears in a clean tree. */
export interface ErrorExpression extends NodeBase {
  readonly kind: 'ErrorExpression';
}

export type Expression =
  | IntLiteral
  | FloatLiteral
  | StringLiteral
  | BooleanLiteral
  | NilLiteral
  | Identifier
  | ListLiteral
  | MapLiteral
  | StructLiteral
  | UnaryExpression
  | BinaryExpression
  | AssignmentExpression
  | CallExpression
  | MemberExpression
  | IndexExpression
  | ErrorExpression;

// --- types ----------------------------------------------------------------------------------

export interface NamedType extends NodeBase {
  readonly kind: 'NamedType';
  readonly name: string;
  readonly nameSpan: SourceSpan;
  readonly typeArguments: readonly TypeExpression[];
}

export interface NullableType extends NodeBase {
  readonly kind: 'NullableType';
  readonly base: TypeExpression;
}

export interface FunctionType extends NodeBase {
  readonly kind: 'FunctionType';
  readonly parameterTypes: readonly TypeExpression[];
  readonly returnType: TypeExpression | undefined;
}

/** Placeholder produced when a type annotation could not be parsed. */
export interface ErrorType extends NodeBase {
  readonly kind: 'ErrorType';
}

export type TypeExpression = NamedType | NullableType | FunctionType | ErrorType;

// --- declarations and statements ------------------------------------------------------------

export interface ImportDeclaration extends NodeBase {
  readonly kind: 'ImportDeclaration';
  readonly specifier: string;
  readonly specifierSpan: SourceSpan;
  readonly alias: string;
  readonly aliasSpan: SourceSpan;
}

export interface Parameter extends NodeBase {
  readonly kind: 'Parameter';
  readonly name: string;
  readonly nameSpan: SourceSpan;
  readonly type: TypeExpression;
}

export interface FunctionDeclaration extends NodeBase {
  readonly kind: 'FunctionDeclaration';
  readonly name: string;
  readonly nameSpan: SourceSpan;
  readonly parameters: readonly Parameter[];
  readonly returnType: TypeExpression | undefined;
  readonly body: Block;
  readonly isExported: boolean;
}

export interface FieldDeclaration extends NodeBase {
  readonly kind: 'FieldDeclaration';
  readonly name: string;
  readonly nameSpan: SourceSpan;
  readonly type: TypeExpression;
}

export type StructMember = FieldDeclaration | FunctionDeclaration;

export interface StructDeclaration extends NodeBase {
  readonly kind: 'StructDeclaration';
  readonly name: string;
  readonly nameSpan: SourceSpan;
  readonly members: readonly StructMember[];
  readonly isExported: boolean;
}

export interface EnumMember extends NodeBase {
  readonly kind: 'EnumMember';
  readonly name: string;
  readonly nameSpan: SourceSpan;
}

export interface EnumDeclaration extends NodeBase {
  readonly kind: 'EnumDeclaration';
  readonly name: string;
  readonly nameSpan: SourceSpan;
  readonly members: readonly EnumMember[];
  readonly isExported: boolean;
}

export interface VariableDeclaration extends NodeBase {
  readonly kind: 'VariableDeclaration';
  /** 'let' is immutable, 'var' is mutable. */
  readonly keyword: 'let' | 'var';
  readonly name: string;
  readonly nameSpan: SourceSpan;
  readonly typeAnnotation: TypeExpression | undefined;
  readonly initializer: Expression | undefined;
}

export interface ConstantDeclaration extends NodeBase {
  readonly kind: 'ConstantDeclaration';
  readonly name: string;
  readonly nameSpan: SourceSpan;
  readonly typeAnnotation: TypeExpression;
  readonly value: Expression;
  readonly isExported: boolean;
}

export interface Block extends NodeBase {
  readonly kind: 'Block';
  readonly statements: readonly Statement[];
}

export interface IfStatement extends NodeBase {
  readonly kind: 'IfStatement';
  readonly condition: Expression;
  readonly thenBlock: Block;
  /** A Block, or another IfStatement for `else if`. */
  readonly elseBranch: Block | IfStatement | undefined;
}

export interface WhileStatement extends NodeBase {
  readonly kind: 'WhileStatement';
  readonly condition: Expression;
  readonly body: Block;
}

export interface ForStatement extends NodeBase {
  readonly kind: 'ForStatement';
  readonly bindingName: string;
  readonly bindingSpan: SourceSpan;
  readonly iterable: Expression;
  readonly body: Block;
}

export interface ReturnStatement extends NodeBase {
  readonly kind: 'ReturnStatement';
  readonly value: Expression | undefined;
}

export interface BreakStatement extends NodeBase {
  readonly kind: 'BreakStatement';
}

export interface ContinueStatement extends NodeBase {
  readonly kind: 'ContinueStatement';
}

export interface ThrowStatement extends NodeBase {
  readonly kind: 'ThrowStatement';
  readonly value: Expression;
}

export interface CatchParameter extends NodeBase {
  readonly kind: 'CatchParameter';
  readonly name: string;
  readonly nameSpan: SourceSpan;
  readonly type: TypeExpression | undefined;
}

export interface TryStatement extends NodeBase {
  readonly kind: 'TryStatement';
  readonly tryBlock: Block;
  readonly catchParameter: CatchParameter | undefined;
  readonly catchBlock: Block;
}

export interface ExpressionStatement extends NodeBase {
  readonly kind: 'ExpressionStatement';
  readonly expression: Expression;
}

/** Placeholder produced when a statement could not be parsed. Never appears in a clean tree. */
export interface ErrorStatement extends NodeBase {
  readonly kind: 'ErrorStatement';
}

export type Statement =
  | VariableDeclaration
  | ConstantDeclaration
  | FunctionDeclaration
  | StructDeclaration
  | EnumDeclaration
  | Block
  | IfStatement
  | WhileStatement
  | ForStatement
  | ReturnStatement
  | BreakStatement
  | ContinueStatement
  | ThrowStatement
  | TryStatement
  | ExpressionStatement
  | ErrorStatement;

/** Declarations that may appear at module top level. */
export type TopLevelDeclaration =
  FunctionDeclaration | StructDeclaration | EnumDeclaration | ConstantDeclaration;

export interface Program extends NodeBase {
  readonly kind: 'Program';
  readonly imports: readonly ImportDeclaration[];
  readonly declarations: readonly TopLevelDeclaration[];
}

/** Any AST node. */
export type AstNode =
  | Program
  | ImportDeclaration
  | TopLevelDeclaration
  | Statement
  | Expression
  | TypeExpression
  | Parameter
  | FieldDeclaration
  | EnumMember
  | MapEntry
  | StructFieldInitializer
  | CallArgument
  | CatchParameter;
