// EXPECT-ERROR: VSC4006
import "helper" as helper

fn main() {
  println(String(helper.cube(3)))
}
