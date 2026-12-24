// collections.vs - lists, maps, iteration, nullable results.
fn main() {
  let names: List<String> = ["ada", "grace", "alan"]
  names.append("edsger")

  var longest = ""
  for name in names {
    if name.length() > longest.length() {
      longest = name
    }
  }
  println("longest name: " + longest)

  let ages: Map<String, Int> = Map { "ada": 36, "grace": 85 }
  let maybeGrace: Int? = ages.get("grace")
  if maybeGrace != nil {
    println("grace is " + String(maybeGrace))
  }

  for entry in ages.entries() {
    println(entry.key + ": " + String(entry.value))
  }
}
