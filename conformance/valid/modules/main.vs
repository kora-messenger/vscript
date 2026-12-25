// Cross-module references: an exported function, an exported struct type and its literal.
import "shapes" as shapes

fn main() {
  let p: shapes.Point = shapes.Point { x: 3, y: 4 }
  let o = shapes.origin()
  println(String(p.x + o.y))
}
