// Statement termination and continuation rules (LANGUAGE.md 3.7).
struct Point {
  x: Int
  y: Int
}

fn add(a: Int, b: Int) -> Int {
  return a + b
}

fn main() {
  // bracket continuation: no statement terminator inside ( or [
  let a = add(
    1,
    2,
  )

  // trailing operator continuation
  let b = 1 +
    2 +
    3

  // list literals span lines
  let c = [
    1,
    2,
    3,
  ]

  // struct literals span lines: the parser skips terminators inside braces
  let p = Point {
    x: 1,
    y: 2,
  }

  // semicolons are optional terminators
  let d = 4;
  let e = 5

  println(String(a + b + d + e + p.x))
  println(String(c.length()))
}
