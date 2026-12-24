/**
 * Render an AST as an indented tree.
 *
 * Used by `vsc-parse` and by tests that want to compare a whole program shape in one assertion.
 * The format is stable enough to diff but is not a serialisation format: use the node objects for
 * anything a tool depends on.
 */

import type {
  AstNode,
  Block,
  Expression,
  FunctionDeclaration,
  MapEntry,
  Program,
  Statement,
  StructMember,
  TopLevelDeclaration,
  TypeExpression,
} from './nodes.js';

/** Render a program as an indented tree, one node per line. */
export function dumpProgram(program: Program): string {
  const lines: string[] = [];
  dump(program, 0, lines);
  return lines.join('\n');
}

function indent(depth: number): string {
  return '  '.repeat(depth);
}

function push(lines: string[], depth: number, text: string): void {
  lines.push(`${indent(depth)}${text}`);
}

function dump(node: AstNode, depth: number, lines: string[]): void {
  switch (node.kind) {
    case 'Program':
      push(lines, depth, 'Program');
      for (const decl of node.imports) {
        dump(decl, depth + 1, lines);
      }
      for (const decl of node.declarations) {
        dump(decl, depth + 1, lines);
      }
      return;

    case 'ImportDeclaration':
      push(lines, depth, `Import "${node.specifier}" as ${node.alias}`);
      return;

    case 'FunctionDeclaration':
      dumpFunction(node, depth, lines);
      return;

    case 'StructDeclaration':
      push(lines, depth, `${exported(node.isExported)}Struct ${node.name}`);
      for (const member of node.members) {
        dumpStructMember(member, depth + 1, lines);
      }
      return;

    case 'EnumDeclaration':
      push(lines, depth, `${exported(node.isExported)}Enum ${node.name}`);
      for (const member of node.members) {
        push(lines, depth + 1, `Member ${member.name}`);
      }
      return;

    case 'ConstantDeclaration':
      push(
        lines,
        depth,
        `${exported(node.isExported)}Constant ${node.name}: ${typeText(node.typeAnnotation)}`,
      );
      dump(node.value, depth + 1, lines);
      return;

    case 'FieldDeclaration':
      push(lines, depth, `Field ${node.name}: ${typeText(node.type)}`);
      return;

    case 'VariableDeclaration': {
      const annotation =
        node.typeAnnotation === undefined ? '' : `: ${typeText(node.typeAnnotation)}`;
      push(lines, depth, `${node.keyword} ${node.name}${annotation}`);
      if (node.initializer !== undefined) {
        dump(node.initializer, depth + 1, lines);
      }
      return;
    }

    case 'Block':
      dumpBlock(node, depth, lines);
      return;

    case 'IfStatement':
      push(lines, depth, 'If');
      dump(node.condition, depth + 1, lines);
      push(lines, depth + 1, 'Then');
      dumpBlock(node.thenBlock, depth + 2, lines);
      if (node.elseBranch !== undefined) {
        push(lines, depth + 1, 'Else');
        dump(node.elseBranch, depth + 2, lines);
      }
      return;

    case 'WhileStatement':
      push(lines, depth, 'While');
      dump(node.condition, depth + 1, lines);
      dumpBlock(node.body, depth + 1, lines);
      return;

    case 'ForStatement':
      push(lines, depth, `For ${node.bindingName} in`);
      dump(node.iterable, depth + 1, lines);
      dumpBlock(node.body, depth + 1, lines);
      return;

    case 'ReturnStatement':
      push(lines, depth, 'Return');
      if (node.value !== undefined) {
        dump(node.value, depth + 1, lines);
      }
      return;

    case 'BreakStatement':
      push(lines, depth, 'Break');
      return;

    case 'ContinueStatement':
      push(lines, depth, 'Continue');
      return;

    case 'ThrowStatement':
      push(lines, depth, 'Throw');
      dump(node.value, depth + 1, lines);
      return;

    case 'TryStatement': {
      push(lines, depth, 'Try');
      dumpBlock(node.tryBlock, depth + 1, lines);
      const parameter =
        node.catchParameter === undefined
          ? ''
          : ` ${node.catchParameter.name}${
              node.catchParameter.type === undefined
                ? ''
                : `: ${typeText(node.catchParameter.type)}`
            }`;
      push(lines, depth, `Catch${parameter}`);
      dumpBlock(node.catchBlock, depth + 1, lines);
      return;
    }

    case 'ExpressionStatement':
      dump(node.expression, depth, lines);
      return;

    case 'ErrorStatement':
      push(lines, depth, '<error statement>');
      return;

    case 'IntLiteral':
      push(lines, depth, `Int ${node.raw}`);
      return;

    case 'FloatLiteral':
      push(lines, depth, `Float ${node.raw}`);
      return;

    case 'StringLiteral':
      push(lines, depth, `String ${JSON.stringify(node.value)}`);
      return;

    case 'BooleanLiteral':
      push(lines, depth, `Bool ${node.value ? 'true' : 'false'}`);
      return;

    case 'NilLiteral':
      push(lines, depth, 'Nil');
      return;

    case 'Identifier':
      push(lines, depth, `Identifier ${node.name}`);
      return;

    case 'ListLiteral':
      push(lines, depth, `List ${node.elements.length}`);
      for (const element of node.elements) {
        dump(element, depth + 1, lines);
      }
      return;

    case 'MapLiteral':
      push(lines, depth, `Map ${node.entries.length}`);
      for (const entry of node.entries) {
        dumpMapEntry(entry, depth + 1, lines);
      }
      return;

    case 'StructLiteral':
      push(lines, depth, `StructLiteral ${node.typeName}`);
      for (const field of node.fields) {
        dump(field, depth + 1, lines);
      }
      return;

    case 'UnaryExpression':
      push(lines, depth, `Unary ${node.operator}`);
      dump(node.operand, depth + 1, lines);
      return;

    case 'BinaryExpression':
      push(lines, depth, `Binary ${node.operator}`);
      dump(node.left, depth + 1, lines);
      dump(node.right, depth + 1, lines);
      return;

    case 'AssignmentExpression':
      push(lines, depth, `Assign ${node.operator}`);
      dump(node.target, depth + 1, lines);
      dump(node.value, depth + 1, lines);
      return;

    case 'CallExpression':
      push(lines, depth, `Call ${node.arguments.length}`);
      dump(node.callee, depth + 1, lines);
      for (const argument of node.arguments) {
        dump(argument, depth + 1, lines);
      }
      return;

    case 'MemberExpression':
      push(lines, depth, `Member .${node.property}`);
      dump(node.object, depth + 1, lines);
      return;

    case 'IndexExpression':
      push(lines, depth, 'Index');
      dump(node.object, depth + 1, lines);
      dump(node.index, depth + 1, lines);
      return;

    case 'ErrorExpression':
      push(lines, depth, '<error expression>');
      return;

    case 'Parameter':
      push(lines, depth, `Parameter ${node.name}: ${typeText(node.type)}`);
      return;

    case 'EnumMember':
      push(lines, depth, `Member ${node.name}`);
      return;

    case 'MapEntry':
      dumpMapEntry(node, depth, lines);
      return;

    case 'StructFieldInitializer':
      push(lines, depth, `FieldInit ${node.name}`);
      dump(node.value, depth + 1, lines);
      return;

    case 'CallArgument': {
      const label = node.label === undefined ? '' : `${node.label}: `;
      push(lines, depth, `Argument ${label}`.trimEnd());
      dump(node.value, depth + 1, lines);
      return;
    }

    case 'CatchParameter': {
      const annotation = node.type === undefined ? '' : `: ${typeText(node.type)}`;
      push(lines, depth, `CatchParameter ${node.name}${annotation}`);
      return;
    }

    default:
      push(lines, depth, `<${node.kind}>`);
  }
}

function dumpFunction(node: FunctionDeclaration, depth: number, lines: string[]): void {
  const parameters = node.parameters
    .map((parameter) => `${parameter.name}: ${typeText(parameter.type)}`)
    .join(', ');
  const returns = node.returnType === undefined ? '' : ` -> ${typeText(node.returnType)}`;
  push(lines, depth, `${exported(node.isExported)}Fn ${node.name}(${parameters})${returns}`);
  dumpBlock(node.body, depth + 1, lines);
}

function dumpStructMember(member: StructMember, depth: number, lines: string[]): void {
  if (member.kind === 'FieldDeclaration') {
    push(lines, depth, `Field ${member.name}: ${typeText(member.type)}`);
    return;
  }
  dumpFunction(member, depth, lines);
}

function dumpBlock(block: Block, depth: number, lines: string[]): void {
  push(lines, depth, 'Block');
  for (const statement of block.statements) {
    dumpStatement(statement, depth + 1, lines);
  }
}

function dumpStatement(statement: Statement, depth: number, lines: string[]): void {
  dump(statement, depth, lines);
}

function dumpMapEntry(entry: MapEntry, depth: number, lines: string[]): void {
  push(lines, depth, 'Entry');
  dump(entry.key, depth + 1, lines);
  dump(entry.value, depth + 1, lines);
}

function exported(isExported: boolean): string {
  return isExported ? 'Export ' : '';
}

/** A type annotation as source-like text, for the dumper only. */
export function typeText(type: TypeExpression): string {
  switch (type.kind) {
    case 'NamedType': {
      const args =
        type.typeArguments.length === 0 ? '' : `<${type.typeArguments.map(typeText).join(', ')}>`;
      return `${type.name}${args}`;
    }
    case 'NullableType':
      return `${typeText(type.base)}?`;
    case 'FunctionType': {
      const returns = type.returnType === undefined ? '' : ` -> ${typeText(type.returnType)}`;
      return `fn(${type.parameterTypes.map(typeText).join(', ')})${returns}`;
    }
    case 'ErrorType':
      return '<error type>';
  }
}

/** Expressions as source-like text where possible. Used by tests for compact assertions. */
export function expressionText(node: Expression): string {
  switch (node.kind) {
    case 'IntLiteral':
      return node.raw;
    case 'FloatLiteral':
      return node.raw;
    case 'StringLiteral':
      return JSON.stringify(node.value);
    case 'BooleanLiteral':
      return node.value ? 'true' : 'false';
    case 'NilLiteral':
      return 'nil';
    case 'Identifier':
      return node.name;
    case 'UnaryExpression':
      return `(${node.operator}${expressionText(node.operand)})`;
    case 'BinaryExpression':
      return `(${expressionText(node.left)} ${node.operator} ${expressionText(node.right)})`;
    case 'AssignmentExpression':
      return `(${expressionText(node.target)} ${node.operator} ${expressionText(node.value)})`;
    case 'CallExpression': {
      const args = node.arguments
        .map((argument) =>
          argument.label === undefined
            ? expressionText(argument.value)
            : `${argument.label}: ${expressionText(argument.value)}`,
        )
        .join(', ');
      return `${expressionText(node.callee)}(${args})`;
    }
    case 'MemberExpression':
      return `${expressionText(node.object)}.${node.property}`;
    case 'IndexExpression':
      return `${expressionText(node.object)}[${expressionText(node.index)}]`;
    case 'ListLiteral':
      return `[${node.elements.map(expressionText).join(', ')}]`;
    case 'MapLiteral':
      return `Map {${node.entries
        .map((entry) => `${expressionText(entry.key)}: ${expressionText(entry.value)}`)
        .join(', ')}}`;
    case 'StructLiteral':
      return `${node.typeName} {${node.fields
        .map((field) => `${field.name}: ${expressionText(field.value)}`)
        .join(', ')}}`;
    case 'ErrorExpression':
      return '<error>';
  }
}

/** Top-level declarations rendered as their kinds, for compact structural assertions. */
export function declarationKinds(program: Program): string[] {
  return program.declarations.map((declaration: TopLevelDeclaration) => declaration.kind);
}
