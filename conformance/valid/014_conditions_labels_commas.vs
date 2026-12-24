// The context-sensitive rules of SYNTAX.md 2.5 and 2.6, and trailing commas everywhere.
struct Point {
  x: Int
  y: Int

  fn moved(by: Int) -> Point {
    return Point { x: self.x + by, y: self.y }
  }
}

fn make(
  x: Int,
  y: Int,
) -> Point {
  return Point { x: x, y: y }
}

fn main() {
  let flag = true
  let p = make(1, 2)

  // A condition is an expression followed by a block: no parentheses needed for an identifier.
  if flag {
    println("flag")
  }

  // A struct literal in a condition must be parenthesized, because '{' would open the block.
  if (Point { x: 1, y: 2 }).x > 0 {
    println("positive")
  }

  // Labelled arguments, trailing commas, and literals across lines.
  let q = p.moved(by: 2,)
  let xs: List<Int> = [
    1,
    2,
  ]
  let m = Map {
    "a": 1,
  }
  let r = Point {
    x: 1,
    y: 2,
  }

  for value in xs {
    println(String(value))
  }
  while flag {
    break
  }
  println(String(q.x + r.y + m.size()))
}
