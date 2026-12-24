/// A documentation comment attached to main.
/// It spans two lines.
fn main() {
  // a line comment
  let a = 1 // trailing comment
  /* a block comment */
  let b = 2
  /* a block comment
     spanning lines */
  let c = 3
  /* a /* nested marker is plain text, comments do not nest */
  let d = 4
  println(String(a + b + c + d))
}
