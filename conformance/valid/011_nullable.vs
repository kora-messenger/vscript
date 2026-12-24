// Nullable types, nil, and narrowing.
fn find(needle: String, haystack: List<String>) -> Int? {
  for i in 0..haystack.length() {
    if haystack[i] == needle {
      return i
    }
  }
  return nil
}

fn main() {
  let names = ["ada", "grace"]
  let index = find("grace", names)
  if index != nil {
    println("found at " + String(index))
  }
  let missing = find("alan", names)
  if missing == nil {
    println("not found")
  } else {
    println(String(missing))
  }
  let nothing: String? = nil
  println(String(nothing))
}
