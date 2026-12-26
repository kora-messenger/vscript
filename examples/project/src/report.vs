// A project module: everything here is private unless it is exported.

import "std/collections" as collections

export fn longest(words: List<String>) -> String {
  let found = collections.maxLength(words)
  if found != nil {
    return found
  }
  return ""
}
