# The `vsc` command line

`vsc` is the entry point of the toolchain: it creates projects, checks them, builds bytecode and
runs programs. It is a thin layer over the same pipeline the libraries expose, so a command can
never accept a program the compiler would reject.

```bash
npm install
npm run build
node compiler/cli/dist/bin.js <command>     # or link it: npm link -w @vscript/cli
```

## Commands

| Command                          | What it does                                                                                         |
| -------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `vsc init [directory]`           | Creates `vsc.json`, `src/main.vs` and `src/greeting.vs` in the directory (default: the current one). |
| `vsc check <file\|directory>`    | Parses, resolves, type-checks, lowers, compiles and validates. Never executes.                       |
| `vsc run <file\|directory>`      | The same pipeline, then executes the program in the VM.                                              |
| `vsc build <file\|directory>`    | The same pipeline, then writes `build/<name>.vsb`. Never executes.                                   |
| `vsc help`, `--help`, `-h`       | Usage.                                                                                               |
| `vsc version`, `--version`, `-V` | `vsc 0.1.0`.                                                                                         |

Options:

- `--out <path>`: where `build` writes its artifact. Default `build/<name>.vsb` beside the entry.
- `--max-steps <count>`: instruction limit for `run`. Default 5,000,000.
- `--write`: `fmt` rewrites the files it formats.
- `--check`: `fmt` reports files that are not formatted and exits `1`; nothing is written.

## Targets

A target is either a `.vs` file or a directory containing `vsc.json`:

```json
{ "name": "word-count", "version": "0.1.0", "entry": "src/main.vs" }
```

`vsc.json` is a project file for the toolchain, not a language feature: `MODULES.md` §8 leaves
packages and manifests to a later milestone, and nothing here claims to resolve packages.

The module graph is rooted at the entry file's own directory, because `MODULES.md` §2 resolves a
specifier relative to the importing file. A project therefore works from any working directory:
`vsc run .` inside it, `vsc run demo` from its parent and `vsc run /abs/path/demo` all behave the
same.

## Exit codes

| Code | Meaning                                                                                          |
| ---- | ------------------------------------------------------------------------------------------------ |
| `0`  | The command succeeded. For `run`, the program returned normally.                                 |
| `1`  | The program failed: a runtime fault, an uncaught VScript error, or a limit was reached.          |
| `2`  | The command was invalid, or the program did not parse, resolve, type-check, compile or validate. |

The distinction matters in scripts: `2` means the program never ran, so there are no side effects to
worry about. `check` and `build` never execute a program, so they can only return `0` or `2`.

## Diagnostics

```
main.vs:2:16: error[VSC3002]: expected Int, found String
```

`file:line:column: severity[code]: message`, in the format of `specification/ERRORS.md`. Errors go to
stderr, so `vsc run app.vs > out.txt` keeps program output and diagnostics apart.

Runtime failures print `line:column: runtime error[code]: message`. The location is a line and column
within the program; it does not name the module, because a source-map entry carries no module id yet.

## Formatting

```bash
vsc fmt src/main.vs              # print the formatted source to stdout
vsc fmt src/main.vs --write      # rewrite it in place
vsc fmt . --check                # is the project formatted? exit 1 if not
```

`fmt` parses with the compiler's parser and prints the tree back, following
`specification/FORMAT.md`. It is idempotent, keeps every comment, copies literals verbatim and
refuses source it cannot parse: such a file is reported and left untouched, and the command exits
`2`. A directory target must be a project, and build output is skipped. `--write` and `--check`
cannot be combined.

## A session

```bash
vsc init demo
cd demo
vsc check .        # demo/src/main.vs: no errors
vsc run .          # Hello, world! / Hello, VScript!
vsc build .        # Built demo/build/main.vsb, 2 module(s), 2 function(s)
vsc fmt . --check  # 2 file(s) already formatted
```

`examples/project` is a worked example: one entry point, one project module, and two
standard-library modules.
