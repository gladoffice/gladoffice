// SPDX-License-Identifier: Apache-2.0
//! The REGEXTEST patterns both engines compute alike (docs/spec/editors/spreadsheet.md,
//! Formula functions the headless engine adds). The editor's twin is
//! `apps/sheets/src/renderer/regex-subset.ts`; both run the case table
//! `apps/sheets/tests/regextest-cases.json`, so a change here is made there too.
//!
//! The subset: literals, `.`, `^`, `$`, classes, `\d \w \s` and their negations (ASCII),
//! `\n \t \r \f`, `\v` (PCRE2's vertical space: line feed, vertical tab, form feed, carriage
//! return, U+0085, U+2028, U+2029), escaped punctuation, groups `( )` and `(?: )`, `|`, and
//! the quantifiers `* + ? {n} {n,} {n,m}` (counts up to 1000, lazy allowed). A quantified
//! group may hold no quantifier or `|`. The pattern's worst-case work on the text, (text
//! length + 1) × each quantifier's range × the number of alternatives of each group, must
//! stay under `MAX_COST`, so the editor's backtracking engine cannot stall. `$` on a text
//! that ends in a line feed is refused (PCRE2's `$` also matches before that line feed, the
//! engines' does not). Anything else is refused: the headless engine leaves the cell to
//! Excel, the editor shows #VALUE!.

/// The most steps a pattern may need on its text (about 7 ms in the editor's backtracking
/// engine; a REGEXTEST call here tests one text).
const MAX_COST: f64 = 1.0e6;
/// The longest pattern either engine accepts, in characters (V8 refuses to compile some
/// longer ones; `regex-subset.ts` keeps the same limit).
const MAX_PATTERN: usize = 1000;
const MAX_COUNT: u32 = 1000;
const DIGIT: &str = "0-9";
const WORD: &str = "0-9A-Za-z_";
const SPACE: &str = "\\t\\n\\v\\f\\r ";
/// PCRE2's `\v`, written out (both engines read these characters literally in a class).
const VERTICAL: &str = "\n\u{0b}\u{0c}\r\u{85}\u{2028}\u{2029}";

/// Punctuation that may be escaped outside a class; inside one `-` may be too.
fn escapable(c: char, in_class: bool) -> bool {
    "\\.^$|?*+()[]{}/".contains(c) || (in_class && c == '-')
}

struct Frame {
    /// the group holds a quantifier or `|` (at any depth)
    busy: bool,
    /// its alternatives (one more than its `|`)
    alternatives: f64,
}

impl Frame {
    fn new() -> Self {
        Frame {
            busy: false,
            alternatives: 1.0,
        }
    }
}

#[derive(PartialEq)]
enum Atom {
    None,
    Simple,
    Group { busy: bool },
}

/// The pattern in the form both engines compile, or None when it is outside the subset or
/// too costly for `text`.
pub(crate) fn safe_pattern(pattern: &str, text: &str) -> Option<String> {
    let chars: Vec<char> = pattern.chars().collect();
    if chars.len() > MAX_PATTERN {
        return None;
    }
    let length = (text.chars().count() + 1) as f64;
    let mut out = String::new();
    let mut stack = vec![Frame::new()];
    let mut atom = Atom::None;
    let mut cost = length;
    let mut i = 0;
    while i < chars.len() {
        let c = chars[i];
        match c {
            '\\' => {
                let e = *chars.get(i + 1)?;
                match e {
                    'd' => out.push_str("[0-9]"),
                    'D' => out.push_str("[^0-9]"),
                    'w' => out.push_str("[0-9A-Za-z_]"),
                    'W' => out.push_str("[^0-9A-Za-z_]"),
                    's' => out.push_str("[\\t\\n\\v\\f\\r ]"),
                    'S' => out.push_str("[^\\t\\n\\v\\f\\r ]"),
                    'v' => {
                        out.push('[');
                        out.push_str(VERTICAL);
                        out.push(']');
                    }
                    'n' | 't' | 'r' | 'f' => {
                        out.push('\\');
                        out.push(e);
                    }
                    _ if escapable(e, false) => {
                        out.push('\\');
                        out.push(e);
                    }
                    _ => return None,
                }
                atom = Atom::Simple;
                i += 2;
            }
            '.' => {
                out.push_str("[^\\n]");
                atom = Atom::Simple;
                i += 1;
            }
            '[' => {
                i = class(&chars, i, &mut out)?;
                atom = Atom::Simple;
            }
            '(' => {
                if chars.get(i + 1) == Some(&'?') {
                    if chars.get(i + 2) != Some(&':') {
                        return None;
                    }
                    out.push_str("(?:");
                    i += 3;
                } else {
                    out.push('(');
                    i += 1;
                }
                stack.push(Frame::new());
                atom = Atom::None;
            }
            ')' => {
                if stack.len() < 2 {
                    return None;
                }
                let frame = stack.pop()?;
                cost *= frame.alternatives;
                if frame.busy {
                    stack.last_mut()?.busy = true;
                }
                out.push(')');
                atom = Atom::Group { busy: frame.busy };
                i += 1;
            }
            '|' => {
                let frame = stack.last_mut()?;
                frame.busy = true;
                frame.alternatives += 1.0;
                out.push('|');
                atom = Atom::None;
                i += 1;
            }
            '*' | '+' | '?' | '{' => {
                let (factor, end) = quantifier(&chars, i, length)?;
                match atom {
                    Atom::None | Atom::Group { busy: true } => return None,
                    _ => {}
                }
                cost *= factor;
                stack.last_mut()?.busy = true;
                let mut end = end;
                if chars.get(end) == Some(&'?') {
                    end += 1;
                }
                if matches!(chars.get(end), Some('*' | '+' | '?' | '{')) {
                    return None;
                }
                out.extend(&chars[i..end]);
                atom = Atom::None;
                i = end;
            }
            ']' | '}' => return None,
            '^' | '$' => {
                if c == '$' && text.ends_with('\n') {
                    return None;
                }
                out.push(c);
                atom = Atom::None;
                i += 1;
            }
            _ => {
                out.push(c);
                atom = Atom::Simple;
                i += 1;
            }
        }
        if cost > MAX_COST {
            return None;
        }
    }
    if stack.len() != 1 || cost * stack[0].alternatives > MAX_COST {
        return None;
    }
    Some(out)
}

/// A class `[…]` starting at `start`: written to `out`, the index after it returned.
fn class(chars: &[char], start: usize, out: &mut String) -> Option<usize> {
    let mut i = start + 1;
    out.push('[');
    if chars.get(i) == Some(&'^') {
        out.push('^');
        i += 1;
    }
    if chars.get(i) == Some(&']') {
        return None;
    }
    while i < chars.len() {
        let c = chars[i];
        match c {
            ']' => {
                out.push(']');
                return Some(i + 1);
            }
            '[' => return None,
            '\\' => {
                let e = *chars.get(i + 1)?;
                match e {
                    'd' => out.push_str(DIGIT),
                    'w' => out.push_str(WORD),
                    's' => out.push_str(SPACE),
                    'v' => out.push_str(VERTICAL),
                    'n' | 't' | 'r' | 'f' => {
                        out.push('\\');
                        out.push(e);
                    }
                    _ if escapable(e, true) => {
                        out.push('\\');
                        out.push(e);
                    }
                    _ => return None,
                }
                i += 2;
            }
            '&' | '~' | '-' if chars.get(i + 1) == Some(&c) => return None,
            _ => {
                out.push(c);
                i += 1;
            }
        }
    }
    None
}

/// The quantifier at `start`: how many ways it repeats (the text length for an unbounded
/// one) and the index after it.
fn quantifier(chars: &[char], start: usize, length: f64) -> Option<(f64, usize)> {
    match chars[start] {
        '*' | '+' => Some((length, start + 1)),
        '?' => Some((2.0, start + 1)),
        _ => {
            let mut i = start + 1;
            let min = number(chars, &mut i)?;
            let max = if chars.get(i) == Some(&',') {
                i += 1;
                if chars.get(i) == Some(&'}') {
                    None
                } else {
                    Some(number(chars, &mut i)?)
                }
            } else {
                Some(min)
            };
            if chars.get(i) != Some(&'}') {
                return None;
            }
            let factor = match max {
                None => length,
                Some(max) if max < min => return None,
                Some(max) => (max - min + 1) as f64,
            };
            Some((factor, i + 1))
        }
    }
}

fn number(chars: &[char], i: &mut usize) -> Option<u32> {
    let start = *i;
    while chars.get(*i).is_some_and(char::is_ascii_digit) {
        *i += 1;
    }
    if *i == start || *i - start > 4 {
        return None;
    }
    let value: u32 = chars[start..*i].iter().collect::<String>().parse().ok()?;
    (value <= MAX_COUNT).then_some(value)
}

/// A number as REGEXTEST reads it as text, where both engines agree with Excel's General
/// format (no exponent): the number's exact value to 15 significant digits, a tie rounded
/// away from zero (as JavaScript's `toPrecision` does), trailing zeros dropped; None outside
/// that.
pub(crate) fn number_text(value: f64) -> Option<String> {
    if value == 0.0 {
        return Some("0".to_string());
    }
    let size = value.abs();
    if !(1e-4..1e15).contains(&size) {
        return None;
    }
    // every digit of the exact binary value (it has fewer than 120 past the first)
    let exact = format!("{size:.120e}");
    let (mantissa, exponent) = exact.split_once('e')?;
    let mut exponent: i32 = exponent.parse().ok()?;
    let all: Vec<u8> = mantissa
        .bytes()
        .filter(u8::is_ascii_digit)
        .map(|d| d - b'0')
        .collect();
    let mut digits = all[..15].to_vec();
    if all[15] >= 5 {
        // round up; 999… carries into a new leading 1
        let mut i = digits.len();
        loop {
            if i == 0 {
                digits.insert(0, 1);
                digits.pop();
                exponent += 1;
                break;
            }
            i -= 1;
            if digits[i] == 9 {
                digits[i] = 0;
            } else {
                digits[i] += 1;
                break;
            }
        }
    }
    while digits.len() > 1 && digits.last() == Some(&0) {
        digits.pop();
    }
    let text: String = digits.iter().map(|d| char::from(b'0' + d)).collect();
    let point = exponent + 1; // digits before the decimal point
    let plain = if point <= 0 {
        format!("0.{}{text}", "0".repeat((-point) as usize))
    } else if point as usize >= text.len() {
        format!("{text}{}", "0".repeat(point as usize - text.len()))
    } else {
        format!("{}.{}", &text[..point as usize], &text[point as usize..])
    };
    Some(if value < 0.0 {
        format!("-{plain}")
    } else {
        plain
    })
}

/// case_sensitivity given as text: a plain decimal number only (no `0x1`, no spaces).
pub(crate) fn strict_number(text: &str) -> Option<f64> {
    let bytes = text.as_bytes();
    let mut i = 0;
    if matches!(bytes.first(), Some(b'+' | b'-')) {
        i += 1;
    }
    let digits_start = i;
    while bytes.get(i).is_some_and(u8::is_ascii_digit) {
        i += 1;
    }
    let mut digits = i - digits_start;
    if bytes.get(i) == Some(&b'.') {
        i += 1;
        let start = i;
        while bytes.get(i).is_some_and(u8::is_ascii_digit) {
            i += 1;
        }
        digits += i - start;
    }
    if digits == 0 {
        return None;
    }
    if matches!(bytes.get(i), Some(b'e' | b'E')) {
        i += 1;
        if matches!(bytes.get(i), Some(b'+' | b'-')) {
            i += 1;
        }
        let start = i;
        while bytes.get(i).is_some_and(u8::is_ascii_digit) {
            i += 1;
        }
        if i == start {
            return None;
        }
    }
    if i != bytes.len() {
        return None;
    }
    text.parse().ok()
}
