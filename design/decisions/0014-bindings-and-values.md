# 0014. `let` freezes the binding, `const` freezes the value

**Status:** accepted (Milestone 4)

## Context

Two rules were possible and both appear in real languages. If `let` froze the value as well as the
name, then `let xs = [1]` followed by `xs.append(2)` would be an error, and so would
`self.value += by` inside a method, because `self` is an implicit `let`. The examples in this
repository do both, and forbidding them would make collections useless without `var` and methods
unable to update their receiver.

## Decision

- `let` freezes the **binding**: the name cannot be rebound (`VSC3004`). Mutation of the referenced
  value is allowed.
- `var` allows rebinding as well as mutation.
- `const` freezes both the binding and the value, so mutating methods and field assignment through a
  `const` are `VSC3004`.
- Parameters and `self` behave like `let`.

## Consequences

- `var` means "this name will be reassigned", which is the only thing it needs to mean.
- A `const` is a genuine constant: `const CONFIG: Map<String, String>` cannot be changed after
  construction, which is what a reader expects from the keyword.
- The checker enforces this from the root binding of an assignment target, so `a.b.c = 1` is
  rejected when `a` is a `const` and allowed when it is a `let`.
