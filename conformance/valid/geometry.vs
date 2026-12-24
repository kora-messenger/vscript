// EXPECT-LIB: a library module with no main.
export fn squareArea(side: Int) -> Int {
  return side * side
}

export fn cubeVolume(side: Int) -> Int {
  return side * squareArea(side)
}

fn internal() -> Int {
  return 0
}
