// Structs with methods, enums, and member access.
enum Direction {
  North,
  South,
  East,
  West,
}

struct Vector {
  x: Int
  y: Int

  fn plus(other: Vector) -> Vector {
    return Vector { x: self.x + other.x, y: self.y + other.y }
  }

  fn isZero() -> Bool {
    return self.x == 0 && self.y == 0
  }
}

fn main() {
  let a = Vector { x: 1, y: 2 }
  let b = Vector { x: 3, y: 4 }
  let c = a.plus(b)
  println(String(c.x) + "," + String(c.y))
  if a.isZero() {
    println("zero")
  }
  let d = Direction.North
  if d == Direction.North {
    println("north")
  }
}
