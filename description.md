# Sol

Syntax highlighting for the Sol programming language (`.sol`, `.solc`) and its reference-counted sibling gol (`.gol`): keywords, types, strings (byte, raw and format strings), numbers with suffixes, lifetimes, attributes, comments (doc and nested) and calls, in the colors of your theme; for gol also `shared`, `weak` and `strict { }`. It follows the lexer of the Sol compiler; it is only a tree-sitter grammar and a query, with no code.

Needs a TerminalCode that has plugin API 1.12 (newer than 0.10.2).
