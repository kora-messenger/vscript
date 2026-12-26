// std/string - documented string helpers.
//
// Reference: specification/STDLIB.md §5.2. The primitives are String methods (§4.1); this module
// gives them stable names and adds the operations that need a loop.

export fn isEmpty(value: String) -> Bool {
  return value.isEmpty()
}

export fn upper(value: String) -> String {
  return value.toUpperCase()
}

export fn lower(value: String) -> String {
  return value.toLowerCase()
}

export fn trim(value: String) -> String {
  return value.trim()
}

export fn contains(value: String, needle: String) -> Bool {
  return value.contains(needle)
}

export fn startsWith(value: String, prefix: String) -> Bool {
  return value.startsWith(prefix)
}

export fn endsWith(value: String, suffix: String) -> Bool {
  return value.endsWith(suffix)
}

// Position of the first occurrence, or -1 when the needle is absent.
export fn indexOf(value: String, needle: String) -> Int {
  return value.indexOf(needle)
}

export fn replace(value: String, pattern: String, replacement: String) -> String {
  return value.replace(pattern, replacement)
}

export fn split(value: String, separator: String) -> List<String> {
  return value.split(separator)
}

// Characters from start up to but not including end.
export fn substring(value: String, start: Int, end: Int) -> String {
  return value.substring(start, end)
}

// value repeated count times; a count below one yields the empty string.
export fn repeat(value: String, count: Int) -> String {
  var out = ""
  var index = 0
  while index < count {
    out = out + value
    index += 1
  }
  return out
}

// The characters of value in reverse order.
export fn reverse(value: String) -> String {
  var out = ""
  var index = value.length() - 1
  while index >= 0 {
    out = out + value.substring(index, index + 1)
    index -= 1
  }
  return out
}

// parts joined by separator, in order.
export fn join(parts: List<String>, separator: String) -> String {
  var out = ""
  var first = true
  for part in parts {
    if !first {
      out = out + separator
    }
    out = out + part
    first = false
  }
  return out
}

// value padded on the left with fill until it is at least width characters wide.
export fn padStart(value: String, width: Int, fill: String) -> String {
  if fill.isEmpty() {
    return value
  }
  var out = value
  while out.length() < width {
    out = fill + out
  }
  return out
}
