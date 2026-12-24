// Lists and maps: literals, indexing, iteration, methods.
fn main() {
  let xs: List<Int> = [3, 1, 2]
  xs.append(4)
  println(String(xs.length()))
  println(String(xs[0]))

  let counts: Map<String, Int> = Map {
    "a": 1,
    "b": 2,
  }
  println(String(counts.get("a")))

  let empty: List<Int> = []
  let emptyMap: Map<String, Int> = Map {}
  println(String(empty.length()) + String(emptyMap.size()))

  for entry in counts.entries() {
    println(entry.key + "=" + String(entry.value))
  }
}
