// EXPECT-LIB: a module whose exports are used by main.vs.
export struct Point {
  x: Int
  y: Int
}

export fn origin() -> Point {
  return Point { x: 0, y: 0 }
}

fn hidden() -> Int {
  return 42
}
