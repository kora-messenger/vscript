// EXPECT-ERROR: VSC3003
fn find() -> Int? {
  return nil
}

fn main() {
  let n: Int = find()
  println(String(n))
}
