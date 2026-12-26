/** The formatting rules of specification/FORMAT.md, one rule at a time. */

import { describe, expect, it } from 'vitest';

import { format, isFormatted } from '../src/index.js';

/** Formats and asserts the result parsed, which every style case must. */
function fmt(source: string, lineWidth?: number): string {
  const result = format(source, lineWidth === undefined ? {} : { lineWidth });
  if (!result.ok) {
    throw new Error(
      `expected formattable source, got ${result.diagnostics.map((d) => d.code).join(', ')}`,
    );
  }
  return result.code;
}

describe('files and blank lines', () => {
  it('formats an empty file to an empty file', () => {
    expect(fmt('')).toBe('');
    expect(fmt('\n\n')).toBe('');
  });

  it('keeps a comment-only file', () => {
    expect(fmt('// just a note\n')).toBe('// just a note\n');
  });

  it('separates imports from declarations with one blank line', () => {
    expect(fmt('import "a" as a\nimport "b" as b\nfn main() {}\n')).toBe(
      'import "a" as a\nimport "b" as b\n\nfn main() {}\n',
    );
  });

  it('puts one blank line between declarations', () => {
    expect(fmt('fn a() {}\nfn b() {}\n\n\n\nfn c() {}\n')).toBe(
      'fn a() {}\n\nfn b() {}\n\nfn c() {}\n',
    );
  });

  it('collapses runs of blank lines inside a block to one', () => {
    expect(fmt('fn main() {\n  let a = 1\n\n\n  let b = 2\n}\n')).toBe(
      'fn main() {\n  let a = 1\n\n  let b = 2\n}\n',
    );
  });

  it('removes blank lines that were not there', () => {
    expect(fmt('fn main() {\n  let a = 1\n  let b = 2\n}\n')).toBe(
      'fn main() {\n  let a = 1\n  let b = 2\n}\n',
    );
  });

  it('keeps an empty block on one line', () => {
    expect(fmt('fn main() {\n}\n')).toBe('fn main() {}\n');
  });
});

describe('declarations', () => {
  it('formats a function with parameters and a return type', () => {
    expect(fmt('export fn  add( a:Int,b : Int )->Int{return a+b}\n')).toBe(
      'export fn add(a: Int, b: Int) -> Int {\n  return a + b\n}\n',
    );
  });

  it('formats a function with no return type', () => {
    expect(fmt('fn main(){}')).toBe('fn main() {}\n');
  });

  it('formats let, var and const', () => {
    expect(fmt('fn main() {\nlet x:Int=1\nvar y=2\nconst Z:Int=3\n}\n')).toBe(
      'fn main() {\n  let x: Int = 1\n  var y = 2\n  const Z: Int = 3\n}\n',
    );
  });

  it('formats an exported constant', () => {
    expect(fmt('export const LIMIT:Int=10\n')).toBe('export const LIMIT: Int = 10\n');
  });

  it('formats a struct with fields and methods, one blank line between them', () => {
    expect(
      fmt('struct Point{x:Int\ny:Float\nfn sum()->Float{return self.y}\nfn other(){}}\n'),
    ).toBe(
      'struct Point {\n  x: Int\n  y: Float\n\n  fn sum() -> Float {\n    return self.y\n  }\n  fn other() {}\n}\n',
    );
  });

  it('formats an exported struct with no members', () => {
    expect(fmt('export struct Empty{}\n')).toBe('export struct Empty {}\n');
  });

  it('formats an enum with comma separated members', () => {
    expect(fmt('enum Color{Red,Green,Blue,}\n')).toBe(
      'enum Color {\n  Red,\n  Green,\n  Blue\n}\n',
    );
  });

  it('formats type annotations, including generics, nullables and function types', () => {
    expect(
      fmt('fn main() {\n  let a: List<Map<String, Int?>> = []\n  let f: fn(Int) -> Int = g\n}\n'),
    ).toBe('fn main() {\n  let a: List<Map<String, Int?>> = []\n  let f: fn(Int) -> Int = g\n}\n');
  });
});

describe('statements', () => {
  it('formats if, else if and else', () => {
    expect(fmt('fn main(){if a{}else if b{}else{}}\n')).toBe(
      'fn main() {\n  if a {} else if b {} else {}\n}\n',
    );
  });

  it('formats while and for', () => {
    expect(fmt('fn main(){while a<3{a+=1}\nfor x in xs{println(x)}}\n')).toBe(
      'fn main() {\n  while a < 3 {\n    a += 1\n  }\n  for x in xs {\n    println(x)\n  }\n}\n',
    );
  });

  it('formats try and catch with a parameter', () => {
    expect(fmt('fn main(){try{work()}catch(e:Error){handle(e)}}\n')).toBe(
      'fn main() {\n  try {\n    work()\n  } catch (e: Error) {\n    handle(e)\n  }\n}\n',
    );
  });

  it('formats try and catch without a parameter', () => {
    expect(fmt('fn main(){try{work()}catch(){handle()}}\n')).toBe(
      'fn main() {\n  try {\n    work()\n  } catch () {\n    handle()\n  }\n}\n',
    );
  });

  it('formats throw, return, break and continue', () => {
    expect(
      fmt(
        'fn main(){throw Error{message:"x",code:1}}\nfn f()->Int{break}\nfn g(){continue}\nfn h()->Int{return 1}\n',
      ),
    ).toBe(
      'fn main() {\n  throw Error { message: "x", code: 1 }\n}\n\nfn f() -> Int {\n  break\n}\n\nfn g() {\n  continue\n}\n\nfn h() -> Int {\n  return 1\n}\n',
    );
  });

  it('formats a bare block statement', () => {
    expect(fmt('fn main(){{let a=1}}\n')).toBe('fn main() {\n  {\n    let a = 1\n  }\n}\n');
  });
});

describe('expressions', () => {
  it('spaces binary operators and leaves calls tight', () => {
    expect(fmt('fn main(){let x=1+2*3-4/5%6}\n')).toBe(
      'fn main() {\n  let x = 1 + 2 * 3 - 4 / 5 % 6\n}\n',
    );
  });

  it('spaces comparisons and logical operators', () => {
    expect(fmt('fn main(){if a==b&&c!=d||e<=f{}}\n')).toBe(
      'fn main() {\n  if a == b && c != d || e <= f {}\n}\n',
    );
  });

  it('spaces the range operators', () => {
    expect(fmt('fn main(){let r=1..=3\nlet s=1..3}\n')).toBe(
      'fn main() {\n  let r = 1..=3\n  let s = 1..3\n}\n',
    );
  });

  it('keeps parentheses that grouping needs', () => {
    expect(fmt('fn main(){let x=(1+2)*3\nlet y=a-(b-c)}\n')).toBe(
      'fn main() {\n  let x = (1 + 2) * 3\n  let y = a - (b - c)\n}\n',
    );
  });

  it('drops parentheses that grouping does not need', () => {
    expect(fmt('fn main(){let x=(a*b)+c\nlet y=(a)}\n')).toBe(
      'fn main() {\n  let x = a * b + c\n  let y = a\n}\n',
    );
  });

  it('formats unary operators without a space', () => {
    expect(fmt('fn main(){let x= -1\nlet y=!flag\nlet z= - -1}\n')).toBe(
      'fn main() {\n  let x = -1\n  let y = !flag\n  let z = -(-1)\n}\n',
    );
  });

  it('formats member access, indexing and calls', () => {
    expect(fmt('fn main(){let x=a.b.c( 1,2 )[0].d}\n')).toBe(
      'fn main() {\n  let x = a.b.c(1, 2)[0].d\n}\n',
    );
  });

  it('formats named arguments', () => {
    expect(fmt('fn main(){scale(by:2,of:x)}\n')).toBe('fn main() {\n  scale(by: 2, of: x)\n}\n');
  });

  it('formats list, map and struct literals', () => {
    expect(fmt('fn main(){let l=[1,2,3]\nlet m=Map{"a":1}\nlet p=Point{x:1,y:2}}\n')).toBe(
      'fn main() {\n  let l = [1, 2, 3]\n  let m = Map { "a": 1 }\n  let p = Point { x: 1, y: 2 }\n}\n',
    );
  });

  it('formats empty literals without inner spaces', () => {
    expect(fmt('fn main(){let l=[]\nlet m=Map{}\nlet p=Point{}}\n')).toBe(
      'fn main() {\n  let l = []\n  let m = Map {}\n  let p = Point {}\n}\n',
    );
  });

  it('keeps string escapes and numeric separators exactly as written', () => {
    const source =
      'fn main() {\n  let s = "a\\tb\\u{41}"\n  let n = 1_000_000\n  let f = 1.50e3\n}\n';
    expect(fmt(source)).toBe(source);
  });

  it('keeps unicode strings', () => {
    // Identifiers are ASCII (LANGUAGE.md 3.2), so only string contents may be non-ASCII.
    const source = 'fn main() {\n  println("héllo, 世界")\n}\n';
    expect(fmt(source)).toBe(source);
  });

  it('keeps the parentheses a condition needs for a struct literal', () => {
    // The parser drops the parentheses, and printing without them would make `{` open the block.
    expect(fmt('fn main(){if (Point{x:1}).x>0{}}\n')).toBe(
      'fn main() {\n  if (Point { x: 1 }).x > 0 {}\n}\n',
    );
  });
});

describe('line width', () => {
  it('breaks a long argument list inside the parentheses', () => {
    const source = 'fn main() {\n  call(firstArgument, secondArgument, thirdArgument)\n}\n';
    expect(fmt(source, 30)).toBe(
      'fn main() {\n  call(\n    firstArgument,\n    secondArgument,\n    thirdArgument\n  )\n}\n',
    );
  });

  it('breaks a long parameter list', () => {
    expect(fmt('fn f(alpha: Int, beta: Int, gamma: Int) {}\n', 24)).toBe(
      'fn f(\n  alpha: Int,\n  beta: Int,\n  gamma: Int\n) {}\n',
    );
  });

  it('breaks a long list literal', () => {
    expect(fmt('fn main() {\n  let values = [111, 222, 333, 444]\n}\n', 24)).toBe(
      'fn main() {\n  let values = [\n    111,\n    222,\n    333,\n    444\n  ]\n}\n',
    );
  });

  it('never breaks a binary expression, because a break would end the statement', () => {
    const source = 'fn main() {\n  let total = firstValue + secondValue + thirdValue\n}\n';
    expect(fmt(source, 20)).toBe(source);
  });

  it('leaves a call that fits on one line', () => {
    const source = 'fn main() {\n  call(1, 2)\n}\n';
    expect(fmt(source, 80)).toBe(source);
  });
});

describe('comments', () => {
  it('keeps a leading comment on its own line', () => {
    expect(fmt('// why\nfn main() {}\n')).toBe('// why\nfn main() {}\n');
  });

  it('keeps a trailing comment on the same line', () => {
    expect(fmt('fn main() {\n  let x = 1 // count\n}\n')).toBe(
      'fn main() {\n  let x = 1 // count\n}\n',
    );
  });

  it('keeps a comment inside a block before a statement', () => {
    expect(fmt('fn main() {\n  // step one\n  let x = 1\n}\n')).toBe(
      'fn main() {\n  // step one\n  let x = 1\n}\n',
    );
  });

  it('keeps a comment before a closing brace', () => {
    expect(fmt('fn main() {\n  let x = 1\n  // done\n}\n')).toBe(
      'fn main() {\n  let x = 1\n  // done\n}\n',
    );
  });

  it('keeps a comment at the end of the file', () => {
    expect(fmt('fn main() {}\n\n// trailing note\n')).toBe('fn main() {}\n\n// trailing note\n');
  });

  it('keeps a multi-line block comment and re-indents it', () => {
    expect(fmt('fn main() {\n/* first\n     second */\n  let x = 1\n}\n')).toBe(
      'fn main() {\n  /* first\n  second */\n  let x = 1\n}\n',
    );
  });

  it('keeps a comment between declarations', () => {
    expect(fmt('fn a() {}\n// about b\nfn b() {}\n')).toBe('fn a() {}\n\n// about b\nfn b() {}\n');
  });

  it('keeps a comment inside a struct body', () => {
    expect(fmt('struct P {\n  // the x axis\n  x: Int\n}\n')).toBe(
      'struct P {\n  // the x axis\n  x: Int\n}\n',
    );
  });
});

describe('invalid source', () => {
  it('reports a syntax error and returns the input unchanged', () => {
    const source = 'fn main( {\n';
    const result = format(source);
    expect(result.ok).toBe(false);
    expect(result.code).toBe(source);
    expect(result.diagnostics.some((diagnostic) => diagnostic.code === 'VSC2008')).toBe(true);
  });

  it('reports an unterminated string', () => {
    const result = format('fn main() {\n  let s = "oops\n}\n');
    expect(result.ok).toBe(false);
    expect(result.diagnostics.length).toBeGreaterThan(0);
  });

  it('never calls unparseable source formatted', () => {
    expect(isFormatted('fn main( {\n')).toBe(false);
  });
});

describe('idempotence', () => {
  const messy = [
    '// header',
    'import "std/math" as math',
    '',
    'struct  Point { x:Int',
    '  y:Int }',
    '',
    'enum Dir{Up,Down}',
    '',
    'fn  main( ) {',
    '   let p=Point{x:1,y:2}',
    '     if p.x>0&&p.y>0 { println( "q1" ) }',
    '  for i in 1..=3 { println(String(i)) }',
    '}',
  ].join('\n');

  it('formats the same way twice', () => {
    const once = fmt(messy);
    const twice = fmt(once);
    expect(twice).toBe(once);
  });

  it('reports an already formatted file as formatted', () => {
    expect(isFormatted(fmt(messy))).toBe(true);
  });
});
