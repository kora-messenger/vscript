// EXPECT-ERROR: VSC4004
import "helper" as helper
import "helper" as helper

fn main() {
  println(String(helper.one()))
}
