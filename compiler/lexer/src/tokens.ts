/**
 * Token model for VScript 0.1.
 *
 * The token set is fixed by specification/SYNTAX.md and specification/KEYWORDS.md. A test
 * (tests/keywords.test.ts) asserts that this file, KEYWORDS.md and the specification agree, so
 * adding a keyword without updating the documentation fails the suite.
 */

/** Every token kind a VScript lexer can produce. */
export enum TokenKind {
  /** End of the token stream. Always the last token. */
  Eof = 'Eof',
  /** A statement terminator produced by a line break (LANGUAGE.md 3.7). */
  Newline = 'Newline',
  /** A statement terminator written as ';'. */
  Semicolon = 'Semicolon',
  /** Malformed source text. Always accompanied by an error diagnostic. */
  Error = 'Error',

  Identifier = 'Identifier',
  /** A word reserved for a future version of the language (KEYWORDS.md 2). */
  ReservedWord = 'ReservedWord',
  IntLiteral = 'IntLiteral',
  FloatLiteral = 'FloatLiteral',
  StringLiteral = 'StringLiteral',

  KwLet = 'KwLet',
  KwVar = 'KwVar',
  KwConst = 'KwConst',
  KwFn = 'KwFn',
  KwReturn = 'KwReturn',
  KwIf = 'KwIf',
  KwElse = 'KwElse',
  KwWhile = 'KwWhile',
  KwFor = 'KwFor',
  KwIn = 'KwIn',
  KwBreak = 'KwBreak',
  KwContinue = 'KwContinue',
  KwStruct = 'KwStruct',
  KwEnum = 'KwEnum',
  KwModule = 'KwModule',
  KwImport = 'KwImport',
  KwExport = 'KwExport',
  KwTry = 'KwTry',
  KwCatch = 'KwCatch',
  KwThrow = 'KwThrow',
  KwNil = 'KwNil',
  KwTrue = 'KwTrue',
  KwFalse = 'KwFalse',

  Plus = 'Plus',
  Minus = 'Minus',
  Star = 'Star',
  Slash = 'Slash',
  Percent = 'Percent',

  EqEq = 'EqEq',
  BangEq = 'BangEq',
  Lt = 'Lt',
  LtEq = 'LtEq',
  Gt = 'Gt',
  GtEq = 'GtEq',

  AmpAmp = 'AmpAmp',
  PipePipe = 'PipePipe',
  Bang = 'Bang',

  Eq = 'Eq',
  PlusEq = 'PlusEq',
  MinusEq = 'MinusEq',
  StarEq = 'StarEq',
  SlashEq = 'SlashEq',
  PercentEq = 'PercentEq',

  DotDot = 'DotDot',
  DotDotEq = 'DotDotEq',
  Dot = 'Dot',
  Arrow = 'Arrow',
  /** '?' is a token only as the nullable type suffix (LANGUAGE.md 6.8). */
  Question = 'Question',

  LParen = 'LParen',
  RParen = 'RParen',
  LBrace = 'LBrace',
  RBrace = 'RBrace',
  LBracket = 'LBracket',
  RBracket = 'RBracket',
  Comma = 'Comma',
  Colon = 'Colon',
}

/** The 22 keywords of VScript 0.1, exactly as listed in KEYWORDS.md section 1. */
export const KEYWORDS: ReadonlyMap<string, TokenKind> = new Map<string, TokenKind>([
  ['let', TokenKind.KwLet],
  ['var', TokenKind.KwVar],
  ['const', TokenKind.KwConst],
  ['fn', TokenKind.KwFn],
  ['struct', TokenKind.KwStruct],
  ['enum', TokenKind.KwEnum],
  ['import', TokenKind.KwImport],
  ['export', TokenKind.KwExport],
  ['return', TokenKind.KwReturn],
  ['if', TokenKind.KwIf],
  ['else', TokenKind.KwElse],
  ['while', TokenKind.KwWhile],
  ['for', TokenKind.KwFor],
  ['in', TokenKind.KwIn],
  ['break', TokenKind.KwBreak],
  ['continue', TokenKind.KwContinue],
  ['try', TokenKind.KwTry],
  ['catch', TokenKind.KwCatch],
  ['throw', TokenKind.KwThrow],
  ['nil', TokenKind.KwNil],
  ['true', TokenKind.KwTrue],
  ['false', TokenKind.KwFalse],
]);

/** Words reserved for future versions, exactly as listed in KEYWORDS.md section 2. */
export const RESERVED_WORDS: ReadonlySet<string> = new Set<string>([
  'match',
  'defer',
  'async',
  'await',
  'yield',
  'spawn',
  'impl',
  'trait',
  'interface',
  'pub',
  'package',
  'type',
  'unsafe',
  'where',
  'loop',
  'do',
  'until',
  'from',
  'mut',
  'static',
]);

/** Every keyword token kind, in declaration order. */
export const KEYWORD_KINDS: ReadonlySet<TokenKind> = new Set<TokenKind>(KEYWORDS.values());

/** Operator and punctuation kinds, used for continuation rules and diagnostics. */
export const OPERATOR_KINDS: ReadonlySet<TokenKind> = new Set<TokenKind>([
  TokenKind.Plus,
  TokenKind.Minus,
  TokenKind.Star,
  TokenKind.Slash,
  TokenKind.Percent,
  TokenKind.EqEq,
  TokenKind.BangEq,
  TokenKind.Lt,
  TokenKind.LtEq,
  TokenKind.Gt,
  TokenKind.GtEq,
  TokenKind.AmpAmp,
  TokenKind.PipePipe,
  TokenKind.Bang,
  TokenKind.Eq,
  TokenKind.PlusEq,
  TokenKind.MinusEq,
  TokenKind.StarEq,
  TokenKind.SlashEq,
  TokenKind.PercentEq,
  TokenKind.DotDot,
  TokenKind.DotDotEq,
  TokenKind.Dot,
  TokenKind.Arrow,
  TokenKind.Question,
]);

/** The literal value carried by a literal token. */
export type TokenValue = string | number | bigint;

/** A token and its exact position in the source file. */
export interface Token {
  readonly kind: TokenKind;
  /** The exact source text of the token. */
  readonly lexeme: string;
  /** Literal value: bigint for IntLiteral, number for FloatLiteral, string for StringLiteral. */
  readonly value: TokenValue | undefined;
  readonly span: import('./source.js').SourceSpan;
}

/** Human-readable name of a token kind, for diagnostics and test failures. */
export function describeToken(kind: TokenKind): string {
  switch (kind) {
    case TokenKind.Eof:
      return 'end of file';
    case TokenKind.Newline:
      return 'end of statement';
    case TokenKind.Semicolon:
      return "';'";
    case TokenKind.Error:
      return 'invalid token';
    case TokenKind.Identifier:
      return 'identifier';
    case TokenKind.ReservedWord:
      return 'reserved word';
    case TokenKind.IntLiteral:
      return 'integer literal';
    case TokenKind.FloatLiteral:
      return 'float literal';
    case TokenKind.StringLiteral:
      return 'string literal';
    case TokenKind.Plus:
      return "'+'";
    case TokenKind.Minus:
      return "'-'";
    case TokenKind.Star:
      return "'*'";
    case TokenKind.Slash:
      return "'/'";
    case TokenKind.Percent:
      return "'%'";
    case TokenKind.EqEq:
      return "'=='";
    case TokenKind.BangEq:
      return "'!='";
    case TokenKind.Lt:
      return "'<'";
    case TokenKind.LtEq:
      return "'<='";
    case TokenKind.Gt:
      return "'>'";
    case TokenKind.GtEq:
      return "'>='";
    case TokenKind.AmpAmp:
      return "'&&'";
    case TokenKind.PipePipe:
      return "'||'";
    case TokenKind.Bang:
      return "'!'";
    case TokenKind.Eq:
      return "'='";
    case TokenKind.PlusEq:
      return "'+='";
    case TokenKind.MinusEq:
      return "'-='";
    case TokenKind.StarEq:
      return "'*='";
    case TokenKind.SlashEq:
      return "'/='";
    case TokenKind.PercentEq:
      return "'%='";
    case TokenKind.DotDot:
      return "'..'";
    case TokenKind.DotDotEq:
      return "'..='";
    case TokenKind.Dot:
      return "'.'";
    case TokenKind.Arrow:
      return "'->'";
    case TokenKind.Question:
      return "'?'";
    case TokenKind.LParen:
      return "'('";
    case TokenKind.RParen:
      return "')'";
    case TokenKind.LBrace:
      return "'{'";
    case TokenKind.RBrace:
      return "'}'";
    case TokenKind.LBracket:
      return "'['";
    case TokenKind.RBracket:
      return "']'";
    case TokenKind.Comma:
      return "','";
    case TokenKind.Colon:
      return "':'";
    default:
      // Keyword kinds: describe the word itself.
      for (const [word, keywordKind] of KEYWORDS) {
        if (keywordKind === kind) {
          return `'${word}'`;
        }
      }
      return kind;
  }
}
