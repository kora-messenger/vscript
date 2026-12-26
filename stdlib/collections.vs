// std/collections - documented helpers for lists and maps.
//
// Reference: specification/STDLIB.md §5.3. The language has no user-defined generics yet, so the
// helpers are provided per element type (Int, Float, String) rather than as one generic function.

// ---------------------------------------------------------------- private helpers

// Insert value into target, keeping target ascending.
fn insertInt(target: List<Int>, value: Int) {
  var index = 0
  while index < target.length() {
    if value < target[index] {
      target.append(value)
      var cursor = target.length() - 1
      while cursor > index {
        target[cursor] = target[cursor - 1]
        cursor -= 1
      }
      target[index] = value
      return
    }
    index += 1
  }
  target.append(value)
}

// Insert value into target, keeping target ascending by code point.
fn insertString(target: List<String>, value: String) {
  var index = 0
  while index < target.length() {
    if value.compareTo(target[index]) < 0 {
      target.append(value)
      var cursor = target.length() - 1
      while cursor > index {
        target[cursor] = target[cursor - 1]
        cursor -= 1
      }
      target[index] = value
      return
    }
    index += 1
  }
  target.append(value)
}

// ---------------------------------------------------------------- sums and aggregates

export fn sum(values: List<Int>) -> Int {
  var total = 0
  for value in values {
    total += value
  }
  return total
}

export fn sumFloats(values: List<Float>) -> Float {
  var total = 0.0
  for value in values {
    total += value
  }
  return total
}

// nil when the list is empty.
export fn average(values: List<Float>) -> Float? {
  if values.isEmpty() {
    return nil
  }
  return sumFloats(values) / values.length().toFloat()
}

export fn minInt(values: List<Int>) -> Int? {
  if values.isEmpty() {
    return nil
  }
  var lowest = values[0]
  for value in values {
    if value < lowest {
      lowest = value
    }
  }
  return lowest
}

export fn maxInt(values: List<Int>) -> Int? {
  if values.isEmpty() {
    return nil
  }
  var highest = values[0]
  for value in values {
    if value > highest {
      highest = value
    }
  }
  return highest
}

export fn minFloat(values: List<Float>) -> Float? {
  if values.isEmpty() {
    return nil
  }
  var lowest = values[0]
  for value in values {
    if value < lowest {
      lowest = value
    }
  }
  return lowest
}

export fn maxFloat(values: List<Float>) -> Float? {
  if values.isEmpty() {
    return nil
  }
  var highest = values[0]
  for value in values {
    if value > highest {
      highest = value
    }
  }
  return highest
}

// The longest string, or nil when the list is empty. Ties keep the first seen.
export fn maxLength(values: List<String>) -> String? {
  if values.isEmpty() {
    return nil
  }
  var longest = values[0]
  for value in values {
    if value.length() > longest.length() {
      longest = value
    }
  }
  return longest
}

// ---------------------------------------------------------------- searching

export fn containsInt(values: List<Int>, needle: Int) -> Bool {
  return values.contains(needle)
}

export fn containsString(values: List<String>, needle: String) -> Bool {
  return values.contains(needle)
}

// Position of needle, or nil when it is absent.
export fn indexOfInt(values: List<Int>, needle: Int) -> Int? {
  var index = 0
  while index < values.length() {
    if values[index] == needle {
      return index
    }
    index += 1
  }
  return nil
}

export fn indexOfString(values: List<String>, needle: String) -> Int? {
  var index = 0
  while index < values.length() {
    if values[index] == needle {
      return index
    }
    index += 1
  }
  return nil
}

export fn countInt(values: List<Int>, needle: Int) -> Int {
  var total = 0
  for value in values {
    if value == needle {
      total += 1
    }
  }
  return total
}

// ---------------------------------------------------------------- transforming

// A new list in ascending order. The input is not changed.
export fn sortInts(values: List<Int>) -> List<Int> {
  let sorted: List<Int> = []
  for value in values {
    insertInt(sorted, value)
  }
  return sorted
}

// A new list in ascending order. The input is not changed.
export fn sortStrings(values: List<String>) -> List<String> {
  let sorted: List<String> = []
  for value in values {
    insertString(sorted, value)
  }
  return sorted
}

export fn reverseInts(values: List<Int>) -> List<Int> {
  let out: List<Int> = []
  var index = values.length() - 1
  while index >= 0 {
    out.append(values[index])
    index -= 1
  }
  return out
}

export fn reverseStrings(values: List<String>) -> List<String> {
  let out: List<String> = []
  var index = values.length() - 1
  while index >= 0 {
    out.append(values[index])
    index -= 1
  }
  return out
}

// The distinct values, in first-seen order.
export fn uniqueInts(values: List<Int>) -> List<Int> {
  let out: List<Int> = []
  for value in values {
    if !out.contains(value) {
      out.append(value)
    }
  }
  return out
}

export fn uniqueStrings(values: List<String>) -> List<String> {
  let out: List<String> = []
  for value in values {
    if !out.contains(value) {
      out.append(value)
    }
  }
  return out
}

// The first count values; a count beyond the list is the whole list.
export fn takeInts(values: List<Int>, count: Int) -> List<Int> {
  let out: List<Int> = []
  var index = 0
  while index < count && index < values.length() {
    out.append(values[index])
    index += 1
  }
  return out
}

// Everything after the first count values.
export fn dropInts(values: List<Int>, count: Int) -> List<Int> {
  let out: List<Int> = []
  var index = count
  while index < values.length() {
    if index >= 0 {
      out.append(values[index])
    }
    index += 1
  }
  return out
}

// ---------------------------------------------------------------- maps

// The value for key, or fallback when the key is absent.
export fn mapGetOrInt(entries: Map<String, Int>, key: String, fallback: Int) -> Int {
  let found: Int? = entries.get(key)
  if found != nil {
    return found
  }
  return fallback
}

export fn mapGetOrString(entries: Map<String, String>, key: String, fallback: String) -> String {
  let found: String? = entries.get(key)
  if found != nil {
    return found
  }
  return fallback
}

// The keys in insertion order.
export fn mapKeys(entries: Map<String, Int>) -> List<String> {
  return entries.keys()
}

// The values in insertion order.
export fn mapValues(entries: Map<String, Int>) -> List<Int> {
  return entries.values()
}
