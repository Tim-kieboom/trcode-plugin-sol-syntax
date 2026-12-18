// The two tokens of Sol that a regular expression cannot lex:
//
//   block_comment  `/* ... */` that nests: `/* a /* b */ c */` is one comment
//   raw_string     `r"..."`, `r#"..."#`, `br##"..."##`: it ends at a `"` followed by as many `#`
//                  as it started with
//
//   generic_open  the `<` that opens the generic arguments of `f<T>(x)`, by the rule of the
//                 language (docs/GRAMMAR.md 5.2): it touches the name before it, only type-like
//                 text follows up to the matching `>`, and that `>` touches a `(`, `{` or `.`.
//                 Anything else is the comparison `<`, which the grammar lexes itself.
//
//   format_spec   the `:spec` of `{expr:spec}` in a format string: raw text up to the `}` (`:?`,
//                 `:>8.2`, `:#x`), where the grammar allows it, which is right after the
//                 expression and not inside brackets
//   string_content, format_content
//                 the text of a string between its escapes (and, in a format string, its braces).
//                 It is the scanner's so that nothing in it is taken for a comment: the grammar
//                 skips comments wherever a token may start, which would end `"a // b"` at the
//                 `//`.
//
// An unterminated block comment, raw string or string runs to the end of the file, as in the
// lexer of the language.

#include "tree_sitter/parser.h"

#include <stdbool.h>
#include <stdint.h>

enum TokenType {
  BLOCK_COMMENT,
  RAW_STRING,
  GENERIC_OPEN,
  FORMAT_SPEC,
  STRING_CONTENT,
  FORMAT_CONTENT,
};

void *tree_sitter_sol_external_scanner_create(void) { return NULL; }
void tree_sitter_sol_external_scanner_destroy(void *payload) { (void)payload; }
unsigned tree_sitter_sol_external_scanner_serialize(void *payload, char *buffer) {
  (void)payload;
  (void)buffer;
  return 0;
}
void tree_sitter_sol_external_scanner_deserialize(void *payload, const char *buffer, unsigned length) {
  (void)payload;
  (void)buffer;
  (void)length;
}

static void advance(TSLexer *lexer) { lexer->advance(lexer, false); }

static bool is_space(int32_t c) { return c == ' ' || c == '\t' || c == '\n' || c == '\r' || c == '\f' || c == '\v'; }

static bool scan_block_comment(TSLexer *lexer) {
  // the `/` is the lookahead
  advance(lexer);
  if (lexer->lookahead != '*') return false;
  advance(lexer);

  unsigned depth = 1;
  while (!lexer->eof(lexer)) {
    if (lexer->lookahead == '/') {
      advance(lexer);
      if (lexer->lookahead == '*') {
        advance(lexer);
        depth++;
      }
    } else if (lexer->lookahead == '*') {
      advance(lexer);
      if (lexer->lookahead == '/') {
        advance(lexer);
        depth--;
        if (depth == 0) break;
      }
    } else {
      advance(lexer);
    }
  }

  lexer->mark_end(lexer);
  lexer->result_symbol = BLOCK_COMMENT;
  return true;
}

static bool scan_raw_string(TSLexer *lexer) {
  if (lexer->lookahead == 'b') advance(lexer);
  if (lexer->lookahead != 'r') return false;
  advance(lexer);

  unsigned hashes = 0;
  while (lexer->lookahead == '#') {
    hashes++;
    advance(lexer);
  }
  if (lexer->lookahead != '"') return false;
  advance(lexer);

  while (!lexer->eof(lexer)) {
    if (lexer->lookahead != '"') {
      advance(lexer);
      continue;
    }
    advance(lexer);
    unsigned seen = 0;
    while (seen < hashes && lexer->lookahead == '#') {
      seen++;
      advance(lexer);
    }
    if (seen == hashes) break;
  }

  lexer->mark_end(lexer);
  lexer->result_symbol = RAW_STRING;
  return true;
}

static bool is_ident(int32_t c) {
  return (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9') || c == '_';
}

// What may stand between the `<` and the `>` of generic arguments: names, numbers, lifetimes,
// the punctuation of bounds and paths (`T: A + ?B`, `O = none`, `&'a mut T`, `[dyn]*T`, `a.b`),
// brackets and nested arguments. Whitespace and newlines are free.
static bool is_generic_text(int32_t c) {
  if (is_ident(c) || is_space(c)) return true;
  switch (c) {
    case ',': case '.': case '?': case '&': case '*': case ':': case '+': case '=': case '\'':
    case '(': case ')': case '[': case ']':
      return true;
    default:
      return false;
  }
}

#define GENERIC_LOOKAHEAD_LIMIT 400

static bool scan_generic_open(TSLexer *lexer) {
  // the `<` is the lookahead; the token is just that character
  advance(lexer);
  lexer->mark_end(lexer);
  lexer->result_symbol = GENERIC_OPEN;

  // `<=`, `<<` and `</` are operators, and nothing useful starts with `=`
  if (lexer->lookahead == '=' || lexer->lookahead == '<' || lexer->lookahead == '/') return false;

  unsigned angle = 1;
  unsigned round = 0;
  unsigned steps = 0;
  while (!lexer->eof(lexer) && steps++ < GENERIC_LOOKAHEAD_LIMIT) {
    int32_t c = lexer->lookahead;
    if (c == '<') {
      angle++;
    } else if (c == '(' || c == '[') {
      round++;
    } else if (c == ')' || c == ']') {
      if (round == 0) return false;
      round--;
    } else if (c == '>') {
      if (round != 0) return false;
      angle--;
      if (angle == 0) {
        advance(lexer);
        int32_t next = lexer->lookahead;
        return next == '(' || next == '{' || next == '.';
      }
    } else if (!is_generic_text(c)) {
      return false;
    }
    advance(lexer);
  }
  return false;
}

static bool scan_format_spec(TSLexer *lexer) {
  // the `:` is the lookahead; `::` and `:=` belong to the expression
  advance(lexer);
  if (lexer->lookahead == ':' || lexer->lookahead == '=') return false;

  while (!lexer->eof(lexer) && lexer->lookahead != '}' && lexer->lookahead != '"' && lexer->lookahead != '\n') {
    advance(lexer);
  }
  lexer->mark_end(lexer);
  lexer->result_symbol = FORMAT_SPEC;
  return true;
}

// The text of a string up to a `"` or a `\`, and in a format string up to a `{` or a `}}` too.
static bool scan_string_content(TSLexer *lexer, bool format) {
  unsigned length = 0;
  bool marked = false;
  while (!lexer->eof(lexer)) {
    int32_t c = lexer->lookahead;
    if (c == '"' || c == '\\') break;
    if (format && c == '{') break;
    if (format && c == '}') {
      // `}}` is a literal brace (the grammar's), a lone `}` is only text
      lexer->mark_end(lexer);
      advance(lexer);
      if (lexer->lookahead == '}') {
        marked = true;
        break;
      }
      length++;
      continue;
    }
    advance(lexer);
    length++;
  }

  if (length == 0) return false;
  if (!marked) lexer->mark_end(lexer);
  lexer->result_symbol = format ? FORMAT_CONTENT : STRING_CONTENT;
  return true;
}

bool tree_sitter_sol_external_scanner_scan(void *payload, TSLexer *lexer, const bool *valid_symbols) {
  (void)payload;

  // inside a string nothing but its text is lexed here (both kinds valid means error recovery)
  if (valid_symbols[STRING_CONTENT] && valid_symbols[FORMAT_CONTENT]) return false;
  if (valid_symbols[STRING_CONTENT]) return scan_string_content(lexer, false);
  if (valid_symbols[FORMAT_CONTENT]) return scan_string_content(lexer, true);

  bool skipped = false;
  while (is_space(lexer->lookahead)) {
    lexer->advance(lexer, true);
    skipped = true;
  }

  if (lexer->lookahead == ':' && valid_symbols[FORMAT_SPEC]) return scan_format_spec(lexer);

  // only a `<` that touches what is before it can open generic arguments
  if (lexer->lookahead == '<' && !skipped && valid_symbols[GENERIC_OPEN]) return scan_generic_open(lexer);

  if (lexer->lookahead == '/' && valid_symbols[BLOCK_COMMENT]) return scan_block_comment(lexer);
  if ((lexer->lookahead == 'r' || lexer->lookahead == 'b') && valid_symbols[RAW_STRING]) return scan_raw_string(lexer);
  return false;
}
