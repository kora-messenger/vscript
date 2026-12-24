// Strings and every supported escape sequence.
fn main() {
  let plain = "hello"
  let escapes = "tab:\there\nnewline:\nquote:\" backslash:\\ nul:\0"
  let unicode = "arrow: \u{2192} smile: \u{1F600}"
  let empty = ""
  println(plain)
  println(escapes)
  println(unicode)
  println(empty)
}
