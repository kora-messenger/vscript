// structs.vs - struct declaration, methods, self, struct literals.
export struct Point {
  x: Int
  y: Int

  fn scaled(by: Int) -> Point {
    return Point { x: self.x * by, y: self.y * by }
  }

  fn lengthSquared() -> Int {
    return self.x * self.x + self.y * self.y
  }
}

fn main() {
  let p = Point { x: 3, y: 4 }
  let q = p.scaled(by: 2)
  println("scaled: " + String(q.x) + ", " + String(q.y))
  if p.lengthSquared() == 25 {
    println("3-4-5 triangle")
  }
}
