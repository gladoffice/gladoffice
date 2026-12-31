// SPDX-License-Identifier: Apache-2.0
//! What the legacy-format import (convert.rs) writes for a formula and a date from an
//! ods or xls: OpenFormula translated to Excel A1, xls formulas calamine could not decode
//! dropped, and ods dates, times and durations as Excel serial numbers.

use crate::CellValue;
use crate::xml_util::normalize_cell_text;

/// Which reader a formula's text came from: the text each one gives differs.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum FormulaSource {
    /// OpenFormula as the ods stores it: `of:=SUM([.A1:.B2];[$Sheet2.C3])`
    Ods,
    /// calamine's decoding of BIFF8 formula tokens
    Xls,
    Xlsb,
    /// already Excel syntax (xlsx)
    Excel,
}

/// The formula as Excel stores it in `<f>` (A1 syntax, no leading `=`), or `None` when it
/// cannot be carried over faithfully; the cell then keeps only its value.
pub(crate) fn excel_formula(source: FormulaSource, text: &str) -> Option<String> {
    match source {
        FormulaSource::Xlsb => xlsb_formula(text),
        FormulaSource::Excel => Some(text.to_string()),
        FormulaSource::Xls => xls_formula(text),
        FormulaSource::Ods => open_formula_to_excel(text),
    }
}

fn xlsb_formula(mut text: &str) -> Option<String> {
    let mut out = String::with_capacity(text.len());
    let mut quote = None;
    while let Some(c) = text.chars().next() {
        if matches!(c, '"' | '\'') && quote.is_none_or(|q| q == c) {
            quote = quote.is_none().then_some(c);
        }
        if quote.is_none()
            && let Some(args) = text.strip_prefix("User(")
        {
            let end = args.find([',', ')'])?;
            let name = &args[..end];
            let function = name.strip_prefix("_xlfn.")?;
            if function.is_empty() || function.contains(['(', '"', ' ']) {
                return None;
            }
            out.push_str(name);
            out.push('(');
            text = args[end..].strip_prefix(',').unwrap_or(&args[end..]);
        } else {
            out.push(c);
            text = &text[c.len_utf8()..];
        }
    }
    Some(out)
}

/// calamine decodes some BIFF8 formulas only partly: add-in and newer functions come out
/// as `User(...)` (0.39 too), and before 0.39 relative references in shared formulas as
/// columns far past IV. BIFF8 sheets end at column IV and row 65536, so such a reference
/// is wrong.
pub(crate) fn xls_formula(text: &str) -> Option<String> {
    let text = text.strip_prefix('=').unwrap_or(text);
    if text.contains("User(") {
        return None;
    }
    for (column, row) in a1_references(text) {
        if column > 256 || row > 65_536 {
            return None;
        }
    }
    Some(text.to_string())
}

/// Functions of Excel 4 macros without a dot in their names. A name can call them in an .xls; an
/// .xlsx with one is damaged to Excel.
const MACRO_FUNCTIONS: &str = "ABSREF CALL CALLER DEREF DIRECTORY DOCUMENTS ECHO ERROR EVALUATE \
    EXEC EXECUTE FILES FOPEN INITIATE INPUT LINKS NAMES NOTE REFTEXT REGISTER RELREF REQUEST \
    RESULT SELECTION TEXTREF VOLATILE WINDOWS";

/// The text calamine gives for the formula of a name of an .xls, where it is sure to mean the same
/// in an .xlsx: every reference absolute, as a relative one counts from the cell that uses the
/// name; no array constant, sheet or name that calamine cannot give, or quote in a text, which it
/// does not double.
pub(crate) fn xls_name_formula(text: &str) -> Option<String> {
    let text = text.replace('\r', " ");
    let text = text.trim();
    let unsure = ["Unrecognised formula", "{PtgArray}", "#REF", "[", "\"\""];
    if text.is_empty()
        || text.contains(char::is_control)
        || text.matches('"').count() % 2 == 1
        || unsure.iter().any(|part| text.contains(part))
    {
        return None;
    }
    // what stands outside of texts, then outside of quoted sheets
    let code: String = text.split('"').step_by(2).collect::<Vec<_>>().join("0");
    let code: String = code.split('\'').step_by(2).collect::<Vec<_>>().join("_");
    let calls_macro = code.split('(').any(|before| {
        let name = before
            .rsplit(|c: char| !(c.is_alphanumeric() || c == '.' || c == '_'))
            .next()
            .unwrap_or_default();
        (name.contains('.') && name.starts_with(char::is_alphabetic) && name != "ERROR.TYPE")
            || MACRO_FUNCTIONS.split(' ').any(|function| function == name)
    });
    if calls_macro || code.matches('$').count() != 2 * a1_references(&code).len() {
        return None;
    }
    xls_formula(text)
}

/// Whether a name of an .xls, whose columns end at IV, is a cell in an .xlsx (TAX2020).
pub(crate) fn is_xlsx_cell(name: &str) -> bool {
    name.bytes().all(|byte| byte.is_ascii_alphanumeric())
        && a1_references(&name.to_ascii_uppercase())
            .iter()
            .any(|&(column, row)| column <= 16_384 && (1..=1_048_576).contains(&row))
}

/// The A1 references (1-based column, row) in Excel formula text, outside strings and
/// quoted sheet names.
fn a1_references(text: &str) -> Vec<(u32, u32)> {
    let bytes = text.as_bytes();
    let mut out = Vec::new();
    let mut index = 0;
    // inside a string or a quoted sheet name nothing is a reference
    let mut quote: Option<u8> = None;
    while index < bytes.len() {
        let byte = bytes[index];
        if (byte == b'"' || byte == b'\'') && quote.is_none_or(|open| open == byte) {
            quote = if quote.is_some() { None } else { Some(byte) };
            index += 1;
            continue;
        }
        let starts_token = index == 0
            || !(bytes[index - 1].is_ascii_alphanumeric()
                || bytes[index - 1] == b'_'
                || bytes[index - 1] == b'.');
        if quote.is_some() || !starts_token {
            index += 1;
            continue;
        }
        let mut at = index;
        if bytes.get(at) == Some(&b'$') {
            at += 1;
        }
        let letters_start = at;
        while at < bytes.len() && bytes[at].is_ascii_uppercase() {
            at += 1;
        }
        // bytes, not a str slice: `index` steps through multi-byte characters
        let letters = &bytes[letters_start..at];
        if letters.is_empty() || letters.len() > 3 {
            index = at.max(index + 1);
            continue;
        }
        if bytes.get(at) == Some(&b'$') {
            at += 1;
        }
        let digits_start = at;
        while at < bytes.len() && bytes[at].is_ascii_digit() {
            at += 1;
        }
        let followed_by_name = at < bytes.len()
            && (bytes[at].is_ascii_alphanumeric() || bytes[at] == b'_' || bytes[at] == b'(');
        if at > digits_start && !followed_by_name {
            let column = letters
                .iter()
                .fold(0_u32, |acc, letter| acc * 26 + u32::from(letter - b'A' + 1));
            let row = std::str::from_utf8(&bytes[digits_start..at])
                .ok()
                .and_then(|digits| digits.parse::<u32>().ok())
                .unwrap_or(u32::MAX);
            out.push((column, row));
        }
        index = at.max(index + 1);
    }
    out
}

/// OpenFormula (ODF 1.2, as LibreOffice writes it) to Excel A1 text, or `None` for what
/// has no faithful Excel form (3-D ranges across sheets, ODF-only functions, the `~` and
/// `!` reference operators, references to deleted cells).
fn open_formula_to_excel(text: &str) -> Option<String> {
    // "of:" is OpenFormula; another namespace (OpenOffice 1's "oooc:") is a dialect
    // this does not read
    let body = match text.strip_prefix("of:") {
        Some(rest) => rest.strip_prefix('=').unwrap_or(rest),
        None if text.split_once(':').is_some_and(|(prefix, _)| {
            !prefix.is_empty() && prefix.chars().all(|c| c.is_ascii_lowercase())
        }) =>
        {
            return None;
        }
        None => text.strip_prefix('=').unwrap_or(text),
    };
    let chars: Vec<char> = body.chars().collect();
    let mut out = String::with_capacity(body.len());
    let mut index = 0;
    let mut array_depth = 0_u32;
    while index < chars.len() {
        let character = chars[index];
        match character {
            '"' => {
                // a string, with "" as an escaped quote, copied as it is
                out.push('"');
                index += 1;
                loop {
                    let next = *chars.get(index)?;
                    out.push(next);
                    index += 1;
                    if next == '"' {
                        if chars.get(index) == Some(&'"') {
                            out.push('"');
                            index += 1;
                        } else {
                            break;
                        }
                    }
                }
                continue;
            }
            '[' => {
                let end = index + chars[index..].iter().position(|&c| c == ']')?;
                let inner: String = chars[index + 1..end].iter().collect();
                out.push_str(&open_reference(&inner)?);
                index = end + 1;
                continue;
            }
            '{' => array_depth += 1,
            '}' => array_depth = array_depth.saturating_sub(1),
            ';' => {
                out.push(',');
                index += 1;
                continue;
            }
            '|' if array_depth > 0 => {
                out.push(';');
                index += 1;
                continue;
            }
            // `$` before a name: Excel offers to repair such a formula
            '~' | '!' | '|' | ']' | '$' => return None,
            _ => {}
        }
        if character.is_ascii_alphabetic() || character == '_' {
            // a name or a function: COM.MICROSOFT.X is Excel's newer _xlfn.X; any other
            // dotted name is an ODF-only function
            let start = index;
            while index < chars.len()
                && (chars[index].is_ascii_alphanumeric()
                    || chars[index] == '_'
                    || chars[index] == '.')
            {
                index += 1;
            }
            let name: String = chars[start..index].iter().collect();
            if let Some(excel) = name.strip_prefix("COM.MICROSOFT.") {
                out.push_str("_xlfn.");
                out.push_str(excel);
            } else if name.contains('.') {
                return None;
            } else {
                out.push_str(&name);
            }
            continue;
        }
        out.push(character);
        index += 1;
    }
    Some(out)
}

/// One OpenFormula reference without its brackets (`.A1`, `.A1:.B2`, `$Sheet1.A1`,
/// `'Sales Data'.A1:.B5`, `.A:.A`) in A1 form, or `None` for a 3-D or broken one.
fn open_reference(inner: &str) -> Option<String> {
    if inner.contains("#REF!") {
        return None;
    }
    let (first, second) = match split_outside_quotes(inner, ':') {
        Some((a, b)) => (a, Some(b)),
        None => (inner, None),
    };
    let (sheet, start) = open_cell(first)?;
    let mut out = String::new();
    if let Some(sheet) = &sheet {
        out.push_str(&excel_sheet_name(sheet));
        out.push('!');
    }
    out.push_str(&start);
    if let Some(second) = second {
        let (end_sheet, end) = open_cell(second)?;
        // a range that ends on another sheet is a 3-D reference Excel writes differently
        if end_sheet.is_some() && end_sheet != sheet {
            return None;
        }
        out.push(':');
        out.push_str(&end);
    }
    Some(out)
}

/// `$Sheet.A1`, `'It''s'.B2` or `.C3` as (sheet, cell).
fn open_cell(text: &str) -> Option<(Option<String>, String)> {
    let text = text.strip_prefix('$').unwrap_or(text);
    let (sheet, cell) = if let Some(rest) = text.strip_prefix('.') {
        (None, rest)
    } else if let Some(rest) = text.strip_prefix('\'') {
        let mut name = String::new();
        let mut chars = rest.char_indices().peekable();
        let mut after = None;
        while let Some((at, character)) = chars.next() {
            if character == '\'' {
                if matches!(chars.peek(), Some((_, '\''))) {
                    name.push('\'');
                    chars.next();
                } else {
                    after = Some(at + 1);
                    break;
                }
            } else {
                name.push(character);
            }
        }
        let rest = rest.get(after?..)?.strip_prefix('.')?;
        (Some(name), rest)
    } else {
        let dot = text.find('.')?;
        (Some(text[..dot].to_string()), &text[dot + 1..])
    };
    let valid = !cell.is_empty() && cell.chars().all(|c| c.is_ascii_alphanumeric() || c == '$');
    valid.then(|| (sheet, cell.to_string()))
}

fn split_outside_quotes(text: &str, separator: char) -> Option<(&str, &str)> {
    let mut quoted = false;
    for (at, character) in text.char_indices() {
        if character == '\'' {
            quoted = !quoted;
        } else if character == separator && !quoted {
            return Some((&text[..at], &text[at + 1..]));
        }
    }
    None
}

/// A sheet name as Excel writes it in a reference: quoted unless it is a plain name.
fn excel_sheet_name(name: &str) -> String {
    let plain = name
        .chars()
        .next()
        .is_some_and(|c| c.is_alphabetic() || c == '_')
        && name
            .chars()
            .all(|c| c.is_alphanumeric() || c == '_' || c == '.');
    if plain {
        name.to_string()
    } else {
        format!("'{}'", name.replace('\'', "''"))
    }
}

/// An ISO date, date-time or time as calamine gives it for an ods cell, as the day count
/// from 1899-12-30 (the ods default null date, and Excel's serial from 1900-03-01 on).
pub(crate) fn iso_serial(text: &str) -> Option<f64> {
    let (date, time) = match text.split_once('T') {
        Some((date, time)) => (date, Some(time)),
        None => (text, None),
    };
    let mut parts = date.splitn(3, '-');
    let year: i64 = parts.next()?.parse().ok()?;
    let month: u32 = parts.next()?.parse().ok()?;
    let day: u32 = parts.next()?.parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) {
        return None;
    }
    let days = days_from_civil(year, month, day) - days_from_civil(1899, 12, 30);
    let fraction = match time {
        Some(time) => clock_fraction(time)?,
        None => 0.0,
    };
    Some(days as f64 + fraction)
}

/// The value of an ISO 8601 date cell (`t="d"`, ECMA-376 18.18.11): the date's serial in the
/// workbook's date system, as Excel reads it; other text stays text.
pub(crate) fn iso_cell(mut text: String, date_1904: bool) -> CellValue {
    /// Days from the 1900 date system's serial 0 to the 1904 system's (1904-01-01).
    const OFFSET_1904: f64 = 1462.0;
    match iso_serial(text.trim()) {
        Some(serial) => CellValue::Number(serial - if date_1904 { OFFSET_1904 } else { 0.0 }),
        None => {
            normalize_cell_text(&mut text);
            CellValue::String(text.into())
        }
    }
}

/// `13:45:30.5` as a fraction of a day.
fn clock_fraction(time: &str) -> Option<f64> {
    let mut parts = time.splitn(3, ':');
    let hours: f64 = parts.next()?.parse().ok()?;
    let minutes: f64 = parts.next()?.parse().ok()?;
    let seconds: f64 = parts.next().map_or(Some(0.0), |s| s.parse().ok())?;
    Some((hours * 3600.0 + minutes * 60.0 + seconds) / 86_400.0)
}

/// An ISO 8601 duration (`PT13H45M30S`, `P1DT2H`) as days.
pub(crate) fn duration_days(text: &str) -> Option<f64> {
    let negative = text.starts_with('-');
    let text = text.trim_start_matches('-').strip_prefix('P')?;
    let (date, time) = text.split_once('T').unwrap_or((text, ""));
    let mut total = 0.0;
    let mut number = String::new();
    for character in date.chars() {
        if character == 'D' {
            total += number.parse::<f64>().ok()?;
            number.clear();
        } else if character.is_ascii_digit() || character == '.' {
            number.push(character);
        } else {
            return None;
        }
    }
    if !number.is_empty() {
        return None;
    }
    for character in time.chars() {
        let unit = match character {
            'H' => 1.0 / 24.0,
            'M' => 1.0 / 1440.0,
            'S' => 1.0 / 86_400.0,
            c if c.is_ascii_digit() || c == '.' => {
                number.push(c);
                continue;
            }
            _ => return None,
        };
        total += number.parse::<f64>().ok()? * unit;
        number.clear();
    }
    Some(if negative { -total } else { total })
}

/// Days from 1970-01-01 in the proleptic Gregorian calendar (Howard Hinnant's algorithm).
pub(crate) fn days_from_civil(year: i64, month: u32, day: u32) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = (if year >= 0 { year } else { year - 399 }) / 400;
    let year_of_era = year - era * 400;
    let month = i64::from(month);
    let day_of_year =
        (153 * (if month > 2 { month - 3 } else { month + 9 }) + 2) / 5 + i64::from(day) - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}
