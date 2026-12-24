// EXPECT-ERROR: VSC3008
fn main() {
  let m: Map<List<Int>, String> = Map {}
  println(String(m.size()))
}
