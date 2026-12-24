// EXPECT-ERROR: VSC3018
fn outer() -> Int {
  let base = 10
  fn inner() -> Int {
    return base
  }
  return inner()
}
