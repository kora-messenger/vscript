// Every operator, at every precedence level.
fn main() {
  let a = 1 + 2 * 3 - 4 / 2 % 3
  let b = (1 + 2) * (3 - 4)
  let c = -a
  let d = !true || false && true
  let e = a == b || a != c
  let f = a < b && b <= c || c > a && a >= b
  var g = 1
  g += 2
  g -= 1
  g *= 3
  g /= 2
  g %= 5
  let h = 0..10
  let i = 0..=10
  let j = 1.5 + 2.5
  println(String(a + b + c + g))
  // d, e and f are Bool: VScript does not add a Bool to a number, so they print separately.
  println(String(d) + String(e) + String(f))
  println(String(h) + String(i) + String(j))
}
