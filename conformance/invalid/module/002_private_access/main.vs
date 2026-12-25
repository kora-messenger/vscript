// EXPECT-ERROR: VSC4001
import "helper" as helper

fn main() {
  println(String(helper.internal()))
}
