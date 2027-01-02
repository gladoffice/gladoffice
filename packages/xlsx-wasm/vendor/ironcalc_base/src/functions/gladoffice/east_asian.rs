// SPDX-License-Identifier: Apache-2.0
//! The text functions that count or change full-width letters, as the grid's engine answers
//! them: a letter past U+00FF is two bytes. Cases where that engine and Excel differ are held.
use super::super::not_computed;
use super::{CalcResult, CellReferenceIndex, Error, Model, Node};

pub(super) const NAMES: [&str; 10] = [
    "ASC", "DBCS", "JIS", "LENB", "LEFTB", "RIGHTB", "MIDB", "REPLACEB", "FINDB", "SEARCHB",
];

fn bytes(letter: char) -> usize {
    if letter as u32 > 0xff { 2 * letter.len_utf16() } else { 1 }
}

fn length(text: &str) -> usize {
    text.chars().map(bytes).sum()
}

/// How many of the letters fill `count` bytes; None where the count ends inside a letter.
fn letters(text: impl Iterator<Item = char>, count: usize) -> Option<usize> {
    let (mut taken, mut filled) = (0, 0);
    for letter in text {
        if filled >= count { break; }
        filled += bytes(letter);
        taken += 1;
    }
    (filled <= count).then_some(taken)
}

/// U+FF61 to U+FF9F in their full-width forms.
const KATAKANA: &str =
    "。「」、・ヲァィゥェォャュョッーアイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン゛゜";

/// Half-width katakana in full width, a letter and its voice mark as one.
fn wide_katakana(text: &str) -> String {
    let mut out = String::new();
    let mut letters = text.chars().peekable();
    while let Some(letter) = letters.next() {
        let wide = match letter {
            '\u{ff61}'..='\u{ff9f}' => KATAKANA.chars().nth(letter as usize - 0xff61).unwrap_or(letter),
            _ => letter,
        };
        let voiced = match (letter, letters.peek()) {
            ('ｳ', Some('ﾞ')) => 'ヴ' as u32 - 'ウ' as u32,
            ('ｶ'..='ﾄ' | 'ﾊ'..='ﾎ', Some('ﾞ')) => 1,
            ('ﾊ'..='ﾎ', Some('ﾟ')) => 2,
            _ => 0,
        };
        if voiced > 0 { letters.next(); }
        out.push(char::from_u32(wide as u32 + voiced).unwrap_or(wide));
    }
    out
}

impl Model<'_> {
    pub(super) fn east_asian(
        &mut self, key: &str, args: &[Node], cell: CellReferenceIndex,
    ) -> Result<CalcResult, CalcResult> {
        let held = || not_computed(cell, key);
        let invalid = || CalcResult::new_error(Error::VALUE, cell, key.into());
        let text = |s: String| Ok(CalcResult::String(s));
        match (key, args) {
            ("ASC" | "DBCS" | "JIS", [arg]) => {
                let value = self.evaluate_node_in_context(arg, cell);
                if key == "ASC" && matches!(value, CalcResult::Number(_) | CalcResult::Boolean(_)) {
                    return Ok(value);
                }
                let mut s = self.cast_to_string(value, cell)?;
                if key == "JIS" {
                    // which marks a Japanese Excel writes for these is not documented
                    if s.contains(['"', '\'', '`', '\\', '~']) { return Err(held()); }
                    s = wide_katakana(&s);
                } else if s.contains(|c| matches!(c, '\u{30a1}'..='\u{30fc}' | '\u{ff61}'..='\u{ff9f}')) {
                    // Excel also changes katakana, one letter to two with a voice mark
                    return Err(held());
                }
                let change = |c: char| match (key, c) {
                    ("ASC", '\u{3000}') => ' ',
                    ("ASC", '\u{ff01}'..='\u{ff5e}') => char::from_u32(c as u32 - 0xfee0).unwrap_or(c),
                    ("DBCS" | "JIS", ' ') => '\u{3000}',
                    ("DBCS" | "JIS", '!'..='~') => char::from_u32(c as u32 + 0xfee0).unwrap_or(c),
                    _ => c,
                };
                text(s.chars().map(change).collect())
            }
            ("LENB", [arg]) => Ok(CalcResult::Number(length(&self.get_string(arg, cell)?) as f64)),
            ("LEFTB" | "RIGHTB", [arg, rest @ ..]) if rest.len() <= 1 => {
                let s = self.get_string(arg, cell)?;
                let count = match rest.first() {
                    Some(count) => self.get_number(count, cell)?.floor(),
                    None => 1.0,
                };
                if count < 0.0 { return Err(invalid()); }
                let count = count as usize;
                let all = s.chars().count();
                if key == "LEFTB" {
                    let taken = letters(s.chars(), count).ok_or_else(held)?;
                    text(s.chars().take(taken).collect())
                } else {
                    let taken = letters(s.chars().rev(), count).ok_or_else(held)?;
                    text(s.chars().skip(all - taken).collect())
                }
            }
            ("MIDB", [arg, start, count]) | ("REPLACEB", [arg, start, count, _]) => {
                let s = self.get_string(arg, cell)?;
                let start = self.get_number(start, cell)?.floor();
                let count = self.get_number(count, cell)?.floor();
                if start < 1.0 || count < 0.0 { return Err(invalid()); }
                let before = start as usize - 1;
                // the grid counts the start in letters, Excel in bytes
                if s.chars().take(before).any(|c| bytes(c) > 1) { return Err(held()); }
                let taken = letters(s.chars().skip(before), count as usize).ok_or_else(held)?;
                match args.get(3) {
                    None => text(s.chars().skip(before).take(taken).collect()),
                    Some(new) => {
                        let mut out: String = s.chars().take(before).collect();
                        out.push_str(&self.get_string(new, cell)?);
                        out.extend(s.chars().skip(before.saturating_add(taken)));
                        text(out)
                    }
                }
            }
            ("FINDB" | "SEARCHB", [find, within, rest @ ..]) if rest.len() <= 1 => {
                let mut find = self.get_string(find, cell)?;
                let mut within = self.get_string(within, cell)?;
                let start = match rest.first() {
                    Some(start) => self.get_number(start, cell)?.floor(),
                    None => 1.0,
                };
                if key == "SEARCHB" {
                    if find.contains(['?', '*', '~']) { return Err(held()); }
                    find = find.to_uppercase();
                    within = within.to_uppercase();
                }
                if start < 1.0 || start > length(&within) as f64 { return Err(invalid()); }
                let before = start as usize - 1;
                if within.chars().take(before).any(|c| bytes(c) > 1) { return Err(held()); }
                let from = within.char_indices().nth(before).map_or(within.len(), |(i, _)| i);
                let at = from + within[from..].find(&find).ok_or_else(invalid)?;
                Ok(CalcResult::Number(length(&within[..at]) as f64 + 1.0))
            }
            _ => Err(CalcResult::new_args_number_error(cell)),
        }
    }
}
