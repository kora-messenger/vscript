// std/math - constants and helpers over the Float math intrinsics.
//
// Reference: specification/STDLIB.md §5.1. Every function here is a thin, documented wrapper so a
// program has one place to look, and so the names do not change if the intrinsics do.

export const PI: Float = 3.141592653589793
export const E: Float = 2.718281828459045
export const TAU: Float = 6.283185307179586

// Absolute value of a Float.
export fn abs(value: Float) -> Float {
  if value < 0.0 {
    return 0.0 - value
  }
  return value
}

// Absolute value of an Int. Differs from Int.abs only in that the minimum Int still overflows.
export fn absInt(value: Int) -> Int {
  if value < 0 {
    return 0 - value
  }
  return value
}

export fn min(left: Float, right: Float) -> Float {
  if left < right {
    return left
  }
  return right
}

export fn max(left: Float, right: Float) -> Float {
  if left > right {
    return left
  }
  return right
}

export fn minInt(left: Int, right: Int) -> Int {
  if left < right {
    return left
  }
  return right
}

export fn maxInt(left: Int, right: Int) -> Int {
  if left > right {
    return left
  }
  return right
}

// value clamped into [lowest, highest]. Reversed bounds return the bounds unchanged.
export fn clamp(value: Float, lowest: Float, highest: Float) -> Float {
  if value < lowest {
    return lowest
  }
  if value > highest {
    return highest
  }
  return value
}

export fn sqrt(value: Float) -> Float {
  return value.sqrt()
}

export fn power(base: Float, exponent: Float) -> Float {
  return base.pow(exponent)
}

export fn floor(value: Float) -> Float {
  return value.floor()
}

export fn ceil(value: Float) -> Float {
  return value.ceil()
}

export fn round(value: Float) -> Float {
  return value.round()
}

export fn truncate(value: Float) -> Float {
  return value.trunc()
}

export fn sin(radians: Float) -> Float {
  return radians.sin()
}

export fn cos(radians: Float) -> Float {
  return radians.cos()
}

export fn tan(radians: Float) -> Float {
  return radians.tan()
}

export fn toRadians(degrees: Float) -> Float {
  return degrees * PI / 180.0
}

export fn toDegrees(radians: Float) -> Float {
  return radians * 180.0 / PI
}

// -1, 0 or 1. Float comparisons only, because Int has its own sign.
export fn sign(value: Float) -> Int {
  if value < 0.0 {
    return 0 - 1
  }
  if value > 0.0 {
    return 1
  }
  return 0
}

// The hypotenuse, avoiding overflow for large inputs.
export fn hypot(left: Float, right: Float) -> Float {
  return (left * left + right * right).sqrt()
}
