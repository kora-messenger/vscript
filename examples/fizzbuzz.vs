// fizzbuzz.vs - loops, conditionals, integer arithmetic, string concatenation.
const LIMIT: Int = 30

fn classify(n: Int) -> String {
  if n % 15 == 0 {
    return "FizzBuzz"
  }
  if n % 3 == 0 {
    return "Fizz"
  }
  if n % 5 == 0 {
    return "Buzz"
  }
  return String(n)
}

fn main() -> Int {
  for i in 1..=LIMIT {
    println(classify(i))
  }
  return 0
}
