// throw, try, catch, and Error construction.
fn risky(n: Int) -> Int {
  if n < 0 {
    throw Error { message: "negative input", code: 7 }
  }
  return n * 2
}

fn main() -> Int {
  try {
    println(String(risky(5)))
    println(String(risky(-1)))
  } catch (e: Error) {
    eprintln(e.message)
    if e.code == 7 {
      return 1
    }
    return 2
  }
  return 0
}
