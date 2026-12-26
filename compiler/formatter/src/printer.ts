/**
 * The VScript printer: a parsed program becomes canonical source.
 *
 * Rules are documented in specification/FORMAT.md. Two constraints shape the code more than the
 * style rules do:
 *
 *  - A line break outside brackets ends a statement (SYNTAX.md section 2.4), so a break is only ever
 *    produced inside `(`, `[` and literal braces. Long binary expressions stay on one line.
 *  - The AST keeps no parentheses, so grouping is reconstructed from operator precedence. A child
 *    whose precedence is too low for its position is printed inside parentheses, which is what keeps
 *    `(a + b) * c` meaning what it meant.
 */

import type {
  BinaryExpression,
  BinaryOperator,
  Block,
  CallArgument,
  CatchParameter,
  EnumDeclaration,
  Expression,
  FieldDeclaration,
  FunctionDeclaration,
  IfStatement,
  ImportDeclaration,
  MapEntry,
  Parameter,
  Program,
  Statement,
  StructDeclaration,
  StructFieldInitializer,
  StructMember,
  TopLevelDeclaration,
  TryStatement,
  TypeExpression,
  VariableDeclaration,
} from '@vscript/ast';
import type { CommentRecord } from '@vscript/lexer';

import { CommentStream } from './comments.js';
import {
  concat,
  group,
  hardline,
  indent,
  join,
  line,
  render,
  softline,
  verbatim,
  type Doc,
} from './doc.js';

/** Binding strength, lowest first, from the grammar of SYNTAX.md section 2.3. */
const PRECEDENCE = {
  assignment: 1,
  or: 2,
  and: 3,
  equality: 4,
  comparison: 5,
  range: 6,
  additive: 7,
  multiplicative: 8,
  unary: 9,
  postfix: 10,
  primary: 11,
} as const;

function binaryPrecedence(operator: BinaryOperator): number {
  switch (operator) {
    case '||':
      return PRECEDENCE.or;
    case '&&':
      return PRECEDENCE.and;
    case '==':
    case '!=':
      return PRECEDENCE.equality;
    case '<':
    case '<=':
    case '>':
    case '>=':
      return PRECEDENCE.comparison;
    case '..':
    case '..=':
      return PRECEDENCE.range;
    case '+':
    case '-':
      return PRECEDENCE.additive;
    case '*':
    case '/':
    case '%':
      return PRECEDENCE.multiplicative;
  }
}

function expressionPrecedence(expression: Expression): number {
  switch (expression.kind) {
    case 'BinaryExpression':
      return binaryPrecedence(expression.operator);
    case 'AssignmentExpression':
      return PRECEDENCE.assignment;
    case 'UnaryExpression':
      return PRECEDENCE.unary;
    case 'CallExpression':
    case 'MemberExpression':
    case 'IndexExpression':
      return PRECEDENCE.postfix;
    default:
      return PRECEDENCE.primary;
  }
}

/**
 * True for a literal that starts with '{'. Every place one may begin an expression is wrapped by
 * the printer, so a receiver, operand or condition that *contains* such a literal already begins
 * with '(' and needs nothing more: that is why this test is not recursive.
 */
function isBracedLiteral(expression: Expression): boolean {
  return expression.kind === 'StructLiteral' || expression.kind === 'MapLiteral';
}

export class Printer {
  private readonly comments: CommentStream;

  public constructor(
    text: string,
    comments: readonly CommentRecord[],
    private readonly width: number,
  ) {
    this.comments = new CommentStream(comments, text);
  }

  public print(program: Program): string {
    return render(this.programDoc(program), this.width);
  }

  // --- comments -------------------------------------------------------------------------------

  /** Comments on their own lines, without a trailing break: the caller places the separator. */
  private commentBlock(comments: readonly CommentRecord[]): Doc {
    const parts: Doc[] = [];
    let previousEnd = -1;
    for (const comment of comments) {
      const startLine = this.comments.lineAt(comment.start);
      if (previousEnd >= 0 && startLine - previousEnd > 1) parts.push(hardline);
      parts.push(verbatim(comment.text));
      previousEnd = this.comments.lineAt(comment.end);
    }
    return join(hardline, parts);
  }

  /** The first line a statement occupies, counting any leading comment. */
  private startLineOf(comments: readonly CommentRecord[], fallback: number): number {
    const first = comments[0];
    return first === undefined ? fallback : this.comments.lineAt(first.start);
  }

  /** Appends a comment that sat on the same line as the node it follows. */
  private withTrailingComment(
    node: { readonly span: { end: { line: number; offset: number } } },
    body: Doc,
  ): Doc {
    const trailing = this.comments.takeTrailing(node.span.end.line, node.span.end.offset);
    if (trailing === undefined) return body;
    return concat([body, ' ', verbatim(trailing.text)]);
  }

  // --- program and blocks ---------------------------------------------------------------------

  private programDoc(program: Program): Doc {
    const entries: readonly (ImportDeclaration | TopLevelDeclaration)[] = [
      ...program.imports,
      ...program.declarations,
    ];
    const parts: Doc[] = [];
    let previousWasImport = false;

    entries.forEach((entry, index) => {
      const leading = this.comments.takeLeading(entry.span.start.offset);
      const isImport = entry.kind === 'ImportDeclaration';

      if (index > 0) {
        parts.push(hardline);
        // One blank line between declarations; imports stay together as a block.
        if (!(isImport && previousWasImport)) parts.push(hardline);
      }
      if (leading.length > 0) {
        parts.push(this.commentBlock(leading));
        parts.push(hardline);
      }
      parts.push(this.withTrailingComment(entry, this.topLevelDoc(entry)));
      previousWasImport = isImport;
    });

    const trailing = this.comments.takeRest();
    if (trailing.length > 0) {
      if (parts.length > 0) {
        parts.push(hardline);
        parts.push(hardline);
      }
      parts.push(this.commentBlock(trailing));
    }

    return concat(parts);
  }

  private blockDoc(block: Block): Doc {
    const statements = block.statements;
    if (statements.length === 0 && !this.comments.hasBefore(block.span.end.offset)) {
      return '{}';
    }
    return concat([
      '{',
      indent(concat([hardline, this.statementsDoc(statements, block)])),
      hardline,
      '}',
    ]);
  }

  private statementsDoc(statements: readonly Statement[], block: Block): Doc {
    const parts: Doc[] = [];
    let previousEndLine = block.span.start.line;
    let first = true;

    for (const statement of statements) {
      const leading = this.comments.takeLeading(statement.span.start.offset);
      const startLine = this.startLineOf(leading, statement.span.start.line);
      if (!first) parts.push(hardline);
      if (!first && startLine - previousEndLine > 1) parts.push(hardline);
      if (leading.length > 0) {
        parts.push(this.commentBlock(leading));
        parts.push(hardline);
      }
      parts.push(this.withTrailingComment(statement, this.statementDoc(statement)));
      previousEndLine = statement.span.end.line;
      first = false;
    }

    const tail = this.comments.takeLeading(block.span.end.offset);
    if (tail.length > 0) {
      if (!first) parts.push(hardline);
      parts.push(this.commentBlock(tail));
      first = false;
    }

    return concat(parts);
  }

  // --- declarations ---------------------------------------------------------------------------

  private topLevelDoc(declaration: ImportDeclaration | TopLevelDeclaration): Doc {
    switch (declaration.kind) {
      case 'ImportDeclaration':
        return concat(['import "', declaration.specifier, '" as ', declaration.alias]);
      case 'FunctionDeclaration':
        return this.functionDoc(declaration);
      case 'StructDeclaration':
        return this.structDoc(declaration);
      case 'EnumDeclaration':
        return this.enumDoc(declaration);
      case 'ConstantDeclaration':
        return concat([
          declaration.isExported ? 'export ' : '',
          'const ',
          declaration.name,
          ': ',
          this.typeDoc(declaration.typeAnnotation),
          ' = ',
          this.expr(declaration.value),
        ]);
    }
  }

  private functionDoc(declaration: FunctionDeclaration): Doc {
    return concat([
      declaration.isExported ? 'export ' : '',
      'fn ',
      declaration.name,
      this.parametersDoc(declaration.parameters),
      declaration.returnType === undefined
        ? ''
        : concat([' -> ', this.typeDoc(declaration.returnType)]),
      ' ',
      this.blockDoc(declaration.body),
    ]);
  }

  private parametersDoc(parameters: readonly Parameter[]): Doc {
    if (parameters.length === 0) return '()';
    const items = parameters.map((parameter) =>
      concat([parameter.name, ': ', this.typeDoc(parameter.type)]),
    );
    return group(
      concat(['(', indent(concat([softline, join(concat([',', line]), items)])), softline, ')']),
    );
  }

  private structDoc(declaration: StructDeclaration): Doc {
    const parts: Doc[] = [
      declaration.isExported ? 'export ' : '',
      'struct ',
      declaration.name,
      ' {',
    ];
    if (declaration.members.length === 0) {
      parts.push('}');
      return concat(parts);
    }
    const members: Doc[] = [];
    let previousKind: StructMember['kind'] | undefined;
    for (const member of declaration.members) {
      const leading = this.comments.takeLeading(member.span.start.offset);
      if (previousKind !== undefined) {
        members.push(hardline);
        // Fields and methods are different kinds of member: one blank line between the runs.
        if (previousKind !== member.kind) members.push(hardline);
      }
      if (leading.length > 0) {
        members.push(this.commentBlock(leading));
        members.push(hardline);
      }
      members.push(this.withTrailingComment(member, this.structMemberDoc(member)));
      previousKind = member.kind;
    }
    parts.push(indent(concat([hardline, concat(members)])), hardline, '}');
    return concat(parts);
  }

  private structMemberDoc(member: StructMember): Doc {
    if (member.kind === 'FieldDeclaration') return this.fieldDoc(member);
    return this.functionDoc(member);
  }

  private fieldDoc(field: FieldDeclaration): Doc {
    return concat([field.name, ': ', this.typeDoc(field.type)]);
  }

  private enumDoc(declaration: EnumDeclaration): Doc {
    const parts: Doc[] = [declaration.isExported ? 'export ' : '', 'enum ', declaration.name, ' {'];
    if (declaration.members.length === 0) {
      parts.push('}');
      return concat(parts);
    }
    const members: Doc[] = [];
    declaration.members.forEach((member, index) => {
      const leading = this.comments.takeLeading(member.span.start.offset);
      if (index > 0) members.push(concat([',', hardline]));
      if (leading.length > 0) {
        members.push(this.commentBlock(leading));
        members.push(hardline);
      }
      members.push(member.name);
    });
    parts.push(indent(concat([hardline, concat(members)])), hardline, '}');
    return concat(parts);
  }

  // --- statements -----------------------------------------------------------------------------

  private statementDoc(statement: Statement): Doc {
    switch (statement.kind) {
      case 'VariableDeclaration':
        return this.variableDoc(statement);
      case 'ConstantDeclaration':
        return this.topLevelDoc(statement);
      case 'FunctionDeclaration':
        return this.functionDoc(statement);
      case 'StructDeclaration':
        return this.structDoc(statement);
      case 'EnumDeclaration':
        return this.enumDoc(statement);
      case 'Block':
        return this.blockDoc(statement);
      case 'IfStatement':
        return this.ifDoc(statement);
      case 'WhileStatement':
        return concat([
          'while ',
          this.conditionDoc(statement.condition),
          ' ',
          this.blockDoc(statement.body),
        ]);
      case 'ForStatement':
        return concat([
          'for ',
          statement.bindingName,
          ' in ',
          this.conditionDoc(statement.iterable),
          ' ',
          this.blockDoc(statement.body),
        ]);
      case 'ReturnStatement':
        return statement.value === undefined
          ? 'return'
          : concat(['return ', this.expr(statement.value)]);
      case 'BreakStatement':
        return 'break';
      case 'ContinueStatement':
        return 'continue';
      case 'ThrowStatement':
        return concat(['throw ', this.expr(statement.value)]);
      case 'TryStatement':
        return this.tryDoc(statement);
      case 'ExpressionStatement':
        return this.expr(statement.expression);
      case 'ErrorStatement':
        // Never produced for source that parsed cleanly; the formatter refuses such input first.
        return '';
    }
  }

  private variableDoc(declaration: VariableDeclaration): Doc {
    const parts: Doc[] = [declaration.keyword, ' ', declaration.name];
    if (declaration.typeAnnotation !== undefined) {
      parts.push(': ', this.typeDoc(declaration.typeAnnotation));
    }
    if (declaration.initializer !== undefined) {
      parts.push(' = ', this.expr(declaration.initializer));
    }
    return concat(parts);
  }

  /**
   * A condition, parenthesized when it would otherwise start with '{' (SYNTAX.md 2.6), because that
   * brace opens the block instead of a literal.
   */
  private conditionDoc(condition: Expression): Doc {
    const body = this.expr(condition);
    return isBracedLiteral(condition) ? concat(['(', body, ')']) : body;
  }

  private ifDoc(statement: IfStatement): Doc {
    const parts: Doc[] = [
      'if ',
      this.conditionDoc(statement.condition),
      ' ',
      this.blockDoc(statement.thenBlock),
    ];
    const elseBranch = statement.elseBranch;
    if (elseBranch !== undefined) {
      if (elseBranch.kind === 'IfStatement') {
        parts.push(' else ', this.ifDoc(elseBranch));
      } else {
        parts.push(' else ', this.blockDoc(elseBranch));
      }
    }
    return concat(parts);
  }

  private tryDoc(statement: TryStatement): Doc {
    return concat([
      'try ',
      this.blockDoc(statement.tryBlock),
      ' catch ',
      this.catchParameterDoc(statement.catchParameter),
      ' ',
      this.blockDoc(statement.catchBlock),
    ]);
  }

  private catchParameterDoc(parameter: CatchParameter | undefined): Doc {
    if (parameter === undefined) return '()';
    const typed = parameter.type === undefined ? '' : concat([': ', this.typeDoc(parameter.type)]);
    return concat(['(', parameter.name, typed, ')']);
  }

  // --- types ----------------------------------------------------------------------------------

  private typeDoc(type: TypeExpression): Doc {
    switch (type.kind) {
      case 'NamedType':
        if (type.typeArguments.length === 0) return type.name;
        return concat([
          type.name,
          '<',
          join(
            ', ',
            type.typeArguments.map((argument) => this.typeDoc(argument)),
          ),
          '>',
        ]);
      case 'NullableType': {
        const base = this.typeDoc(type.base);
        return type.base.kind === 'FunctionType' ? concat(['(', base, ')?']) : concat([base, '?']);
      }
      case 'FunctionType': {
        const parameters = type.parameterTypes.map((parameter) => this.typeDoc(parameter));
        const returned =
          type.returnType === undefined ? '' : concat([' -> ', this.typeDoc(type.returnType)]);
        return concat(['fn(', join(', ', parameters), ')', returned]);
      }
      case 'ErrorType':
        return '?';
    }
  }

  // --- expressions ----------------------------------------------------------------------------

  /** Prints `expression`, parenthesized when its precedence is below `minimum`. */
  private expr(expression: Expression, minimum: number = PRECEDENCE.assignment): Doc {
    const body = this.exprBody(expression);
    return expressionPrecedence(expression) < minimum ? concat(['(', body, ')']) : body;
  }

  private exprBody(expression: Expression): Doc {
    switch (expression.kind) {
      case 'IntLiteral':
      case 'FloatLiteral':
      case 'StringLiteral':
        // The raw text is printed verbatim: separators, escapes and precision survive unchanged.
        return expression.raw;
      case 'BooleanLiteral':
        return expression.value ? 'true' : 'false';
      case 'NilLiteral':
        return 'nil';
      case 'Identifier':
        return expression.name;
      case 'ListLiteral':
        return this.bracketed(
          '[',
          ']',
          softline,
          expression.elements.map((element) => this.expr(element)),
        );
      case 'MapLiteral':
        return this.braced(
          'Map {',
          expression.entries.map((entry) => this.mapEntryDoc(entry)),
        );
      case 'StructLiteral':
        return this.braced(
          concat([expression.typeName, ' {']),
          expression.fields.map((field) => this.structFieldDoc(field)),
        );
      case 'UnaryExpression':
        return concat([expression.operator, this.expr(expression.operand, PRECEDENCE.postfix)]);
      case 'BinaryExpression':
        return this.binaryDoc(expression);
      case 'AssignmentExpression':
        return concat([
          this.leadingDoc(expression.target, PRECEDENCE.postfix),
          ' ',
          expression.operator,
          ' ',
          this.expr(expression.value, PRECEDENCE.assignment),
        ]);
      case 'CallExpression':
        return concat([
          this.receiverDoc(expression.callee),
          this.bracketed(
            '(',
            ')',
            softline,
            expression.arguments.map((argument) => this.argumentDoc(argument)),
          ),
        ]);
      case 'MemberExpression':
        return concat([this.receiverDoc(expression.object), '.', expression.property]);
      case 'IndexExpression':
        return concat([this.receiverDoc(expression.object), '[', this.expr(expression.index), ']']);
      case 'ErrorExpression':
        return '';
    }
  }

  /** A left operand or assignment target: parenthesized when it would start with '{'. */
  private leadingDoc(expression: Expression, minimum: number): Doc {
    const body = this.expr(expression, minimum);
    return isBracedLiteral(expression) ? concat(['(', body, ')']) : body;
  }

  /** The object of a member, index or call: parenthesized when it would start with '{'. */
  private receiverDoc(object: Expression): Doc {
    const body = this.expr(object, PRECEDENCE.postfix);
    return isBracedLiteral(object) ? concat(['(', body, ')']) : body;
  }

  private binaryDoc(expression: BinaryExpression): Doc {
    const precedence = binaryPrecedence(expression.operator);
    if (expression.operator === '..' || expression.operator === '..=') {
      return concat([
        this.leadingDoc(expression.left, precedence),
        expression.operator,
        this.expr(expression.right, precedence + 1),
      ]);
    }
    // Left associative: the right operand needs one level more, which is what keeps `a - (b - c)`.
    return concat([
      this.leadingDoc(expression.left, precedence),
      ' ',
      expression.operator,
      ' ',
      this.expr(expression.right, precedence + 1),
    ]);
  }

  private argumentDoc(argument: CallArgument): Doc {
    if (argument.label === undefined) return this.expr(argument.value);
    return concat([argument.label, ': ', this.expr(argument.value)]);
  }

  private mapEntryDoc(entry: MapEntry): Doc {
    return concat([this.expr(entry.key), ': ', this.expr(entry.value)]);
  }

  private structFieldDoc(field: StructFieldInitializer): Doc {
    return concat([field.name, ': ', this.expr(field.value)]);
  }

  /** `open items close` where a break is legal, because the brackets suspend statement terminators. */
  private bracketed(open: string, close: string, breakDoc: Doc, items: readonly Doc[]): Doc {
    if (items.length === 0) return concat([open, close]);
    return group(
      concat([open, indent(concat([breakDoc, join(concat([',', line]), items)])), breakDoc, close]),
    );
  }

  /** A literal in braces, which are also a terminator-free region, so it may break. */
  private braced(open: Doc, items: readonly Doc[]): Doc {
    if (items.length === 0) return concat([open, '}']);
    return group(
      concat([open, indent(concat([line, join(concat([',', line]), items)])), line, '}']),
    );
  }
}
