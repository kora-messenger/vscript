// EXPECT-ERROR: VSC4002
import "a" as a

fn main() {
  println(String(a.ping()))
}
