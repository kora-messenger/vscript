// A small project: one entry point, one project module, and two standard-library modules.
//
//   vsc run examples/project
//   vsc check examples/project
//   vsc build examples/project

import "report" as report
import "std/collections" as collections
import "std/string" as text

fn main() {
  let words = text.split("the quick brown fox jumps over the lazy dog", " ")
  println("words: " + String(words.length()))
  println("longest: " + report.longest(words))
  println("sorted: " + text.join(collections.sortStrings(collections.uniqueStrings(words)), " "))
}
