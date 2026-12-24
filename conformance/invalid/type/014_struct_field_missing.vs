// EXPECT-ERROR: VSC3019
struct Point {
  x: Int
  y: Int
}

fn main() {
  let p = Point { x: 1 }
  println(String(p.x))
}
