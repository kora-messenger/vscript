# VScript 0.1 Syntax

**Normative grammar.** This document defines the syntactic grammar of VScript 0.1. It is a
companion to `LANGUAGE.md`, which defines meaning. Where the two disagree about what a program
means, `LANGUAGE.md` wins; where this document does not derive a construct, the construct is a
syntax error.

The grammar is LL(1)-compatible in structure, but the parser MAY use bounded lookahead where a
construct needs it. The lexer supplies `TERM` tokens (statement terminators) per
`LANGUAGE.md` §3.7.

---

## 1. Notation

```
X := ...            production
X := A B            sequence
A | B               alternative
[ A ]               optional
{ A }               zero or more
( A )               grouping
'a'                 a literal token
```

Terminal names in capitals refer to token classes: `IDENT`, `INT`, `FLOAT`, `STRING`, `TERM`,
`EOF`.

---

## 2. Grammar

### 2.1 Program structure

```
program      := { importDecl } { topDecl } EOF

importDecl   := 'import' STRING 'as' IDENT TERM

topDecl      := [ 'export' ] ( fnDecl | structDecl | enumDecl | constDecl )
```

A `TERM` after the final declaration is optional. Any other statement at top level is a syntax
error (`VSC2001`).

### 2.2 Declarations

```
constDecl    := 'const' IDENT ':' type '=' constExpr TERM

fnDecl       := 'fn' IDENT '(' [ paramList ] ')' [ '->' type ] block

paramList    := param { ',' param } [ ',' ]
param        := IDENT ':' type

structDecl   := 'struct' IDENT '{' { structMember } '}'
structMember := fieldDecl | fnDecl
fieldDecl    := IDENT ':' type TERM

enumDecl     := 'enum' IDENT '{' IDENT { ',' IDENT } [ ',' ] '}' [ TERM ]
```

A struct body may mix fields and methods in any order. Enum members are separated by commas; a
trailing comma is permitted.

### 2.3 Types

```
type         := typeName [ typeArgs ] { '?' }
typeName     := 'Int' | 'Float' | 'Bool' | 'String' | 'Unit' | 'List' | 'Map' | IDENT
typeArgs     := '<' type { ',' type } [ ',' ] '>'

A type may carry more than one `?` syntactically so that `Int??` is a type error (`VSC3009`)
rather than a syntax error; the checker is the stage that gives it meaning.
```

`fn(T1, T2) -> R` as a type annotation is written `fnType`:

```
type         := ... | fnType
fnType       := 'fn' '(' [ type { ',' type } ] ')' [ '->' type ]
```

`T??` is rejected by the type checker (`VSC3009`), not the parser, so that the diagnostic can
explain it.

### 2.4 Statements

```
block        := '{' { statement } '}'

statement    := varDecl
              | fnDecl
              | structDecl
              | enumDecl
              | constDecl
              | exprStmt
              | ifStmt
              | whileStmt
              | forStmt
              | returnStmt
              | breakStmt
              | continueStmt
              | throwStmt
              | tryStmt
              | block

varDecl      := ( 'let' | 'var' ) IDENT [ ':' type ] [ '=' expression ] TERM
ifStmt       := 'if' expression block [ 'else' ( ifStmt | block ) ]
whileStmt    := 'while' expression block
forStmt      := 'for' IDENT 'in' expression block
returnStmt   := 'return' [ expression ] TERM
breakStmt    := 'break' TERM
continueStmt := 'continue' TERM
throwStmt    := 'throw' expression TERM
tryStmt      := 'try' block 'catch' '(' [ IDENT [ ':' type ] ] ')' block
exprStmt     := expression TERM
```

`TERM` is required after `let`/`var`, `return`, `break`, `continue`, `throw`, and expression
statements. It is not required after a block-closing `}` of `if`, `while`, `for`, `try` or a
function body.

A `TERM` is also not required directly before a closing `}`: the end of the block is
unambiguous, so `fn main() { let a = 1 }` and `struct P { x: Int }` are valid. A missing `TERM`
before any other token is a syntax error (`VSC2007`).

### 2.5 Expressions

Precedence, highest first, matching `LANGUAGE.md` §7.2:

```
expression   := assignment
assignment   := orExpr [ assignOp assignment ]
assignOp     := '=' | '+=' | '-=' | '*=' | '/=' | '%='
orExpr       := andExpr { '||' andExpr }
andExpr      := equality { '&&' equality }
equality     := comparison [ ( '==' | '!=' ) comparison ]
comparison   := range [ ( '<' | '<=' | '>' | '>=' ) range ]
range        := additive [ ( '..' | '..=' ) additive ]
additive     := multiplicative { ( '+' | '-' ) multiplicative }
multiplicative := unary { ( '*' | '/' | '%' ) unary }
unary        := ( '-' | '!' ) unary | postfix
postfix      := primary { '.' IDENT | '(' [ argList ] ')' | '[' expression ']' }
argList      := arg { ',' arg } [ ',' ]
arg             := [ IDENT ':' ] expression
primary      := INT | FLOAT | STRING | 'true' | 'false' | 'nil'
              | IDENT
              | '(' expression ')'
              | listLiteral
              | mapLiteral
              | structLiteral
listLiteral  := '[' [ expression { ',' expression } [ ',' ] ] ']'
mapLiteral   := 'Map' '{' [ mapEntry { ',' mapEntry } [ ',' ] ] '}'
mapEntry     := expression ':' expression
structLiteral:= IDENT '{' [ fieldInit { ',' fieldInit } [ ',' ] ] '}'
fieldInit    := IDENT ':' expression
```

Equality, comparison and range are non-associative: `a == b == c` and `a < b < c` and `a..b..c`
are syntax errors (`VSC2002`).

Trailing commas are accepted in argument lists, parameter lists, type argument lists and all three
literal forms, because the closing delimiter makes the end unambiguous.

A call argument may carry a label, `scaled(by: 2)`. A label is documentation and matching support
for the reader; positional and labelled arguments cannot be mixed arbitrarily, and the rule that
binds them to parameters is stated in `LANGUAGE.md` §8.

Inside a list, map or struct literal the parser ignores `TERM` tokens, so a literal may span
lines. This is a parser rule, not a lexer rule: the lexer emits terminators inside `{ }` because
`{ }` is also a block, and only the parser knows which one it is reading.

### 2.6 The `{` disambiguation rule

At the start of a statement, `{` begins a block. A type name and a struct literal type may be qualified by a module alias (`shapes.Point`), which is
the only way to name a type that lives in another module (MODULES.md section 4). More than one
`.` is a syntax error.

`Ident {` is a struct literal, and `Map {` is a
map literal, only in expression position. Therefore a statement may not begin with a struct or map
literal; `Point { x: 1 }` on its own line is a syntax error (`VSC2003`). Assign it to a binding
or call a function with it instead.

The same ambiguity exists in the condition of `if`, `while` and the iterable of `for`, where `{`
starts the body rather than a literal: in `if flag {`, the `{` opens the block. A struct or map
literal therefore may not appear unparenthesized in a condition. Write
`if (Point { x: 1 }).x > 0 {` when a literal is genuinely needed there. This rule is stated here
because it is the one place where VScript's grammar is context sensitive.

### 2.7 `self`

`self` is available as an identifier only inside a struct method body. Outside, it is an
undeclared name (`VSC3006`), not a keyword.

---

## 3. Reserved and rejected forms

These are recognised by the lexer and MUST be rejected with the stated code:

| Form                                             | Result                                           |
| ------------------------------------------------ | ------------------------------------------------ |
| single-quoted text `'a'`                         | `VSC1010` (use double quotes; no character type) |
| reserved word used as a name                     | `VSC1011`                                        |
| `T??`                                            | `VSC3009`                                        |
| `a < b < c`, `a == b == c`                       | `VSC2002`                                        |
| statement starting with `Ident {`                | `VSC2003`                                        |
| `match`, `async`, `await`, `spawn`, `trait`, ... | `VSC1011` as a name; `VSC2004` as a construct    |

---

## 4. Worked examples

```vs
// hello.vs
fn main() {
  println("Hello, VScript.")
}
```

```vs
// fib.vs
fn fib(n: Int) -> Int {
  if n < 2 {
    return n
  }
  return fib(n - 1) + fib(n - 2)
}

fn main() -> Int {
  for i in 0..10 {
    println(fib(i).toString())
  }
  return 0
}
```

```vs
// structs.vs
export struct Point {
  x: Int
  y: Int

  fn scaled(by: Int) -> Point {
    return Point { x: self.x * by, y: self.y * by }
  }
}

fn main() {
  let p = Point { x: 2, y: 3 }
  let q = p.scaled(by: 4)
  println(q.x.toString())
}
```

```vs
// errors.vs
fn parseAge(text: String) -> Int {
  let n = text.toInt()
  if n < 0 {
    throw Error { message: "age must not be negative", code: 1 }
  }
  return n
}

fn main() -> Int {
  try {
    println(parseAge("42").toString())
  } catch (e: Error) {
    eprintln(e.message)
    return 1
  }
  return 0
}
```

Every example in this section is also present under `examples/` and is checked by the conformance
runner once the parser milestone lands. Until then only its lexical validity is checked, and the
runner reports it as `lexical-only`.
