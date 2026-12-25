/**
 * The VScript parser.
 *
 * Consumes the token stream produced by the lexer and builds the AST defined by `@vscript/ast`,
 * following specification/SYNTAX.md. It reports `VSC2xxx` diagnostics with spans and recovers from
 * errors at statement boundaries, so one broken statement does not hide the rest of the file.
 *
 * Guarantees:
 *  - terminates on any token stream, including truncated and malformed input;
 *  - never returns a program with `hasErrors === false` when it reported an error;
 *  - never throws for user input: every failure becomes a diagnostic;
 *  - keeps every node's span inside the source file;
 *  - reports no more than `maxDiagnostics` diagnostics and still finishes.
 */

import {
  DiagnosticCode,
  TokenKind,
  describeToken,
  sortDiagnostics,
  tokenize,
  type Diagnostic,
  type LexOptions,
  type SourceFile,
  type SourceSpan,
  type Token,
} from '@vscript/lexer';
import type {
  AssignmentOperator,
  BinaryOperator,
  Block,
  CallArgument,
  CatchParameter,
  ConstantDeclaration,
  EnumDeclaration,
  EnumMember,
  Expression,
  FieldDeclaration,
  ForStatement,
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

/** Options for a parse run. */
export interface ParseOptions {
  /** Stop recording diagnostics after this many. Parsing always continues to end of file. */
  readonly maxDiagnostics?: number;
  /**
   * Maximum syntactic nesting depth before the parser reports VSC2011 and stops.
   *
   * The parser is recursive descent, so an unbounded depth would overflow the JavaScript stack.
   * 256 levels is about 128 nested blocks or 256 nested parentheses: far beyond any real program,
   * and measured to stay well inside the default stack.
   */
  readonly maxDepth?: number;
  /** Options forwarded to the lexer. */
  readonly lex?: LexOptions;
}

/** The result of parsing one file. */
export interface ParseResult {
  readonly program: Program;
  readonly diagnostics: readonly Diagnostic[];
  readonly hasErrors: boolean;
}

const DEFAULT_MAX_DIAGNOSTICS = 100;
const DEFAULT_MAX_DEPTH = 256;

/** Thrown to unwind out of the recursion when the nesting limit is reached. */
class NestingBailout extends Error {}

/** Token kinds that begin a declaration or a control-flow statement: recovery stops here. */
const STATEMENT_BOUNDARIES: ReadonlySet<TokenKind> = new Set<TokenKind>([
  TokenKind.KwLet,
  TokenKind.KwVar,
  TokenKind.KwConst,
  TokenKind.KwFn,
  TokenKind.KwStruct,
  TokenKind.KwEnum,
  TokenKind.KwIf,
  TokenKind.KwWhile,
  TokenKind.KwFor,
  TokenKind.KwReturn,
  TokenKind.KwBreak,
  TokenKind.KwContinue,
  TokenKind.KwThrow,
  TokenKind.KwTry,
  TokenKind.KwExport,
  TokenKind.KwImport,
  TokenKind.LBrace,
]);

/** Token kinds that can begin a statement, used to tell a missing terminator from a stray token. */
const CAN_START_STATEMENT: ReadonlySet<TokenKind> = new Set<TokenKind>([
  ...STATEMENT_BOUNDARIES,
  TokenKind.Identifier,
  TokenKind.IntLiteral,
  TokenKind.FloatLiteral,
  TokenKind.StringLiteral,
  TokenKind.KwTrue,
  TokenKind.KwFalse,
  TokenKind.KwNil,
  TokenKind.LParen,
  TokenKind.LBracket,
  TokenKind.Minus,
  TokenKind.Bang,
  TokenKind.ReservedWord,
]);

const ASSIGNMENT_OPERATORS: ReadonlyMap<TokenKind, AssignmentOperator> = new Map<
  TokenKind,
  AssignmentOperator
>([
  [TokenKind.Eq, '='],
  [TokenKind.PlusEq, '+='],
  [TokenKind.MinusEq, '-='],
  [TokenKind.StarEq, '*='],
  [TokenKind.SlashEq, '/='],
  [TokenKind.PercentEq, '%='],
]);

const BINARY_OPERATORS: ReadonlyMap<TokenKind, BinaryOperator> = new Map<TokenKind, BinaryOperator>(
  [
    [TokenKind.Plus, '+'],
    [TokenKind.Minus, '-'],
    [TokenKind.Star, '*'],
    [TokenKind.Slash, '/'],
    [TokenKind.Percent, '%'],
    [TokenKind.EqEq, '=='],
    [TokenKind.BangEq, '!='],
    [TokenKind.Lt, '<'],
    [TokenKind.LtEq, '<='],
    [TokenKind.Gt, '>'],
    [TokenKind.GtEq, '>='],
    [TokenKind.AmpAmp, '&&'],
    [TokenKind.PipePipe, '||'],
    [TokenKind.DotDot, '..'],
    [TokenKind.DotDotEq, '..='],
  ],
);

/** Parse a source file: lexes it, then builds the AST. */
export function parse(source: SourceFile, options: ParseOptions = {}): ParseResult {
  return parseTokens(tokenize(source, options.lex), options);
}

/** Build an AST from an existing lexer result. Lexical diagnostics are kept. */
export function parseTokens(
  lexed: import('@vscript/lexer').LexResult,
  options: ParseOptions = {},
): ParseResult {
  const parser = new Parser(lexed, options);
  return parser.run();
}

class Parser {
  private readonly tokens: readonly Token[];
  private readonly source: SourceFile;
  private readonly diagnostics: Diagnostic[];
  private readonly maxDiagnostics: number;
  private readonly maxDepth: number;
  private readonly eofToken: Token;
  private index = 0;
  private depth = 0;

  public constructor(lexed: import('@vscript/lexer').LexResult, options: ParseOptions) {
    this.tokens = lexed.tokens;
    this.source = lexed.source;
    this.diagnostics = [...lexed.diagnostics];
    this.maxDiagnostics = options.maxDiagnostics ?? DEFAULT_MAX_DIAGNOSTICS;
    this.maxDepth = options.maxDepth ?? DEFAULT_MAX_DEPTH;
    this.eofToken = this.tokens[this.tokens.length - 1] ?? {
      kind: TokenKind.Eof,
      lexeme: '',
      value: undefined,
      span: lexed.source.span(0, 0),
    };
  }

  public run(): ParseResult {
    let program: Program;
    try {
      program = this.parseProgram();
    } catch (error) {
      if (!(error instanceof NestingBailout)) {
        throw error;
      }
      const span = this.source.span(0, this.source.length);
      program = { kind: 'Program', imports: [], declarations: [], span };
    }
    const diagnostics = sortDiagnostics(this.diagnostics);
    return {
      program,
      diagnostics,
      hasErrors: diagnostics.some((diagnostic) => diagnostic.severity === 'error'),
    };
  }

  // --- program and declarations --------------------------------------------------------------

  private parseProgram(): Program {
    this.skipTerminators();
    const imports: ImportDeclaration[] = [];
    const declarations: TopLevelDeclaration[] = [];

    while (this.check(TokenKind.KwImport)) {
      imports.push(this.parseImport());
      this.skipTerminators();
    }

    while (!this.check(TokenKind.Eof)) {
      if (this.atTerminator()) {
        this.advance();
        continue;
      }
      const before = this.index;

      if (this.check(TokenKind.KwImport)) {
        this.errorAt(
          this.peek(),
          DiagnosticCode.ImportAfterDeclaration,
          'imports must come before every declaration in the file',
        );
        imports.push(this.parseImport());
      } else {
        const declaration = this.parseTopLevelDeclaration();
        if (declaration !== undefined) {
          declarations.push(declaration);
        }
      }

      this.skipTerminators();
      if (this.index === before) {
        // Recovery must always make progress, or the loop would never end.
        this.advance();
      }
    }

    return {
      kind: 'Program',
      imports,
      declarations,
      span: this.source.span(0, this.source.length),
    };
  }

  private parseImport(): ImportDeclaration {
    const start = this.expect(TokenKind.KwImport, "expected 'import'");
    this.skipTerminators();
    const specifier = this.peek();
    if (specifier.kind !== TokenKind.StringLiteral) {
      this.errorAt(
        specifier,
        DiagnosticCode.UnexpectedToken,
        `expected a module specifier string, found ${describeToken(specifier.kind)}`,
      );
    } else {
      this.advance();
    }
    this.skipTerminators();
    const asToken = this.peek();
    if (asToken.kind === TokenKind.Identifier && asToken.lexeme === 'as') {
      this.advance();
    } else {
      this.errorAt(
        asToken,
        DiagnosticCode.UnexpectedToken,
        `expected 'as' after the module specifier, found ${describeToken(asToken.kind)}`,
      );
    }
    this.skipTerminators();
    const alias = this.peek();
    let aliasName = '';
    if (alias.kind === TokenKind.Identifier) {
      aliasName = alias.lexeme;
      this.advance();
    } else {
      this.errorAt(
        alias,
        DiagnosticCode.UnexpectedToken,
        `expected an import alias, found ${describeToken(alias.kind)}`,
      );
    }
    this.expectTerminator();

    const specifierSpan = specifier.kind === TokenKind.StringLiteral ? specifier.span : alias.span;
    return {
      kind: 'ImportDeclaration',
      specifier: specifier.kind === TokenKind.StringLiteral ? String(specifier.value ?? '') : '',
      specifierSpan,
      alias: aliasName,
      aliasSpan: alias.span,
      span: this.spanFrom(start.span, this.previousSpan()),
    };
  }

  private parseTopLevelDeclaration(): TopLevelDeclaration | undefined {
    const start = this.peek();

    if (this.check(TokenKind.KwExport)) {
      this.advance();
      if (this.check(TokenKind.KwImport)) {
        this.errorAt(
          this.peek(),
          DiagnosticCode.InvalidExportTarget,
          'an import cannot be exported; imported names are already visible to importers',
        );
        this.parseImport();
        return undefined;
      }
      return this.parseExportableDeclaration(true);
    }

    switch (this.peek().kind) {
      case TokenKind.KwFn:
        return this.parseFunction(false);
      case TokenKind.KwStruct:
        return this.parseStruct(false);
      case TokenKind.KwEnum:
        return this.parseEnum(false);
      case TokenKind.KwConst:
        return this.parseConstant(false);
      case TokenKind.ReservedWord:
        this.reportReservedConstruct();
        return undefined;
      default:
        break;
    }

    this.errorAt(
      start,
      DiagnosticCode.TopLevelStatement,
      'a module may contain only imports and declarations; move this statement into a function such as main',
    );
    // Consume the offending statement so parsing can continue with the next declaration.
    this.parseStatement();
    return undefined;
  }

  private parseExportableDeclaration(isExported: boolean): TopLevelDeclaration | undefined {
    switch (this.peek().kind) {
      case TokenKind.KwFn:
        return this.parseFunction(isExported);
      case TokenKind.KwStruct:
        return this.parseStruct(isExported);
      case TokenKind.KwEnum:
        return this.parseEnum(isExported);
      case TokenKind.KwConst:
        return this.parseConstant(isExported);
      case TokenKind.ReservedWord:
        this.reportReservedConstruct();
        return undefined;
      default:
        this.errorAt(
          this.peek(),
          DiagnosticCode.InvalidExportTarget,
          `'export' can only be applied to fn, struct, enum or const, found ${describeToken(this.peek().kind)}`,
        );
        this.synchronize();
        return undefined;
    }
  }

  private parseFunction(isExported: boolean): FunctionDeclaration {
    const start = this.expect(TokenKind.KwFn, "expected 'fn'");
    const { name, token: nameToken } = this.takeName(`a function name`);

    const parameters = this.parseParameterList();
    this.skipTerminators();
    let returnType: TypeExpression | undefined;
    if (this.check(TokenKind.Arrow)) {
      this.advance();
      this.skipTerminators();
      returnType = this.parseType();
    }
    this.skipTerminators();
    const body = this.parseBlock();

    return {
      kind: 'FunctionDeclaration',
      name,
      nameSpan: nameToken.span,
      parameters,
      returnType,
      body,
      isExported,
      span: this.spanFrom(start.span, body.span),
    };
  }

  private parseParameterList(): readonly Parameter[] {
    const open = this.peek();
    if (!this.check(TokenKind.LParen)) {
      this.errorAt(
        open,
        DiagnosticCode.UnexpectedToken,
        `expected '(' to start a parameter list, found ${describeToken(open.kind)}`,
      );
      return [];
    }
    this.advance();

    const parameters: Parameter[] = [];
    while (
      !this.check(TokenKind.RParen) &&
      !this.check(TokenKind.RBrace) &&
      !this.check(TokenKind.Eof)
    ) {
      this.skipTerminators();
      if (this.check(TokenKind.RParen) || this.check(TokenKind.RBrace)) {
        break;
      }
      const before = this.index;
      const nameToken = this.peek();
      let name = '';
      if (nameToken.kind === TokenKind.Identifier) {
        name = nameToken.lexeme;
        this.advance();
      } else {
        this.errorAt(
          nameToken,
          DiagnosticCode.UnexpectedToken,
          `expected a parameter name, found ${describeToken(nameToken.kind)}`,
        );
        this.synchronizeWithinList();
        if (this.index === before) {
          this.advance();
        }
        continue;
      }
      this.expect(TokenKind.Colon, "expected ':' and a type after a parameter name");
      const type = this.parseType();
      parameters.push({
        kind: 'Parameter',
        name,
        nameSpan: nameToken.span,
        type,
        span: this.spanFrom(nameToken.span, type.span),
      });

      this.skipTerminators();
      if (this.check(TokenKind.Comma)) {
        this.advance();
        continue;
      }
      break;
    }

    this.expectClose(TokenKind.RParen, open);
    return parameters;
  }

  private parseStruct(isExported: boolean): StructDeclaration {
    const start = this.expect(TokenKind.KwStruct, "expected 'struct'");
    const { name, token: nameToken } = this.takeName(`a struct name`);

    const members: StructMember[] = [];
    this.skipTerminators();
    const open = this.peek();
    if (!this.check(TokenKind.LBrace)) {
      this.errorAt(
        open,
        DiagnosticCode.UnexpectedToken,
        `expected '{' to start a struct body, found ${describeToken(open.kind)}`,
      );
      return {
        kind: 'StructDeclaration',
        name,
        nameSpan: nameToken.span,
        members,
        isExported,
        span: this.spanFrom(start.span, this.previousSpan()),
      };
    }
    this.advance();

    while (!this.check(TokenKind.RBrace) && !this.check(TokenKind.Eof)) {
      this.skipTerminators();
      if (this.check(TokenKind.RBrace) || this.check(TokenKind.Eof)) {
        break;
      }
      const before = this.index;
      if (this.check(TokenKind.KwFn)) {
        members.push(this.parseFunction(false));
      } else if (this.check(TokenKind.Identifier)) {
        members.push(this.parseField());
      } else if (this.check(TokenKind.ReservedWord)) {
        this.reportReservedConstruct();
      } else {
        this.errorAt(
          this.peek(),
          DiagnosticCode.UnexpectedToken,
          `expected a field or method in a struct body, found ${describeToken(this.peek().kind)}`,
        );
        this.synchronize();
      }
      if (this.index === before) {
        this.advance();
      }
    }

    const close = this.peek();
    this.expectClose(TokenKind.RBrace, open);
    this.skipTerminators();
    return {
      kind: 'StructDeclaration',
      name,
      nameSpan: nameToken.span,
      members,
      isExported,
      span: this.spanFrom(
        start.span,
        close.kind === TokenKind.RBrace ? close.span : this.previousSpan(),
      ),
    };
  }

  private parseField(): FieldDeclaration {
    const nameToken = this.peek();
    this.advance();
    this.expect(TokenKind.Colon, "expected ':' and a type after a field name");
    const type = this.parseType();
    this.expectTerminator();
    return {
      kind: 'FieldDeclaration',
      name: nameToken.lexeme,
      nameSpan: nameToken.span,
      type,
      span: this.spanFrom(nameToken.span, type.span),
    };
  }

  private parseEnum(isExported: boolean): EnumDeclaration {
    const start = this.expect(TokenKind.KwEnum, "expected 'enum'");
    const { name, token: nameToken } = this.takeName(`an enum name`);

    const members: EnumMember[] = [];
    this.skipTerminators();
    const open = this.peek();
    if (!this.check(TokenKind.LBrace)) {
      this.errorAt(
        open,
        DiagnosticCode.UnexpectedToken,
        `expected '{' to start an enum body, found ${describeToken(open.kind)}`,
      );
      return {
        kind: 'EnumDeclaration',
        name,
        nameSpan: nameToken.span,
        members,
        isExported,
        span: this.spanFrom(start.span, this.previousSpan()),
      };
    }
    this.advance();

    for (;;) {
      this.skipTerminators();
      if (this.check(TokenKind.RBrace) || this.check(TokenKind.Eof)) {
        break;
      }
      const memberToken = this.peek();
      if (memberToken.kind === TokenKind.Identifier) {
        this.advance();
        members.push({
          kind: 'EnumMember',
          name: memberToken.lexeme,
          nameSpan: memberToken.span,
          span: memberToken.span,
        });
      } else {
        this.errorAt(
          memberToken,
          DiagnosticCode.UnexpectedToken,
          `expected an enum member name, found ${describeToken(memberToken.kind)}`,
        );
        this.synchronize();
        continue;
      }
      this.skipTerminators();
      if (this.check(TokenKind.Comma)) {
        this.advance();
        continue;
      }
      break;
    }

    const close = this.peek();
    this.expectClose(TokenKind.RBrace, open);
    this.skipTerminators();
    return {
      kind: 'EnumDeclaration',
      name,
      nameSpan: nameToken.span,
      members,
      isExported,
      span: this.spanFrom(
        start.span,
        close.kind === TokenKind.RBrace ? close.span : this.previousSpan(),
      ),
    };
  }

  private parseConstant(isExported: boolean): ConstantDeclaration {
    const start = this.expect(TokenKind.KwConst, "expected 'const'");
    const { name, token: nameToken } = this.takeName(`a constant name`);
    this.expect(TokenKind.Colon, 'a const declaration requires a type annotation');
    const typeAnnotation = this.parseType();
    this.expect(TokenKind.Eq, 'a const declaration requires a value');
    const value = this.parseRequiredExpression(false, 'a const declaration requires a value');
    this.expectTerminator();
    return {
      kind: 'ConstantDeclaration',
      name,
      nameSpan: nameToken.span,
      typeAnnotation,
      value,
      isExported,
      span: this.spanFrom(start.span, value.span),
    };
  }

  // --- statements ----------------------------------------------------------------------------

  private parseBlock(): Block {
    const open = this.peek();
    this.enter(open);
    if (!this.check(TokenKind.LBrace)) {
      this.errorAt(
        open,
        DiagnosticCode.UnexpectedToken,
        `expected '{' to start a block, found ${describeToken(open.kind)}`,
      );
      this.leave();
      return { kind: 'Block', statements: [], span: open.span };
    }
    this.advance();

    const statements: Statement[] = [];
    while (!this.check(TokenKind.RBrace) && !this.check(TokenKind.Eof)) {
      this.skipTerminators();
      if (this.check(TokenKind.RBrace) || this.check(TokenKind.Eof)) {
        break;
      }
      const before = this.index;
      statements.push(this.parseStatement());
      if (this.index === before) {
        this.advance();
      }
    }

    const close = this.peek();
    this.expectClose(TokenKind.RBrace, open);
    this.leave();
    return {
      kind: 'Block',
      statements,
      span: this.spanFrom(
        open.span,
        close.kind === TokenKind.RBrace ? close.span : this.previousSpan(),
      ),
    };
  }

  private parseStatement(): Statement {
    this.enter(this.peek());
    try {
      return this.parseStatementInner();
    } finally {
      this.leave();
    }
  }

  private parseStatementInner(): Statement {
    const token = this.peek();
    switch (token.kind) {
      case TokenKind.KwLet:
      case TokenKind.KwVar:
        return this.parseVariableDeclaration();
      case TokenKind.KwConst:
        return this.parseConstant(false);
      case TokenKind.KwFn:
        return this.parseFunction(false);
      case TokenKind.KwStruct:
        return this.parseStruct(false);
      case TokenKind.KwEnum:
        return this.parseEnum(false);
      case TokenKind.KwIf:
        return this.parseIf();
      case TokenKind.KwWhile:
        return this.parseWhile();
      case TokenKind.KwFor:
        return this.parseFor();
      case TokenKind.KwReturn:
        return this.parseReturn();
      case TokenKind.KwBreak: {
        this.advance();
        this.expectTerminator();
        return { kind: 'BreakStatement', span: token.span };
      }
      case TokenKind.KwContinue: {
        this.advance();
        this.expectTerminator();
        return { kind: 'ContinueStatement', span: token.span };
      }
      case TokenKind.KwThrow:
        return this.parseThrow();
      case TokenKind.KwTry:
        return this.parseTry();
      case TokenKind.LBrace:
        return this.parseBlock();
      case TokenKind.KwExport:
        this.errorAt(
          token,
          DiagnosticCode.InvalidExportTarget,
          "'export' is only allowed on declarations at module top level",
        );
        this.advance();
        return { kind: 'ErrorStatement', span: token.span };
      case TokenKind.KwImport:
        this.errorAt(
          token,
          DiagnosticCode.ImportAfterDeclaration,
          'imports are only allowed at module top level, before declarations',
        );
        this.parseImport();
        return { kind: 'ErrorStatement', span: token.span };
      case TokenKind.ReservedWord:
        this.reportReservedConstruct();
        return { kind: 'ErrorStatement', span: token.span };
      default:
        break;
    }

    // A statement may not begin with a struct or map literal (SYNTAX.md 2.6).
    if (this.check(TokenKind.Identifier) && this.peek(1).kind === TokenKind.LBrace) {
      this.errorAt(
        token,
        DiagnosticCode.StatementBeginsWithLiteral,
        'a statement cannot begin with a struct literal; assign it to a binding or wrap it in parentheses',
      );
      return this.parseExpressionStatement();
    }
    if (
      token.kind === TokenKind.Identifier &&
      token.lexeme === 'Map' &&
      this.peek(1).kind === TokenKind.LBrace
    ) {
      this.errorAt(
        token,
        DiagnosticCode.StatementBeginsWithLiteral,
        'a statement cannot begin with a map literal; assign it to a binding or wrap it in parentheses',
      );
      return this.parseExpressionStatement();
    }

    return this.parseExpressionStatement();
  }

  private parseVariableDeclaration(): VariableDeclaration {
    const keywordToken = this.peek();
    this.advance();
    const keyword = keywordToken.kind === TokenKind.KwLet ? 'let' : 'var';

    const { name, token: nameToken } = this.takeName(`a binding name after '${keyword}'`);

    let typeAnnotation: TypeExpression | undefined;
    if (this.check(TokenKind.Colon)) {
      this.advance();
      typeAnnotation = this.parseType();
    }

    let initializer: Expression | undefined;
    if (this.check(TokenKind.Eq)) {
      this.advance();
      initializer = this.parseRequiredExpression(false, `'${keyword}' needs a value after '='`);
    }

    this.expectTerminator();
    const end = initializer?.span ?? typeAnnotation?.span ?? nameToken.span;
    return {
      kind: 'VariableDeclaration',
      keyword,
      name,
      nameSpan: nameToken.span,
      typeAnnotation,
      initializer,
      span: this.spanFrom(keywordToken.span, end),
    };
  }

  private parseIf(): IfStatement {
    const start = this.peek();
    this.advance();
    const condition = this.parseRequiredExpression(true, "'if' needs a condition");
    this.skipTerminators();
    const thenBlock = this.parseBlock();
    let elseBranch: Block | IfStatement | undefined;

    if (this.checkElseAfterTerminators()) {
      this.skipTerminators();
      this.advance(); // 'else'
      this.skipTerminators();
      if (this.check(TokenKind.KwIf)) {
        elseBranch = this.parseIf();
      } else {
        elseBranch = this.parseBlock();
      }
    }

    return {
      kind: 'IfStatement',
      condition,
      thenBlock,
      elseBranch,
      span: this.spanFrom(start.span, elseBranch?.span ?? thenBlock.span),
    };
  }

  private parseWhile(): Statement {
    const start = this.peek();
    this.advance();
    const condition = this.parseRequiredExpression(true, "'while' needs a condition");
    this.skipTerminators();
    const body = this.parseBlock();
    return {
      kind: 'WhileStatement',
      condition,
      body,
      span: this.spanFrom(start.span, body.span),
    };
  }

  private parseFor(): ForStatement {
    const start = this.peek();
    this.advance();
    const { name, token: nameToken } = this.takeName(`a loop binding name`);
    this.expect(TokenKind.KwIn, "expected 'in' after the loop binding");
    const iterable = this.parseRequiredExpression(true, "'for' needs a value to iterate");
    this.skipTerminators();
    const body = this.parseBlock();
    return {
      kind: 'ForStatement',
      bindingName: name,
      bindingSpan: nameToken.span,
      iterable,
      body,
      span: this.spanFrom(start.span, body.span),
    };
  }

  private parseReturn(): Statement {
    const start = this.peek();
    this.advance();
    let value: Expression | undefined;
    if (!this.atTerminator() && !this.check(TokenKind.RBrace) && !this.check(TokenKind.Eof)) {
      value = this.parseExpression(false);
    }
    this.expectTerminator();
    return {
      kind: 'ReturnStatement',
      value,
      span: this.spanFrom(start.span, value?.span ?? start.span),
    };
  }

  private parseThrow(): Statement {
    const start = this.peek();
    this.advance();
    const value = this.parseRequiredExpression(false, "'throw' needs a value");
    this.expectTerminator();
    return { kind: 'ThrowStatement', value, span: this.spanFrom(start.span, value.span) };
  }

  private parseTry(): TryStatement {
    const start = this.peek();
    this.advance();
    this.skipTerminators();
    const tryBlock = this.parseBlock();

    if (!this.checkCatchAfterTerminators()) {
      this.errorAt(
        this.peek(),
        DiagnosticCode.UnexpectedToken,
        "expected 'catch' after a try block; VScript has no try without catch",
      );
      return {
        kind: 'TryStatement',
        tryBlock,
        catchParameter: undefined,
        catchBlock: { kind: 'Block', statements: [], span: tryBlock.span },
        span: tryBlock.span,
      };
    }

    this.skipTerminators();
    this.advance(); // 'catch'
    let catchParameter: CatchParameter | undefined;
    const open = this.peek();
    if (!this.check(TokenKind.LParen)) {
      this.errorAt(
        open,
        DiagnosticCode.UnexpectedToken,
        `expected '(' after 'catch', found ${describeToken(open.kind)}`,
      );
    } else {
      this.advance();
      this.skipTerminators();
      if (this.check(TokenKind.Identifier)) {
        const nameToken = this.peek();
        this.advance();
        let type: TypeExpression | undefined;
        if (this.check(TokenKind.Colon)) {
          this.advance();
          type = this.parseType();
        }
        catchParameter = {
          kind: 'CatchParameter',
          name: nameToken.lexeme,
          nameSpan: nameToken.span,
          type,
          span: this.spanFrom(nameToken.span, type?.span ?? nameToken.span),
        };
      }
      this.skipTerminators();
      this.expectClose(TokenKind.RParen, open);
    }
    this.skipTerminators();
    const catchBlock = this.parseBlock();

    return {
      kind: 'TryStatement',
      tryBlock,
      catchParameter,
      catchBlock,
      span: this.spanFrom(start.span, catchBlock.span),
    };
  }

  private parseExpressionStatement(): Statement {
    const start = this.peek();
    const expression = this.parseExpression(false);
    this.expectTerminator();
    return {
      kind: 'ExpressionStatement',
      expression,
      span: this.spanFrom(start.span, expression.span),
    };
  }

  // --- types ---------------------------------------------------------------------------------

  private parseType(): TypeExpression {
    this.enter(this.peek());
    try {
      return this.parseTypeInner();
    } finally {
      this.leave();
    }
  }

  private parseTypeInner(): TypeExpression {
    const token = this.peek();

    if (token.kind === TokenKind.KwFn) {
      this.advance();
      const open = this.peek();
      const parameterTypes: TypeExpression[] = [];
      if (this.check(TokenKind.LParen)) {
        this.advance();
        while (
          !this.check(TokenKind.RParen) &&
          !this.check(TokenKind.RBrace) &&
          !this.check(TokenKind.Eof)
        ) {
          this.skipTerminators();
          if (this.check(TokenKind.RParen) || this.check(TokenKind.RBrace)) {
            break;
          }
          parameterTypes.push(this.parseType());
          this.skipTerminators();
          if (this.check(TokenKind.Comma)) {
            this.advance();
            continue;
          }
          break;
        }
        this.expectClose(TokenKind.RParen, open);
      } else {
        this.errorAt(
          open,
          DiagnosticCode.UnexpectedToken,
          `expected '(' after 'fn' in a function type, found ${describeToken(open.kind)}`,
        );
      }
      let returnType: TypeExpression | undefined;
      if (this.check(TokenKind.Arrow)) {
        this.advance();
        returnType = this.parseType();
      }
      return {
        kind: 'FunctionType',
        parameterTypes,
        returnType,
        span: this.spanFrom(token.span, returnType?.span ?? this.previousSpan()),
      };
    }

    if (token.kind !== TokenKind.Identifier) {
      this.errorAt(
        token,
        DiagnosticCode.UnexpectedToken,
        `expected a type, found ${describeToken(token.kind)}`,
      );
      return { kind: 'ErrorType', span: token.span };
    }

    const qualified = this.parseDottedName();
    const qualifiedName = qualified.name;
    const qualifiedSpan = qualified.span;
    const typeArguments: TypeExpression[] = [];
    if (this.check(TokenKind.Lt)) {
      this.advance();
      while (
        !this.check(TokenKind.Gt) &&
        !this.check(TokenKind.RBrace) &&
        !this.check(TokenKind.Eof)
      ) {
        this.skipTerminators();
        if (this.check(TokenKind.Gt) || this.check(TokenKind.RBrace)) {
          break;
        }
        typeArguments.push(this.parseType());
        this.skipTerminators();
        if (this.check(TokenKind.Comma)) {
          this.advance();
          continue;
        }
        break;
      }
      this.expectClose(TokenKind.Gt, token);
    }

    let type: TypeExpression = {
      kind: 'NamedType',
      name: qualifiedName,
      nameSpan: qualifiedSpan,
      typeArguments,
      span: this.spanFrom(qualifiedSpan, this.previousSpan()),
    };

    // Repeated '?' is accepted here so that `Int??` is a type error (VSC3009) rather than a
    // syntax error; only the checker knows that a nullable nullable has no meaning.
    while (this.check(TokenKind.Question)) {
      const question = this.peek();
      this.advance();
      type = {
        kind: 'NullableType',
        base: type,
        span: this.spanFrom(qualifiedSpan, question.span),
      };
    }
    return type;
  }

  // --- expressions ---------------------------------------------------------------------------

  private parseExpression(noStructLiteral: boolean): Expression {
    this.enter(this.peek());
    try {
      return this.parseAssignment(noStructLiteral);
    } finally {
      this.leave();
    }
  }

  private parseRequiredExpression(noStructLiteral: boolean, message: string): Expression {
    if (!this.canStartExpression()) {
      this.errorAt(this.peek(), DiagnosticCode.MissingExpression, message);
      return { kind: 'ErrorExpression', span: this.peek().span };
    }
    return this.parseExpression(noStructLiteral);
  }

  /**
   * Parse the right operand of an operator at the same precedence level.
   *
   * The operand parser must be the next level down, not a full expression: parsing a full
   * expression here would make left-associative operators right-associative and would swallow the
   * second operator of a non-associative chain such as `a < b < c`.
   */
  private requireOperand(parseOperand: () => Expression, message: string): Expression {
    if (!this.canStartExpression()) {
      this.errorAt(this.peek(), DiagnosticCode.MissingExpression, message);
      return { kind: 'ErrorExpression', span: this.peek().span };
    }
    return parseOperand();
  }

  private canStartExpression(): boolean {
    const kind = this.peek().kind;
    return (
      kind === TokenKind.Identifier ||
      kind === TokenKind.IntLiteral ||
      kind === TokenKind.FloatLiteral ||
      kind === TokenKind.StringLiteral ||
      kind === TokenKind.KwTrue ||
      kind === TokenKind.KwFalse ||
      kind === TokenKind.KwNil ||
      kind === TokenKind.LParen ||
      kind === TokenKind.LBracket ||
      kind === TokenKind.Minus ||
      kind === TokenKind.Bang ||
      kind === TokenKind.ReservedWord ||
      kind === TokenKind.Error
    );
  }

  private parseAssignment(noStructLiteral: boolean): Expression {
    const left = this.parseOr(noStructLiteral);
    const operator = ASSIGNMENT_OPERATORS.get(this.peek().kind);
    if (operator === undefined) {
      return left;
    }
    this.advance();
    const value = this.parseRequiredExpression(
      noStructLiteral,
      'expected a value after the assignment operator',
    );
    return {
      kind: 'AssignmentExpression',
      operator,
      target: left,
      value,
      span: this.spanFrom(left.span, value.span),
    };
  }

  private parseOr(noStructLiteral: boolean): Expression {
    let left = this.parseAnd(noStructLiteral);
    while (this.check(TokenKind.PipePipe)) {
      this.advance();
      const right = this.requireOperand(
        () => this.parseAnd(noStructLiteral),
        "expected an operand after '||'",
      );
      left = {
        kind: 'BinaryExpression',
        operator: '||',
        left,
        right,
        span: this.spanFrom(left.span, right.span),
      };
    }
    return left;
  }

  private parseAnd(noStructLiteral: boolean): Expression {
    let left = this.parseEquality(noStructLiteral);
    while (this.check(TokenKind.AmpAmp)) {
      this.advance();
      const right = this.requireOperand(
        () => this.parseEquality(noStructLiteral),
        "expected an operand after '&&'",
      );
      left = {
        kind: 'BinaryExpression',
        operator: '&&',
        left,
        right,
        span: this.spanFrom(left.span, right.span),
      };
    }
    return left;
  }

  private parseEquality(noStructLiteral: boolean): Expression {
    return this.parseNonAssociative(
      () => this.parseComparison(noStructLiteral),
      [TokenKind.EqEq, TokenKind.BangEq],
    );
  }

  private parseComparison(noStructLiteral: boolean): Expression {
    return this.parseNonAssociative(
      () => this.parseRange(noStructLiteral),
      [TokenKind.Lt, TokenKind.LtEq, TokenKind.Gt, TokenKind.GtEq],
    );
  }

  private parseRange(noStructLiteral: boolean): Expression {
    return this.parseNonAssociative(
      () => this.parseAdditive(noStructLiteral),
      [TokenKind.DotDot, TokenKind.DotDotEq],
    );
  }

  /**
   * Parse a non-associative level (equality, comparison, range).
   *
   * `a < b < c` is not a parse tree in VScript, so the second operator is reported as VSC2002
   * instead of being silently given a left- or right-associative meaning.
   */
  private parseNonAssociative(
    parseOperand: () => Expression,
    operators: readonly TokenKind[],
  ): Expression {
    let left = parseOperand();
    if (!operators.includes(this.peek().kind)) {
      return left;
    }
    const first = this.peek();
    const operator = BINARY_OPERATORS.get(first.kind) ?? '+';
    this.advance();
    let right = this.requireOperand(parseOperand, `expected an operand after '${operator}'`);
    let result: Expression = {
      kind: 'BinaryExpression',
      operator,
      left,
      right,
      span: this.spanFrom(left.span, right.span),
    };
    left = result;

    while (operators.includes(this.peek().kind)) {
      const chained = this.peek();
      const chainedOperator = BINARY_OPERATORS.get(chained.kind) ?? operator;
      this.errorAt(
        chained,
        DiagnosticCode.NonAssociativeOperator,
        `'${chainedOperator}' cannot be chained; write the comparisons separately or add parentheses`,
      );
      this.advance();
      right = this.requireOperand(parseOperand, `expected an operand after '${chainedOperator}'`);
      result = {
        kind: 'BinaryExpression',
        operator: chainedOperator,
        left,
        right,
        span: this.spanFrom(left.span, right.span),
      };
      left = result;
    }
    return result;
  }

  private parseAdditive(noStructLiteral: boolean): Expression {
    let left = this.parseMultiplicative(noStructLiteral);
    while (this.check(TokenKind.Plus) || this.check(TokenKind.Minus)) {
      const operator = this.peek().kind === TokenKind.Plus ? '+' : '-';
      this.advance();
      const right = this.requireOperand(
        () => this.parseMultiplicative(noStructLiteral),
        `expected an operand after '${operator}'`,
      );
      left = {
        kind: 'BinaryExpression',
        operator,
        left,
        right,
        span: this.spanFrom(left.span, right.span),
      };
    }
    return left;
  }

  private parseMultiplicative(noStructLiteral: boolean): Expression {
    let left = this.parseUnary(noStructLiteral);
    while (
      this.check(TokenKind.Star) ||
      this.check(TokenKind.Slash) ||
      this.check(TokenKind.Percent)
    ) {
      const kind = this.peek().kind;
      const operator = kind === TokenKind.Star ? '*' : kind === TokenKind.Slash ? '/' : '%';
      this.advance();
      const right = this.requireOperand(
        () => this.parseUnary(noStructLiteral),
        `expected an operand after '${operator}'`,
      );
      left = {
        kind: 'BinaryExpression',
        operator,
        left,
        right,
        span: this.spanFrom(left.span, right.span),
      };
    }
    return left;
  }

  private parseUnary(noStructLiteral: boolean): Expression {
    if (this.check(TokenKind.Minus) || this.check(TokenKind.Bang)) {
      const operatorToken = this.peek();
      const operator = operatorToken.kind === TokenKind.Minus ? '-' : '!';
      this.advance();
      const operand = this.parseUnary(noStructLiteral);
      return {
        kind: 'UnaryExpression',
        operator,
        operand,
        span: this.spanFrom(operatorToken.span, operand.span),
      };
    }
    return this.parsePostfix(noStructLiteral);
  }

  private parsePostfix(noStructLiteral: boolean): Expression {
    let expression = this.parsePrimary(noStructLiteral);
    for (;;) {
      if (this.check(TokenKind.Dot)) {
        this.advance();
        this.skipTerminators();
        const property = this.peek();
        if (property.kind !== TokenKind.Identifier) {
          this.errorAt(
            property,
            DiagnosticCode.UnexpectedToken,
            `expected a member name after '.', found ${describeToken(property.kind)}`,
          );
          return expression;
        }
        this.advance();
        expression = {
          kind: 'MemberExpression',
          object: expression,
          property: property.lexeme,
          propertySpan: property.span,
          span: this.spanFrom(expression.span, property.span),
        };
        continue;
      }
      if (this.check(TokenKind.LParen)) {
        const open = this.peek();
        this.advance();
        const args = this.parseArguments(open);
        expression = {
          kind: 'CallExpression',
          callee: expression,
          arguments: args,
          span: this.spanFrom(expression.span, this.previousSpan()),
        };
        continue;
      }
      if (this.check(TokenKind.LBracket)) {
        const open = this.peek();
        this.advance();
        const index = this.parseRequiredExpression(false, 'expected an index expression');
        this.expectClose(TokenKind.RBracket, open);
        expression = {
          kind: 'IndexExpression',
          object: expression,
          index,
          span: this.spanFrom(expression.span, this.previousSpan()),
        };
        continue;
      }
      return expression;
    }
  }

  private parseArguments(open: Token): readonly CallArgument[] {
    const args: CallArgument[] = [];
    for (;;) {
      this.skipTerminators();
      if (
        this.check(TokenKind.RParen) ||
        this.check(TokenKind.RBrace) ||
        this.check(TokenKind.Eof)
      ) {
        break;
      }
      const before = this.index;
      const token = this.peek();
      let label: string | undefined;
      let labelSpan: SourceSpan | undefined;
      if (token.kind === TokenKind.Identifier && this.peek(1).kind === TokenKind.Colon) {
        label = token.lexeme;
        labelSpan = token.span;
        this.advance();
        this.advance();
      }
      const value = this.parseRequiredExpression(false, 'expected an argument value');
      args.push({
        kind: 'CallArgument',
        label,
        labelSpan,
        value,
        span: this.spanFrom(labelSpan ?? value.span, value.span),
      });
      this.skipTerminators();
      if (this.check(TokenKind.Comma)) {
        this.advance();
        continue;
      }
      if (this.index === before) {
        this.advance();
        continue;
      }
      break;
    }
    this.expectClose(TokenKind.RParen, open);
    return args;
  }

  private parsePrimary(noStructLiteral: boolean): Expression {
    const token = this.peek();
    switch (token.kind) {
      case TokenKind.IntLiteral: {
        this.advance();
        return {
          kind: 'IntLiteral',
          raw: token.lexeme,
          value: typeof token.value === 'bigint' ? token.value : 0n,
          span: token.span,
        };
      }
      case TokenKind.FloatLiteral: {
        this.advance();
        return {
          kind: 'FloatLiteral',
          raw: token.lexeme,
          value: typeof token.value === 'number' ? token.value : 0,
          span: token.span,
        };
      }
      case TokenKind.StringLiteral: {
        this.advance();
        return {
          kind: 'StringLiteral',
          raw: token.lexeme,
          value: typeof token.value === 'string' ? token.value : '',
          span: token.span,
        };
      }
      case TokenKind.KwTrue:
      case TokenKind.KwFalse: {
        this.advance();
        return { kind: 'BooleanLiteral', value: token.kind === TokenKind.KwTrue, span: token.span };
      }
      case TokenKind.KwNil: {
        this.advance();
        return { kind: 'NilLiteral', span: token.span };
      }
      case TokenKind.Identifier: {
        if (!noStructLiteral && this.looksLikeStructLiteral()) {
          if (token.lexeme === 'Map') {
            return this.parseMapLiteral();
          }
          return this.parseStructLiteral();
        }
        this.advance();
        return { kind: 'Identifier', name: token.lexeme, span: token.span };
      }
      case TokenKind.LParen: {
        this.advance();
        const inner = this.parseRequiredExpression(false, "expected an expression after '('");
        const close = this.peek();
        this.expectClose(TokenKind.RParen, token);
        // Parentheses are not nodes: widen the span so it still covers the source text.
        return {
          ...inner,
          span: this.spanFrom(
            token.span,
            close.kind === TokenKind.RParen ? close.span : inner.span,
          ),
        } as Expression;
      }
      case TokenKind.LBracket:
        return this.parseListLiteral();
      case TokenKind.ReservedWord: {
        this.reportReservedConstruct();
        return { kind: 'ErrorExpression', span: token.span };
      }
      case TokenKind.Error: {
        // The lexer already reported this text; adding a syntax error would only be noise.
        this.advance();
        return { kind: 'ErrorExpression', span: token.span };
      }
      default:
        this.errorAt(
          token,
          DiagnosticCode.UnexpectedToken,
          `expected an expression, found ${describeToken(token.kind)}`,
        );
        if (!this.check(TokenKind.Eof) && !this.check(TokenKind.RBrace) && !this.atTerminator()) {
          this.advance();
        }
        return { kind: 'ErrorExpression', span: token.span };
    }
  }

  private parseListLiteral(): Expression {
    const open = this.peek();
    this.advance();
    const elements: Expression[] = [];
    for (;;) {
      this.skipTerminators();
      if (
        this.check(TokenKind.RBracket) ||
        this.check(TokenKind.RBrace) ||
        this.check(TokenKind.Eof)
      ) {
        break;
      }
      const before = this.index;
      elements.push(this.parseRequiredExpression(false, 'expected a list element'));
      this.skipTerminators();
      if (this.check(TokenKind.Comma)) {
        this.advance();
        continue;
      }
      if (this.index === before) {
        this.advance();
        continue;
      }
      break;
    }
    this.expectClose(TokenKind.RBracket, open);
    return { kind: 'ListLiteral', elements, span: this.spanFrom(open.span, this.previousSpan()) };
  }

  private parseMapLiteral(): Expression {
    const start = this.peek(); // 'Map'
    this.advance();
    const open = this.peek();
    this.advance(); // '{'
    const entries: MapEntry[] = [];
    for (;;) {
      this.skipTerminators();
      if (this.check(TokenKind.RBrace) || this.check(TokenKind.Eof)) {
        break;
      }
      const before = this.index;
      const key = this.parseRequiredExpression(false, 'expected a map key');
      this.expect(TokenKind.Colon, "expected ':' between a map key and its value");
      this.skipTerminators();
      const value = this.parseRequiredExpression(false, 'expected a map value');
      entries.push({
        kind: 'MapEntry',
        key,
        value,
        span: this.spanFrom(key.span, value.span),
      });
      this.skipTerminators();
      if (this.check(TokenKind.Comma)) {
        this.advance();
        continue;
      }
      if (this.index === before) {
        this.advance();
        continue;
      }
      break;
    }
    this.expectClose(TokenKind.RBrace, open);
    return { kind: 'MapLiteral', entries, span: this.spanFrom(start.span, this.previousSpan()) };
  }

  private parseStructLiteral(): Expression {
    const typeToken = this.parseDottedName();
    const open = this.peek();
    this.advance(); // '{'
    const fields: StructFieldInitializer[] = [];
    for (;;) {
      this.skipTerminators();
      if (this.check(TokenKind.RBrace) || this.check(TokenKind.Eof)) {
        break;
      }
      const before = this.index;
      const nameToken = this.peek();
      if (nameToken.kind !== TokenKind.Identifier) {
        this.errorAt(
          nameToken,
          DiagnosticCode.UnexpectedToken,
          `expected a field name in a struct literal, found ${describeToken(nameToken.kind)}`,
        );
        this.synchronizeWithinList();
        if (this.index === before) {
          this.advance();
        }
        continue;
      }
      this.advance();
      this.expect(TokenKind.Colon, "expected ':' after a field name in a struct literal");
      this.skipTerminators();
      const value = this.parseRequiredExpression(false, 'expected a field value');
      fields.push({
        kind: 'StructFieldInitializer',
        name: nameToken.lexeme,
        value,
        span: this.spanFrom(nameToken.span, value.span),
      });
      this.skipTerminators();
      if (this.check(TokenKind.Comma)) {
        this.advance();
        continue;
      }
      if (this.index === before) {
        this.advance();
        continue;
      }
      break;
    }
    this.expectClose(TokenKind.RBrace, open);
    return {
      kind: 'StructLiteral',
      typeName: typeToken.name,
      typeSpan: typeToken.span,
      fields,
      span: this.spanFrom(typeToken.span, this.previousSpan()),
    };
  }

  // --- token helpers -------------------------------------------------------------------------

  /**
   * Read a name in a declaration position.
   *
   * A reserved word cannot be a name and the lexer has already reported VSC1011 for it, so it is
   * consumed as the name without a second diagnostic.
   */
  /** Read `name` or `module.name`; used for type names and struct literal types. */
  private parseDottedName(): { name: string; span: SourceSpan } {
    const first = this.peek();
    const parts: string[] = [first.lexeme];
    let end = first.span;
    this.advance();
    while (this.check(TokenKind.Dot) && this.peek(1).kind === TokenKind.Identifier) {
      this.advance();
      const part = this.peek();
      parts.push(part.lexeme);
      end = part.span;
      this.advance();
    }
    return { name: parts.join('.'), span: this.spanFrom(first.span, end) };
  }

  /** True when the tokens ahead are `Ident ('.' Ident)* '{'`, i.e. a struct literal. */
  private looksLikeStructLiteral(): boolean {
    let offset = 0;
    if (this.peek(0).kind !== TokenKind.Identifier) return false;
    for (;;) {
      const next = this.peek(offset + 1);
      const after = this.peek(offset + 2);
      if (next.kind === TokenKind.Dot && after.kind === TokenKind.Identifier) {
        offset += 2;
        continue;
      }
      return next.kind === TokenKind.LBrace;
    }
  }

  private takeName(context: string): { name: string; token: Token } {
    const token = this.peek();
    if (token.kind === TokenKind.Identifier || token.kind === TokenKind.ReservedWord) {
      this.advance();
      return { name: token.lexeme, token };
    }
    this.errorAt(
      token,
      DiagnosticCode.UnexpectedToken,
      `expected ${context}, found ${describeToken(token.kind)}`,
    );
    return { name: '', token };
  }

  private peek(offset = 0): Token {
    const index = Math.min(this.index + offset, this.tokens.length - 1);
    return this.tokens[index] ?? this.eofToken;
  }

  private advance(): Token {
    const token = this.peek();
    if (this.index < this.tokens.length - 1) {
      this.index += 1;
    }
    return token;
  }

  private check(kind: TokenKind): boolean {
    return this.peek().kind === kind;
  }

  private atTerminator(): boolean {
    const kind = this.peek().kind;
    return kind === TokenKind.Newline || kind === TokenKind.Semicolon;
  }

  private skipTerminators(): void {
    while (this.atTerminator()) {
      this.advance();
    }
  }

  private expect(kind: TokenKind, message: string): Token {
    const token = this.peek();
    if (token.kind === kind) {
      this.advance();
      return token;
    }
    this.errorAt(
      token,
      DiagnosticCode.UnexpectedToken,
      `${message}, found ${describeToken(token.kind)}`,
    );
    return token;
  }

  /** Expect a closing delimiter; hitting a terminator, '}' or end of file is VSC2009. */
  private expectClose(kind: TokenKind, openToken: Token): void {
    const token = this.peek();
    if (token.kind === kind) {
      this.advance();
      return;
    }
    if (token.kind === TokenKind.Eof || token.kind === TokenKind.RBrace || this.atTerminator()) {
      this.errorAt(
        openToken,
        DiagnosticCode.UnclosedDelimiter,
        `unclosed '${openToken.lexeme}'; expected '${describeToken(kind).replaceAll("'", '')}' before ${describeToken(token.kind)}`,
      );
      return;
    }
    this.errorAt(
      token,
      DiagnosticCode.UnexpectedToken,
      `expected '${describeToken(kind).replaceAll("'", '')}', found ${describeToken(token.kind)}`,
    );
    this.synchronizeWithinList();
  }

  /**
   * Statement terminator rules (SYNTAX.md 2.4).
   *
   * A terminator is required, except directly before '}', where the block end is unambiguous.
   * A token that could begin a statement means the terminator is missing (VSC2007); anything else
   * is a stray token (VSC2008).
   */
  private expectTerminator(): void {
    if (this.atTerminator()) {
      this.advance();
      return;
    }
    if (this.check(TokenKind.RBrace) || this.check(TokenKind.Eof)) {
      return;
    }
    const token = this.peek();
    if (CAN_START_STATEMENT.has(token.kind)) {
      this.errorAt(
        token,
        DiagnosticCode.ExpectedStatementTerminator,
        `expected the end of the statement, found ${describeToken(token.kind)}; VScript statements end at a line break`,
      );
      return;
    }
    this.errorAt(
      token,
      DiagnosticCode.UnexpectedToken,
      `unexpected ${describeToken(token.kind)} after a complete statement`,
    );
    this.synchronize();
  }

  private checkElseAfterTerminators(): boolean {
    let offset = 0;
    while (
      this.peek(offset).kind === TokenKind.Newline ||
      this.peek(offset).kind === TokenKind.Semicolon
    ) {
      offset += 1;
    }
    return this.peek(offset).kind === TokenKind.KwElse;
  }

  private checkCatchAfterTerminators(): boolean {
    let offset = 0;
    while (
      this.peek(offset).kind === TokenKind.Newline ||
      this.peek(offset).kind === TokenKind.Semicolon
    ) {
      offset += 1;
    }
    return this.peek(offset).kind === TokenKind.KwCatch;
  }

  /** Skip to the end of the current statement, stopping before '}' and end of file. */
  private synchronize(): void {
    while (
      !this.check(TokenKind.Eof) &&
      !this.check(TokenKind.RBrace) &&
      !this.atTerminator() &&
      !STATEMENT_BOUNDARIES.has(this.peek().kind)
    ) {
      this.advance();
    }
    if (this.atTerminator()) {
      this.advance();
    }
  }

  /** Skip to the next comma or closing delimiter, for recovery inside a list. */
  private synchronizeWithinList(): void {
    while (
      !this.check(TokenKind.Eof) &&
      !this.check(TokenKind.RParen) &&
      !this.check(TokenKind.RBracket) &&
      !this.check(TokenKind.RBrace) &&
      !this.check(TokenKind.Comma) &&
      !this.atTerminator()
    ) {
      this.advance();
    }
    if (this.check(TokenKind.Comma)) {
      this.advance();
    }
  }

  /** Report a reserved word used as a construct and skip the construct. */
  private reportReservedConstruct(): void {
    const token = this.peek();
    // The lexer reports VSC1011 for every reserved word because it cannot tell a name from a
    // construct. Here the word is used as a construct, so VSC2004 is the accurate code and the
    // lexical report for this token is dropped instead of being reported twice.
    for (let i = this.diagnostics.length - 1; i >= 0; i -= 1) {
      const existing = this.diagnostics[i];
      if (
        existing !== undefined &&
        existing.code === DiagnosticCode.ReservedWord &&
        existing.span.start.offset === token.span.start.offset
      ) {
        this.diagnostics.splice(i, 1);
      }
    }
    this.errorAt(
      token,
      DiagnosticCode.ReservedConstruct,
      `'${token.lexeme}' is reserved for a future version of VScript and is not implemented`,
    );
    this.advance();
    // Consume the rest of the construct up to the statement terminator so one report is enough.
    while (!this.check(TokenKind.Eof) && !this.atTerminator()) {
      this.advance();
    }
  }

  private enter(token: Token): void {
    this.depth += 1;
    if (this.depth > this.maxDepth) {
      this.errorAt(
        token,
        DiagnosticCode.NestingTooDeep,
        `nesting is deeper than the supported limit of ${this.maxDepth} levels`,
      );
      throw new NestingBailout();
    }
  }

  private leave(): void {
    this.depth -= 1;
  }

  private errorAt(token: Token, code: Diagnostic['code'], message: string): void {
    if (this.diagnostics.length >= this.maxDiagnostics) {
      return;
    }
    this.diagnostics.push({ code, severity: 'error', message, span: token.span });
  }

  private previousSpan(): SourceSpan {
    const index = Math.max(0, this.index - 1);
    return this.tokens[index]?.span ?? this.eofToken.span;
  }

  private spanFrom(start: SourceSpan, end: SourceSpan): SourceSpan {
    return { start: start.start, end: end.end };
  }
}
