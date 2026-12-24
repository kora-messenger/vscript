// Conditionals, loops, break, continue, ranges.
fn main() -> Int {
  var total = 0
  for i in 0..10 {
    if i == 3 {
      continue
    }
    if i == 8 {
      break
    }
    total += i
  }

  var n = 0
  while n < 5 {
    n += 1
  }

  if total > 100 {
    println("large")
  } else if total > 10 {
    println("medium")
  } else {
    println("small")
  }

  for j in 0..=3 {
    println(String(j))
  }
  return 0
}
