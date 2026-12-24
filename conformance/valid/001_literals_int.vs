// Integers in every base, with digit separators.
fn main() {
  let a = 0
  let b = 42
  let c = 1_000_000
  let d = 0xFF
  let e = 0b1010_0101
  let f = 0o755
  let g = 9223372036854775807
  println(String(a + b + c + d + e + f))
  println(String(g))
}
