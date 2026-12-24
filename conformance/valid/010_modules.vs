// Module imports with an alias. Companion module: valid/geometry.vs
import "geometry" as geo

fn main() {
  println(String(geo.squareArea(3)))
  println(String(geo.cubeVolume(2)))
}
