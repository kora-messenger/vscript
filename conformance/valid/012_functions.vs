// Functions: parameters, return types, recursion, function values, Unit.
fn square(n: Int) -> Int {
  return n * n
}

fn apply(f: fn(Int) -> Int, value: Int) -> Int {
  return f(value)
}

fn greet(name: String) {
  println("hello, " + name)
}

fn factorial(n: Int) -> Int {
  if n <= 1 {
    return 1
  }
  return n * factorial(n - 1)
}

fn main() {
  let f = square
  println(String(apply(f, 7)))
  greet("world")
  println(String(factorial(10)))
  let _unused: Int = 0
}
