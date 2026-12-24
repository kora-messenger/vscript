// EXPECT-ERROR: VSC2003
struct Point {
  x: Int
}

fn main() {
  Point { x: 1 }
}
