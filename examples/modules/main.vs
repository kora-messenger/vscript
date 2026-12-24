// main.vs - imports a sibling module.
import "geometry" as geo

fn main() {
  println("area: " + String(geo.squareArea(7)))
}
