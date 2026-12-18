/**
 * @file Grammar for the Sol programming language (highlighting-focused)
 * @license MIT
 *
 * This grammar is deliberately shallow: it is a tokenizer with a little structure (calls with
 * their generic arguments, format-string interpolation, attributes), not a parser for the whole
 * language. The words and the forms of the tokens are those of the lexer of the Sol compiler
 * (`crates/tokenizer`, docs/GRAMMAR.md section 1): keywords, primitive types, number forms and
 * suffixes, byte, raw and format strings, lifetimes, doc comments and nested block comments.
 *
 * Two tokens need a scanner (src/scanner.c): a raw string, whose end depends on how many `#` it
 * started with, and a block comment, which nests.
 */

// The primitive types of the lexer (`InternalType`), and `str`, which is a prelude type but is
// written like one.
const PRIMITIVE_TYPES = [
  "none", "never", "bool", "char", "str",
  "int", "i8", "i16", "i32", "i64", "i128",
  "uint", "u8", "u16", "u32", "u64", "u128",
  "f32", "f64",
];

// `none` is a type (`Res<none, E>`); `true` and `false` are the only literal values with a name.
const CONSTANTS = ["true", "false", "undefined"];

// The keywords of the lexer (`Keyword`) except the constants and the modifiers below.
// `task`, `spawn`, `async` and `await` are reserved for later; `move` is only a keyword before
// `Fn{`, so the query colors that one.
const KEYWORDS = [
  "as", "this", "crate", "where", "limit", "import",
  "struct", "union", "enum", "trait", "impl", "dyn", "type", "distinct",
  "pub", "copy", "unsafe", "extern", "new",
  "if", "for", "else", "match", "in", "break", "return", "continue", "is",
  "task", "spawn", "await",
];

const STORAGE_MODIFIERS = ["mut", "const", "async"];

// Where a number may end in a type: `1u8`, `2.5f32`, `1_000_i64`.
const NUMBER_SUFFIX = /_*[a-zA-Z][a-zA-Z0-9_]*/;

module.exports = grammar({
  name: "sol",

  extras: ($) => [/\s/, $.line_comment, $.doc_comment, $.block_comment],

  externals: ($) => [
    $.block_comment,
    $.raw_string,
    $._generic_open,
    $.format_spec,
    $._string_content,
    $._format_content,
  ],

  word: ($) => $.identifier,

  conflicts: ($) => [[$._item, $._callee]],

  rules: {
    source_file: ($) => repeat($._item),

    // Every bracket, brace and paren always opens a recursively-nested
    // group rather than appearing as a free token. This is what lets
    // tree-sitter resolve where each one closes without ambiguity: there
    // is exactly one grammar rule that can consume a given '(', so the
    // parser never has to choose between "this closes the enclosing group"
    // and "this is a standalone item".
    _item: ($) =>
      choice(
        $.attribute,
        $.keyword,
        $.storage_modifier,
        $.constant,
        $.primitive_type,
        $.lifetime,
        $.format_string,
        $.raw_string,
        $.string,
        $.char_literal,
        $.number,
        $.call_expression,
        $.generic_arguments,
        $.type_identifier,
        $.identifier,
        $.operator,
        $.group_paren,
        $.group_bracket,
        $.group_brace,
        ",", ".", ":", ";", "<", ">",
      ),

    group_paren: ($) => seq("(", repeat($._item), ")"),
    group_bracket: ($) => seq("[", repeat($._item), "]"),
    group_brace: ($) => seq("{", repeat($._item), "}"),

    // --- comments -----------------------------------------------------

    // `///` and `//!` (not `////`). Both comments match a whole line, so what decides is the
    // order here: the first of two tokens of the same length wins, so this one is first, while
    // for `////` the plain comment is longer and wins.
    doc_comment: (_$) =>
      token(choice(seq("///", optional(seq(/[^/\n]/, /.*/))), seq("//!", /.*/))),

    line_comment: (_$) => token(seq("//", /.*/)),

    // --- attributes: #[test], #![if(test)] -------------------------------

    attribute: ($) => seq("#", optional("!"), $.group_bracket),

    // --- keywords / modifiers / constants ------------------------------

    keyword: (_$) => token(choice(...KEYWORDS)),
    storage_modifier: (_$) => token(choice(...STORAGE_MODIFIERS)),
    constant: (_$) => token(choice(...CONSTANTS)),
    primitive_type: (_$) => token(choice(...PRIMITIVE_TYPES)),

    // --- identifiers ----------------------------------------------------

    identifier: (_$) => /[a-z_][a-zA-Z0-9_]*/,
    type_identifier: (_$) => /[A-Z][a-zA-Z0-9_]*/,

    lifetime: (_$) => token(seq("'", /[a-zA-Z_][a-zA-Z0-9_]*/)),

    // `f(x)` and `f<T>(x)`. Whether a `<` opens generic arguments or is a comparison is decided
    // by the scanner with the rule of the language (GRAMMAR.md 5.2): it touches the name, holds
    // only type-like text, and its `>` touches a `(`, `{` or `.`.
    call_expression: ($) =>
      prec.dynamic(
        1,
        seq(
          field("function", $._callee),
          optional(field("type_arguments", $.generic_arguments)),
          field("arguments", alias($.group_paren, $.arguments)),
        ),
      ),

    _callee: ($) => choice($.identifier, $.type_identifier, $.primitive_type),

    // `<...>`: inside it only what is type-like, whitespace free, plus what a declaration has
    // there: `T: Shape + ?Sized` and `O = none`.
    generic_arguments: ($) =>
      seq(alias($._generic_open, "<"), repeat1($._generic_atom), ">"),

    _nested_generics: ($) => seq("<", repeat1($._generic_atom), ">"),

    _generic_atom: ($) =>
      choice(
        $.identifier,
        $.type_identifier,
        $.primitive_type,
        $.constant,
        $.storage_modifier,
        $.lifetime,
        $.number,
        $.keyword,
        $._nested_generics,
        $.group_paren,
        $.group_bracket,
        ",", ".", ":", "&", "*", "?", "+", "=", "::",
      ),

    // --- literals ---------------------------------------------------------

    number: (_$) =>
      token(
        choice(
          // `0xFF`, `0b1010_1010_u8`, `0o755`: the digits win over a suffix (`0x1f32`)
          seq(/0[xX][0-9a-fA-F_]+/, optional(NUMBER_SUFFIX)),
          seq(/0[bB][01_]+/, optional(NUMBER_SUFFIX)),
          seq(/0[oO][0-7_]+/, optional(NUMBER_SUFFIX)),
          seq(
            /[0-9][0-9_]*/,
            optional(seq(".", /[0-9][0-9_]*/)),
            optional(seq(/[eE][+-]?/, /[0-9][0-9_]*/)),
            optional(NUMBER_SUFFIX),
          ),
        ),
      ),

    // `"..."` and the bytes `b"..."`; the quote (with its `b`) is a token of its own so a name
    // `b` never conflicts with the start of a byte string. What is between the quotes comes from
    // the scanner, so a `//` or `/*` in a string is never taken for a comment.
    string: ($) =>
      seq(
        choice('"', alias(token(seq("b", '"')), $.string_start)),
        repeat(choice($.escape_sequence, $._string_content)),
        '"',
      ),

    // Kept atomic (single token) so the lexer's longest-match rule always
    // prefers a closed char literal ('a') over a lifetime ('a) when both
    // could start at the same quote.
    char_literal: (_$) =>
      token(seq("'", choice(seq("\\", choice(/x[0-9a-fA-F]{2}/, /u\{[0-9a-fA-F_]+\}/, /[^\n]/)), /[^'\\\n]/), "'")),

    // `\n`, `\xHH`, `\u{1F600}` and a `\` that ends a line
    escape_sequence: (_$) =>
      token(seq("\\", choice(/x[0-9a-fA-F]{2}/, /u\{[0-9a-fA-F_]+\}/, /[\s\S]/))),

    // The tag and opening quote are lexed as one atomic token (`f"`, `fstr"`) so a bare
    // identifier named `f` never conflicts with the start of a format string. `{{` and `}}` are
    // literal braces; `{expr}` and `{expr:spec}` interpolate.
    format_string: ($) =>
      seq(
        alias(token(seq(choice("fstr", "f"), '"')), $.string_start),
        repeat(
          choice(
            $.escape_sequence,
            alias(token(prec(1, choice("{{", "}}"))), $.escape_sequence),
            $.interpolation,
            $._format_content,
          ),
        ),
        '"',
      ),

    // `{expr}` and `{expr:spec}`; the spec is raw text up to the `}` (`:?`, `:>8.2`, `:#x`)
    interpolation: ($) => seq("{", repeat($._item), optional($.format_spec), "}"),

    // --- operators / punctuation -------------------------------------------

    // The symbols of the lexer. `>>` and `>>=` are not here: written as `>` `>` (the same color)
    // they close nested generic arguments as they do in the language.
    operator: (_$) =>
      token(
        choice(
          "::", ":=", "=>", "->", "==", "!=", "<=", ">=", "<<", "<<=",
          "+=", "-=", "*=", "/=", "%=", "&=", "|=", "^=",
          "..=", "...", "..", "&&", "||", "**", "</",
          "+", "-", "*", "/", "%", "=", "&", "!", "?", "|", "^", "@",
        ),
      ),
  },
});
