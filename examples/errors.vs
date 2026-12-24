// errors.vs - throwing and catching an Error value.
export struct ParseFailure {
  message: String
  code: Int
}

fn parsePort(text: String) -> Int {
  let value = Int(text)
  if value < 1 || value > 65535 {
    throw Error { message: "port out of range: " + text, code: 2 }
  }
  return value
}

fn main() -> Int {
  try {
    println(String(parsePort("8080")))
    println(String(parsePort("70000")))
  } catch (e: Error) {
    eprintln("failed: " + e.message)
    return 1
  }
  return 0
}
