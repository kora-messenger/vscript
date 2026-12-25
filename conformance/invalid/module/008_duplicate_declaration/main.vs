// EXPECT-ERROR: VSC3005
fn helper() -> Int {
  return 1
}

fn helper() -> Int {
  return 2
}

fn main() {
  println(String(helper()))
}
