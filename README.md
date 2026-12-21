# Sol syntax for TerminalCode

Syntax highlighting for the [Sol](https://github.com/Tim-kieboom/sol_frontend) programming language
(`.sol`, `.solc`) and for gol, its reference-counted sibling (`.gol`), as a [TerminalCode](https://github.com/Tim-kieboom/TerminalCode) plugin. It began as a port of
the Sol extension for Zed and follows the lexer of the Sol compiler.

It is a language and nothing else: there is no code in it and no pane. The plugin is

- `sol.wasm`, the tree-sitter grammar built for WebAssembly,
- `manifest.toml`, which says which files are Sol (`[language]`: `extensions`, `comment`) and has
  the highlight query as text.

TerminalCode loads the grammar in its sandbox (plugin API 1.12, so a TerminalCode newer than 0.10.2) and
colors the files with the query, using the colors of your theme: `@keyword`, `@string`, `@number`,
`@comment`, `@type`, `@function`, ... (`syntax.keyword` and so on in the theme file).

## Use

"Plugins: Manage", install **Sol**, and turn it on. `.sol` and `.solc` files are colored when they
are opened, and `ctrl+/` comments a line with `//`. A `.gol` file is colored by the same grammar: gol shares
sol's syntax core (`GRAMMAR.md`), so one grammar serves both.

## The grammar

`grammar/` has the source of the grammar (`grammar.js`, and `src/scanner.c`): it is shallow on
purpose, a tokenizer with a little structure (calls and their generic arguments, format strings,
attributes), and not a parser for the whole language. What it recognizes is the lexer of the Sol
compiler (`crates/tokenizer`, `docs/GRAMMAR.md` section 1):

- the keywords, the primitive types (`none never int i8 .. u128 f32 f64 bool char`) and `str`,
- numbers in decimal, `0x`, `0b` and `0o` with `_` and a type suffix (`1_000u64`, `0xFF_u8`, `2.5f32`),
- strings `"..."`, bytes `b"..."`, raw `r#"..."#` and `br"..."`, format strings `f"{x:?}"` and
  `fstr"..."` (`{{` and `}}` are braces), chars and lifetimes (`'a'`, `'static`),
- `//` comments, `///` and `//!` doc comments, and `/* */` comments that nest,
- attributes `#[..]` and `#![..]`, and every symbol (`->`, `**`, `</`, `..=`, `@`, ...).

The scanner (`src/scanner.c`) does what a regular expression cannot: a raw string ends at a `"` followed
by as many `#` as it started with, a block comment nests, the text of a string is taken in one piece
so that a `//` in it is not a comment, the `:spec` of a format placeholder is raw text, and a `<`
opens generic arguments by the rule of the language (`GRAMMAR.md` 5.2: it touches the name, only
type-like text follows, and the `>` touches a `(`, `{` or `.`), so `f<int>(1)` is a call and
`a < b && c > d` is not.

`grammar/test/corpus/` has the tests. To change the grammar and build `sol.wasm` again:

```sh
cd grammar
tree-sitter generate
tree-sitter test
tree-sitter build --wasm -o ../sol.wasm
```

(`tree-sitter` is the CLI, for example `nix shell nixpkgs#tree-sitter nixpkgs#nodejs`.) A new version
needs a new `version` in `manifest.toml` and a release (the grammar is the file the installer checks).

## The query

The query started as the one of the Zed extension. Where two patterns capture the same text
TerminalCode takes the first (Zed the last), so what is specific comes first: the prelude's functions
(`dbg`), calls, the name after a `.` and a named argument (`property`), `this` and `it`, `move` in front
of `Fn{`, and the control keywords (`keyword.control`: `if else for match in break return continue`)
before the generic names.

## gol and the newer words of sol

gol (`GOL.md` of the compiler) adds a few words to sol that are plain names in sol, so they are not keywords of the
grammar (a variable called `weak` stays a variable) and the query finds them by what they stand before:

- `shared` in front of `struct` or `enum` (`shared struct Account(..)`),
- `weak` in front of a type or a name: a field (`account weak Account`) or a weak capture (`Fn{weak w => ..}`),
- `strict` in front of a block (`strict { .. }`).

`Sync<T>`, `Strict<T>` and `same()` are ordinary type and method names and get the colors of those. Sol's
`spawn.parallel { }` and `task.blocking { }` (`GRAMMAR.md` 5.22) are colored as keywords, the word after the dot
too. The grammar itself did not change, so `sol.wasm` is the same.

## Licence

MIT or Apache-2.0, as the other plugins.
