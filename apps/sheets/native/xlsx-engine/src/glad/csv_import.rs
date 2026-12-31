// SPDX-License-Identifier: Apache-2.0
//! CSV text straight into a sheet (docs/spec/editors.md, Sheets, Large CSVs).
//!
//! The rules mirror the TypeScript text import
//! (`packages/xlsx-gateway/src/glad/csv-import.ts`): the `sep=` line, the
//! delimiter sniffer and its prose guard, the quoting rules and which cells are
//! numbers. Instead of writing a worksheet part for the engine to parse back, the
//! parse fills the sheet's cell index directly, and the workbook package that
//! saving and recalculation read is written from that index in one streaming pass.
use std::collections::{BTreeMap, HashMap};
use std::io::{Cursor, Write};
use std::sync::Arc;

use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

use super::memory_files::File;
use crate::{
    CHUNK_ROW_COUNT, CellRecord, CellValue, ChunkData, SidecarError, WorkbookMetadata,
    WorkbookSessions,
};

/// Excel's sheet bounds; what lies past them is not opened.
pub const MAX_CSV_ROWS: usize = 1_048_576;
pub const MAX_CSV_COLUMNS: usize = 16_384;
/// The CSV text the engine takes, as UTF-8 (its JavaScript string stays well under
/// V8's 512 Mi-character limit).
pub const MAX_CSV_BYTES: usize = 256 * 1024 * 1024;
/// Cells held in memory; each costs about a hundred bytes in the index (a
/// 5,000,000-cell CSV grew the engine's memory to 577 MiB).
pub const MAX_CSV_CELLS: usize = 10_000_000;
const SHEET: &str = "xl/worksheets/sheet1.xml";
const SHARED_STRINGS: &str = "xl/sharedStrings.xml";
/// The sheet streams into the package in pieces of about this size.
const WRITE_BUFFER_BYTES: usize = 256 * 1024;

/// A CSV opened as a workbook session.
pub struct CsvOpen {
    pub metadata: WorkbookMetadata,
    /// The workbook package behind the session: what an unedited Save writes.
    pub bytes: Arc<[u8]>,
    /// Rows past Excel's last row that held data and were not opened.
    pub truncated_rows: usize,
    /// Some row held data past Excel's last column.
    pub truncated_columns: bool,
    /// The delimiter the text was split at, and an ambiguous file's other reading.
    pub delimiter: CsvDelimiter,
}

impl WorkbookSessions {
    /// Opens CSV text (UTF-8) as a one-sheet workbook. `skeleton` is the blank
    /// one-sheet package the page builds (styles, theme, an empty sheet and shared
    /// strings part); `delimiter` pins the split (a .tsv), else it is resolved as
    /// the text import does. With a `region`, fields are read as that region writes them,
    /// and the skeleton's second cell style is the short date.
    #[allow(clippy::too_many_arguments)]
    pub fn open_csv(
        &mut self,
        csv: &[u8],
        skeleton: impl Into<Arc<[u8]>>,
        name: &str,
        delimiter: Option<char>,
        locale: &str,
        short_date_format: Option<&str>,
        region: Option<&CsvRegion>,
    ) -> Result<CsvOpen, SidecarError> {
        if csv.len() > MAX_CSV_BYTES {
            return Err(SidecarError::Workbook(format!(
                "The CSV file is larger than {} MiB.",
                MAX_CSV_BYTES / 1024 / 1024
            )));
        }
        let text = std::str::from_utf8(csv)
            .map_err(|_| SidecarError::InvalidRequest("The CSV text is not UTF-8.".into()))?;
        let skeleton: Arc<[u8]> = skeleton.into();
        let mut metadata =
            self.open_bytes(Arc::clone(&skeleton), name, locale, short_date_format)?;
        let session_id = metadata.session_id.clone();
        let filled = self.fill_csv_session(&mut metadata, text, &skeleton, delimiter, region);
        match filled {
            Ok((bytes, truncated_rows, truncated_columns, delimiter)) => Ok(CsvOpen {
                metadata,
                bytes,
                truncated_rows,
                truncated_columns,
                delimiter,
            }),
            Err(error) => {
                let _ = self.close(&session_id);
                Err(error)
            }
        }
    }

    fn fill_csv_session(
        &mut self,
        metadata: &mut WorkbookMetadata,
        text: &str,
        skeleton: &[u8],
        delimiter: Option<char>,
        region: Option<&CsvRegion>,
    ) -> Result<(Arc<[u8]>, usize, bool, CsvDelimiter), SidecarError> {
        let session = self
            .sessions
            .get_mut(&metadata.session_id)
            .ok_or_else(|| SidecarError::InvalidRequest("Unknown workbook session.".into()))?;
        if session.sheets.len() != 1 || metadata.sheets.len() != 1 {
            return Err(SidecarError::InvalidRequest(
                "The CSV skeleton must hold exactly one sheet.".into(),
            ));
        }
        let comma_decimal = region.is_some_and(|region| region.decimal == ',');
        let delimiter = delimiter.map_or_else(|| resolve(text, comma_decimal), CsvDelimiter::plain);
        let sheet = build_sheet(text, delimiter.delimiter, region)?;
        let (bytes, sheet_xml_bytes) = write_package(skeleton, &sheet)?;
        let bytes: Arc<[u8]> = bytes.into();
        for target in [&mut session.sheets[0], &mut metadata.sheets[0]] {
            target.row_count = sheet.row_count;
            target.column_count = sheet.column_count;
            target.source_xml_bytes = sheet_xml_bytes;
        }
        session.replace_sheet(Arc::clone(&bytes), sheet.chunks, sheet.last_cell_row)?;
        Ok((
            bytes,
            sheet.truncated_rows,
            sheet.truncated_columns,
            delimiter,
        ))
    }
}

/// Excel's own hint line: a first line of exactly `sep=<char>` names the delimiter
/// and is not data. Returns the text after it and the declared delimiter.
fn split_sep_declaration(text: &str) -> (&str, Option<char>) {
    let body = text.strip_prefix('\u{feff}').unwrap_or(text);
    let declared = body
        .get(..4)
        .filter(|head| head.eq_ignore_ascii_case("sep="))
        .and_then(|_| {
            let mut chars = body[4..].chars();
            let delimiter = chars
                .next()
                .filter(|c| !matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}'))?;
            let rest = chars.as_str();
            // CRLF, LF or a lone CR ends it, as they end a row
            let after = rest
                .strip_prefix("\r\n")
                .or_else(|| rest.strip_prefix('\n'))
                .or_else(|| rest.strip_prefix('\r'))?;
            Some((after, delimiter))
        });
    match declared {
        Some((after, delimiter)) => (after, Some(delimiter)),
        None => (text, None),
    }
}

/// What the delimiter rule found; `alternative` is an ambiguous file's other reading, and
/// `comma_decimals` a semicolon file whose commas read as decimals where the region's do not.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct CsvDelimiter {
    pub delimiter: char,
    pub alternative: Option<char>,
    pub comma_decimals: bool,
}

impl CsvDelimiter {
    fn plain(delimiter: char) -> Self {
        Self {
            delimiter,
            alternative: None,
            comma_decimals: false,
        }
    }
}

/// The delimiter rule without the prose guard (docs/spec/editors/spreadsheet.md, CSV
/// delimiter), as `sniff` in the TypeScript import; the shared case table keeps them in step.
/// `decimal_comma`: the region's decimal is a comma.
fn sniff(input: &str, decimal_comma: bool) -> CsvDelimiter {
    let (text, declared) = split_sep_declaration(input);
    // a declared semicolon still looks for comma decimals
    if let Some(delimiter) = declared.filter(|delimiter| *delimiter != ';') {
        return CsvDelimiter::plain(delimiter);
    }
    let end = text
        .char_indices()
        .nth(64 * 1024)
        .map_or(text.len(), |(index, _)| index);
    // a lone CR ends a row too, as in `parse_rows`
    let lines: Vec<&str> = text[..end]
        .split(['\n', '\r'])
        .filter(|line| !line.is_empty())
        .take(20)
        .collect();
    let (mut tab_lines, mut semicolon_lines, mut comma_lines, mut records) = (0, 0, 0, 0);
    let (mut digit_commas, mut many_commas) = (true, false);
    // Quote state carries across lines: a quoted field may span line breaks, its delimiters
    // never count, and its lines are one record.
    let mut quoted = false;
    let (mut tabs, mut semicolons, mut commas) = (0, 0, 0);
    for (at, line) in lines.iter().enumerate() {
        let bytes = line.as_bytes();
        let digit = |at: Option<usize>| {
            at.and_then(|at| bytes.get(at))
                .is_some_and(u8::is_ascii_digit)
        };
        let mut index = 0;
        while index < bytes.len() {
            match bytes[index] {
                b'"' if quoted && bytes.get(index + 1) == Some(&b'"') => index += 1,
                b'"' => quoted = !quoted,
                _ if quoted => {}
                b'\t' => tabs += 1,
                b';' => semicolons += 1,
                b',' => {
                    commas += 1;
                    if !(digit(index.checked_sub(1)) && digit(Some(index + 1))) {
                        digit_commas = false;
                    }
                }
                _ => {}
            }
            index += 1;
        }
        if quoted && at + 1 < lines.len() {
            continue;
        }
        many_commas |= commas > 1;
        tab_lines += usize::from(tabs > 0);
        semicolon_lines += usize::from(semicolons > 0);
        comma_lines += usize::from(commas > 0);
        records += 1;
        (tabs, semicolons, commas) = (0, 0, 0);
    }
    let on_most_lines = |count: usize| count > 0 && count * 2 >= records && count >= comma_lines;
    // a point region reads `1,5;2,25` as text: the open offers comma decimals
    let semicolon = CsvDelimiter {
        comma_decimals: !decimal_comma && comma_lines > 0 && digit_commas,
        ..CsvDelimiter::plain(';')
    };
    if declared.is_some() {
        return semicolon;
    }
    if on_most_lines(tab_lines) {
        return CsvDelimiter::plain('\t');
    }
    if on_most_lines(semicolon_lines) {
        return semicolon;
    }
    // only where the decimal is a comma can the other reading hold numbers; Excel's list
    // separator there keeps one column of decimals
    if decimal_comma && comma_lines > 0 && digit_commas && !many_commas {
        return CsvDelimiter {
            delimiter: ';',
            alternative: Some(','),
            comma_decimals: false,
        };
    }
    CsvDelimiter::plain(',')
}

/// The delimiter for an open: the rule, guarded against single-column prose whose
/// notes hold stray semicolons or tabs (`csvDelimiter`): when the sniffed
/// delimiter opens a one-field first row, the body rows do not share a width, and a
/// comma parse stays one column throughout, the text keeps one column.
pub(crate) fn resolve(text: &str, decimal_comma: bool) -> CsvDelimiter {
    let sniffed = sniff(text, decimal_comma);
    let delimiter = sniffed.delimiter;
    if sniffed.alternative.is_some() || delimiter == ',' || split_sep_declaration(text).1.is_some()
    {
        return sniffed;
    }
    let widths = row_widths(text, delimiter);
    if widths.first() != Some(&1) || body_rows_agree_on_width(&widths[1..]) {
        return sniffed;
    }
    if row_widths(text, ',').iter().all(|width| *width == 1) {
        return CsvDelimiter::plain(',');
    }
    sniffed
}

/// Each row's field count, trailing blank rows dropped, up to Excel's last row.
fn row_widths(text: &str, delimiter: char) -> Vec<usize> {
    let mut widths = Vec::new();
    let mut kept = 0;
    parse_rows(text, delimiter, |row| {
        widths.push(row.len());
        if !row.is_blank() {
            kept = widths.len();
        }
        widths.len() < MAX_CSV_ROWS
    });
    widths.truncate(kept);
    widths
}

fn body_rows_agree_on_width(widths: &[usize]) -> bool {
    let mut counts: HashMap<usize, usize> = HashMap::new();
    for width in widths.iter().filter(|width| **width > 1) {
        *counts.entry(*width).or_default() += 1;
    }
    let dominant = counts.values().copied().max().unwrap_or(0);
    dominant >= 2 && dominant as f64 >= widths.len() as f64 * 0.6
}

/// The number a cell holds: plain decimals only (".5", "1." and "-.5" count, as in
/// Excel); leading zeros ("007") and a "+" sign stay text, and so do integers past
/// Excel's 15 digits, so codes, phone numbers and long IDs survive the import.
pub(crate) fn numeric_value(value: &str) -> Option<f64> {
    let bytes = value.as_bytes();
    let digits_from = |mut index: usize| {
        while bytes.get(index).is_some_and(u8::is_ascii_digit) {
            index += 1;
        }
        index
    };
    let start = usize::from(bytes.first() == Some(&b'-'));
    let mut index = digits_from(start);
    let integer_digits = index - start;
    let mut fraction_digits = 0;
    let dot = bytes.get(index) == Some(&b'.');
    if dot {
        let end = digits_from(index + 1);
        fraction_digits = end - index - 1;
        index = end;
    }
    if integer_digits == 0 && fraction_digits == 0 {
        return None;
    }
    if integer_digits > 1 && bytes[start] == b'0' {
        return None;
    }
    let exponent = matches!(bytes.get(index), Some(b'e' | b'E'));
    if exponent {
        index += 1;
        if matches!(bytes.get(index), Some(b'+' | b'-')) {
            index += 1;
        }
        let end = digits_from(index);
        if end == index {
            return None;
        }
        index = end;
    }
    if index != bytes.len() || (!dot && !exponent && integer_digits > 15) {
        return None;
    }
    let number = value.parse::<f64>().ok()?;
    // `+ 0.0` turns -0 into 0, as JavaScript's Number writes it
    number.is_finite().then_some(number + 0.0)
}

/// How a region writes numbers and dates (docs/spec/editors/spreadsheet.md, Region formats,
/// Typed values and CSV files); the same rules as `regionValue` in
/// `@gladoffice/sheets-core/region-input`, without a missing year.
pub struct CsvRegion {
    decimal: char,
    groups: Vec<char>,
    /// groups of two before the last three digits (`1,23,456`)
    pairs: bool,
    /// else a date stays text (en-US)
    dates: bool,
    day_first: bool,
    year_first: bool,
    year_word: Option<String>,
    /// money and the like, read by `csvAmount` of `region-input.ts`: field, value, cell style
    amounts: HashMap<String, (f64, usize)>,
}

/// The cell style of a date read by the region: the CSV skeleton's second, format 14.
const DATE_STYLE: usize = 1;
/// `#,##0` of a grouped number, `#,##0.00` after it (the first formats of `regionCsvReading`).
const GROUPED_STYLE: usize = 2;

impl CsvRegion {
    /// `marks` is `regionCsvReading`'s (`@gladoffice/sheets-core/csv-amounts`), `short_date`
    /// the region's short date, none where dates stay text.
    pub fn new(marks: &str, short_date: Option<&str>) -> Option<Self> {
        let mut lines = marks.lines();
        let mut marks = lines.next()?.split('\t');
        let mut chars = marks.next()?.chars();
        let amounts = lines.filter_map(|line| {
            let mut parts = line.split('\t');
            let field = parts.next()?.to_owned();
            Some((
                field,
                (parts.next()?.parse().ok()?, parts.next()?.parse().ok()?),
            ))
        });
        let decimal = chars.next()?;
        let group = chars.next();
        let groups = match group {
            Some(group) if group.is_whitespace() => vec![' ', '\u{a0}', '\u{202f}'],
            Some('\'' | '’') => vec!['\'', '’'],
            Some(group) => vec![group],
            None => Vec::new(),
        };
        let order: String = short_date
            .unwrap_or_default()
            .chars()
            .filter(|c| matches!(c, 'd' | 'm' | 'y'))
            .collect();
        Some(Self {
            decimal,
            groups,
            pairs: group.is_some() && chars.next() == group,
            dates: short_date.is_some(),
            day_first: order.find('d') < order.find('m'),
            year_first: order.starts_with('y'),
            year_word: marks.next().map(str::to_owned),
            amounts: amounts.collect(),
        })
    }

    /// A whole field as a number, or as a date or an amount with its style; None keeps it text.
    pub(crate) fn value(&self, field: &str) -> Option<(f64, Option<usize>)> {
        self.number(field)
            .or_else(|| {
                let serial = self.dates.then(|| self.date(field))??;
                Some((serial, Some(DATE_STYLE)))
            })
            .or_else(|| self.amounts.get(field).map(|&(v, style)| (v, Some(style))))
    }

    fn number(&self, field: &str) -> Option<(f64, Option<usize>)> {
        // most fields of a large file are plain numbers or words: no text is built for these
        if self.decimal == '.' {
            if let Some(number) = numeric_value(field) {
                return Some((number, None));
            }
        }
        if !field.starts_with(|c: char| c.is_ascii_digit() || c == '-' || c == self.decimal) {
            return None;
        }
        let all_digits = |text: &str| text.bytes().all(|byte| byte.is_ascii_digit());
        let (sign, rest) = field.strip_prefix('-').map_or(("", field), |rest| ("-", rest));
        let (mantissa, exponent) = match rest.split_once(['e', 'E']) {
            Some((mantissa, exponent)) => (mantissa, Some(exponent)),
            None => (rest, None),
        };
        let exponent_digits = exponent.map(|e| e.strip_prefix(['+', '-']).unwrap_or(e));
        if exponent_digits.is_some_and(|digits| digits.is_empty() || !all_digits(digits)) {
            return None;
        }
        let (whole, fraction) = mantissa.split_once(self.decimal).unwrap_or((mantissa, ""));
        if !all_digits(fraction) {
            return None;
        }
        let joined;
        let grouped = !all_digits(whole);
        let digits = if grouped {
            let marks = self.groups.as_slice();
            let mut groups = whole.split(marks);
            let first = groups.next()?;
            let last = groups.next_back()?;
            // The final group has three digits even where the others have two.
            let valid = |width| {
                (1..=width).contains(&first.len())
                    && groups.clone().all(|g| g.len() == width && all_digits(g))
            };
            if last.len() != 3 || !all_digits(last) || !all_digits(first)
                || !(valid(3) || self.pairs && valid(2))
            {
                return None;
            }
            joined = whole.replace(marks, "");
            joined.as_str()
        } else {
            whole
        };
        // codes ("007") and identifiers past Excel's 15 digits stay text
        if (digits.is_empty() && fraction.is_empty())
            || (digits.len() > 1 && digits.starts_with('0'))
            || (fraction.is_empty() && exponent.is_none() && digits.len() > 15)
        {
            return None;
        }
        let mut buffer = [0; 64];
        let number = if !grouped && field.len() <= buffer.len() && self.decimal.is_ascii() {
            let bytes = &mut buffer[..field.len()];
            bytes.copy_from_slice(field.as_bytes());
            if whole.len() < mantissa.len() {
                bytes[sign.len() + whole.len()] = b'.';
            }
            std::str::from_utf8(bytes).ok()?.parse::<f64>().ok()?
        } else {
            format!("{sign}{digits}.{fraction}e{}", exponent.unwrap_or("0")).parse().ok()?
        };
        // General where the format would hide digits
        let style = (grouped && exponent.is_none() && fraction.len() < 3)
            .then(|| GROUPED_STYLE + usize::from(!fraction.is_empty()));
        number.is_finite().then_some((number + 0.0, style))
    }

    fn date(&self, field: &str) -> Option<f64> {
        let dated = self.year_word.as_ref().and_then(|word| field.strip_suffix(word));
        let body = match dated {
            Some(date) => date.strip_suffix([' ', '\u{a0}', '\u{202f}']).unwrap_or(date),
            None => field.strip_suffix('.').unwrap_or(field),
        };
        let separator = body.chars().find(|c| matches!(c, '.' | '/' | '-'))?;
        let (a, rest) = body.split_once(separator)?;
        let (b, c) = rest.split_once(separator)?;
        let (b, c) = (
            b.strip_prefix(' ').unwrap_or(b),
            c.strip_prefix(' ').unwrap_or(c),
        );
        let digits = |text: &str, max: usize| {
            (1..=max).contains(&text.len()) && text.bytes().all(|byte| byte.is_ascii_digit())
        };
        if (dated.is_some() && a.len() == 4) || !digits(a, 4) || !digits(b, 2) || !digits(c, 4) {
            return None;
        }
        // year first: the region's day and month order where its short date starts with the
        // year (`yyyy-dd-mm` in Kyrgyzstan), else ISO's
        let (year, month, day) = if a.len() == 4 {
            if self.year_first && self.day_first {
                (a, c, b)
            } else {
                (a, b, c)
            }
        } else if a.len() > 2 || self.year_first || c.len() == 3 {
            return None;
        } else if self.day_first {
            (c, b, a)
        } else {
            (c, a, b)
        };
        let mut year: i64 = year.parse().ok()?;
        if c.len() == 2 && a.len() != 4 {
            year += if year < 30 { 2000 } else { 1900 };
        }
        let (month, day): (u32, u32) = (month.parse().ok()?, day.parse().ok()?);
        if year < 1900 || !(1..=12).contains(&month) || day == 0 {
            return None;
        }
        let first = super::convert_formula::days_from_civil(year, month, 1);
        let next = super::convert_formula::days_from_civil(
            year + i64::from(month / 12),
            month % 12 + 1,
            1,
        );
        if i64::from(day) > next - first {
            return None;
        }
        let serial =
            first + i64::from(day) - 1 - super::convert_formula::days_from_civil(1899, 12, 30);
        // Excel counts 29 February 1900, which never was
        Some((if serial < 61 { serial - 1 } else { serial }) as f64)
    }
}

#[cfg(test)]
pub(crate) fn is_numeric_cell(value: &str) -> bool {
    numeric_value(value).is_some()
}

#[derive(Clone, Copy)]
enum Field {
    /// A slice of the text.
    Text(usize, usize),
    /// A quoted field, unescaped into the row's scratch buffer.
    Scratch(usize, usize),
}

/// One parsed row; fields borrow the text or the row's scratch buffer.
pub(crate) struct Row<'a> {
    text: &'a str,
    scratch: &'a [u8],
    fields: &'a [Field],
}

impl Row<'_> {
    pub(crate) fn len(&self) -> usize {
        self.fields.len()
    }

    pub(crate) fn field(&self, index: usize) -> &str {
        match self.fields[index] {
            Field::Text(start, end) => &self.text[start..end],
            // Only ASCII bytes are dropped or replaced while unescaping, so the
            // scratch copy stays valid UTF-8.
            Field::Scratch(start, end) => {
                std::str::from_utf8(&self.scratch[start..end]).unwrap_or("")
            }
        }
    }

    fn is_blank(&self) -> bool {
        self.fields.iter().all(|field| match *field {
            Field::Text(start, end) | Field::Scratch(start, end) => start == end,
        })
    }
}

/// Parses `input` row by row, as `parseCsv` does: the `sep=` line and a byte-order
/// mark are skipped; a quote opens a quoted field only at the field's start, `""`
/// inside it is a quote, and its CR or CRLF become LF; outside quotes CR, LF and CRLF
/// end the row. Trailing blank rows are left to the caller. `on_row` returns false
/// to stop.
pub(crate) fn parse_rows(input: &str, delimiter: char, mut on_row: impl FnMut(&Row<'_>) -> bool) {
    let text = split_sep_declaration(input).0;
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let bytes = text.as_bytes();
    let mut encoded = [0u8; 4];
    let delimiter = delimiter.encode_utf8(&mut encoded).as_bytes();
    let first = delimiter[0];
    let mut fields: Vec<Field> = Vec::new();
    let mut scratch: Vec<u8> = Vec::new();
    // The current field: a slice from `start`, or (once quoted) the scratch
    // buffer from `scratch_start`.
    let mut start = 0;
    let mut scratch_start = 0;
    let mut in_scratch = false;
    let mut quoted = false;
    let mut index = 0;
    macro_rules! end_field {
        ($end:expr) => {{
            fields.push(if in_scratch {
                Field::Scratch(scratch_start, scratch.len())
            } else {
                Field::Text(start, $end)
            });
            in_scratch = false;
        }};
    }
    while index < bytes.len() {
        let byte = bytes[index];
        if quoted {
            match byte {
                b'"' if bytes.get(index + 1) == Some(&b'"') => {
                    scratch.push(b'"');
                    index += 1;
                }
                b'"' => quoted = false,
                b'\r' => {
                    if bytes.get(index + 1) == Some(&b'\n') {
                        index += 1;
                    }
                    scratch.push(b'\n');
                }
                _ => scratch.push(byte),
            }
            index += 1;
            continue;
        }
        let field_empty = if in_scratch {
            scratch.len() == scratch_start
        } else {
            index == start
        };
        if byte == b'"' && field_empty {
            quoted = true;
            in_scratch = true;
            scratch_start = scratch.len();
            index += 1;
        } else if byte == first && bytes[index..].starts_with(delimiter) {
            end_field!(index);
            index += delimiter.len();
            start = index;
        } else if byte == b'\n' || byte == b'\r' {
            end_field!(index);
            if byte == b'\r' && bytes.get(index + 1) == Some(&b'\n') {
                index += 1;
            }
            index += 1;
            start = index;
            let row = Row {
                text,
                scratch: &scratch,
                fields: &fields,
            };
            if !on_row(&row) {
                return;
            }
            fields.clear();
            scratch.clear();
        } else {
            if in_scratch {
                scratch.push(byte);
            }
            index += 1;
        }
    }
    let field_empty = if in_scratch {
        scratch.len() == scratch_start
    } else {
        bytes.len() == start
    };
    if !field_empty || !fields.is_empty() {
        fields.push(if in_scratch {
            Field::Scratch(scratch_start, scratch.len())
        } else {
            Field::Text(start, bytes.len())
        });
        on_row(&Row {
            text,
            scratch: &scratch,
            fields: &fields,
        });
    }
}

struct CsvSheet {
    chunks: BTreeMap<usize, ChunkData>,
    last_cell_row: usize,
    row_count: usize,
    column_count: usize,
    truncated_rows: usize,
    truncated_columns: bool,
}

/// The sheet's cell index straight from the text, in chunks as the worksheet
/// indexer builds them.
fn build_sheet(
    text: &str,
    delimiter: char,
    region: Option<&CsvRegion>,
) -> Result<CsvSheet, SidecarError> {
    check_cell_count(text, delimiter)?;
    let mut chunks = BTreeMap::new();
    let mut chunk = ChunkData::default();
    let mut chunk_index = 0;
    let mut row_index = 0;
    let mut last_row: Option<usize> = None;
    let mut last_cell_row = 0;
    let mut last_data_row: Option<usize> = None;
    let mut column_count = 1;
    let mut truncated_columns = false;
    let mut flush = |chunk_index: usize, chunk: &mut ChunkData| {
        if !chunk.cells.is_empty() {
            chunk.cells.shrink_to_fit();
            chunks.insert(chunk_index, std::mem::take(chunk));
        }
    };
    parse_rows(text, delimiter, |row| {
        let current = row_index;
        row_index += 1;
        if row.is_blank() {
            return true;
        }
        last_data_row = Some(current);
        if current >= MAX_CSV_ROWS {
            // read on only to count the rows that do not fit
            return true;
        }
        if current / CHUNK_ROW_COUNT != chunk_index {
            flush(chunk_index, &mut chunk);
            chunk_index = current / CHUNK_ROW_COUNT;
        }
        for column in 0..row.len() {
            let field = row.field(column);
            if field.is_empty() {
                continue;
            }
            if column >= MAX_CSV_COLUMNS {
                truncated_columns = true;
                break;
            }
            column_count = column_count.max(column + 1);
            last_cell_row = current;
            // quoted fields too, as Excel reads them: a comma delimiter quotes `"1,5"`
            let read = match region {
                Some(region) => region.value(field),
                None => numeric_value(field).map(|number| (number, None)),
            };
            chunk.cells.push(CellRecord {
                row: current,
                column,
                value: Some(match read {
                    Some((number, _)) => CellValue::Number(number),
                    // kept whole: a CSV saved in place must not lose text from cells the
                    // user never edited (no cut to Excel's cell limit here)
                    None => CellValue::String(field.into()),
                }),
                formula: None,
                array_ref: None,
                array_fixed: false,
                // the default xf, as the worksheet indexer reads an unstyled cell
                style_index: Some(read.and_then(|(_, style)| style).unwrap_or(0)),
                rich: None,
            });
        }
        last_row = Some(current);
        true
    });
    flush(chunk_index, &mut chunk);
    Ok(CsvSheet {
        chunks,
        last_cell_row,
        row_count: last_row.map_or(1, |row| row + 1),
        column_count,
        truncated_rows: last_data_row.map_or(0, |row| (row + 1).saturating_sub(MAX_CSV_ROWS)),
        truncated_columns,
    })
}

/// Refuses a CSV of more than `MAX_CSV_CELLS` cells before any is allocated (a
/// WebAssembly memory never shrinks once grown).
fn check_cell_count(text: &str, delimiter: char) -> Result<(), SidecarError> {
    let (mut rows, mut cells) = (0usize, 0usize);
    parse_rows(text, delimiter, |row| {
        rows += 1;
        cells += (0..row.len().min(MAX_CSV_COLUMNS))
            .filter(|column| !row.field(*column).is_empty())
            .count();
        rows < MAX_CSV_ROWS && cells <= MAX_CSV_CELLS
    });
    if cells > MAX_CSV_CELLS {
        return Err(SidecarError::Workbook(format!(
            "The CSV file has more than {MAX_CSV_CELLS} cells, more than this browser can hold."
        )));
    }
    Ok(())
}

/// The skeleton package with the sheet written from the index (texts in the shared
/// strings table, as the TypeScript import writes them) and its shared strings part
/// replaced. Returns the package and the sheet part's size.
fn write_package(skeleton: &[u8], sheet: &CsvSheet) -> Result<(Vec<u8>, u64), SidecarError> {
    let mut source = ZipArchive::new(Cursor::new(skeleton))?;
    if source.index_for_name(SHARED_STRINGS).is_none() || source.index_for_name(SHEET).is_none() {
        return Err(SidecarError::InvalidRequest(
            "The CSV skeleton lacks its sheet or shared strings part.".into(),
        ));
    }
    // Level 3: for the 1,000,000-row CSV, 23 MB in 2.6 s (native) against 40 MB in
    // 1.8 s at level 1 and 21 MB in 4.6 s at the default 6.
    let options = SimpleFileOptions::default()
        .compression_method(CompressionMethod::Deflated)
        .compression_level(Some(1));
    let mut writer = ZipWriter::new(File::buffer(0));
    let mut texts = SharedTexts::default();
    let mut sheet_bytes = 0;
    for position in 0..source.len() {
        let entry = source.by_index_raw(position)?;
        if entry.name()? == SHARED_STRINGS {
            continue;
        }
        if entry.name()? == SHEET {
            drop(entry);
            writer.start_file(SHEET, options)?;
            sheet_bytes = write_sheet(&mut writer, sheet, &mut texts)?;
        } else {
            writer.raw_copy_file(entry)?;
        }
    }
    writer.start_file(SHARED_STRINGS, options)?;
    write_shared_strings(&mut writer, &texts.order)?;
    Ok((writer.finish()?.into_bytes(), sheet_bytes))
}

#[derive(Default)]
struct SharedTexts<'a> {
    indices: HashMap<&'a str, usize>,
    order: Vec<&'a str>,
}

impl<'a> SharedTexts<'a> {
    fn index_of(&mut self, text: &'a str) -> usize {
        *self.indices.entry(text).or_insert_with(|| {
            self.order.push(text);
            self.order.len() - 1
        })
    }
}

const XML_HEADER: &str = "<?xml version=\"1.0\" encoding=\"UTF-8\" standalone=\"yes\"?>\n";
const MAIN_NS: &str = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";

/// Excel's column letters for a 0-based column.
fn column_letters(column: usize) -> String {
    let mut letters = Vec::new();
    let mut remaining = column + 1;
    while remaining > 0 {
        remaining -= 1;
        letters.push(b'A' + (remaining % 26) as u8);
        remaining /= 26;
    }
    letters.reverse();
    String::from_utf8(letters).unwrap_or_default()
}

fn write_sheet<'a>(
    writer: &mut impl Write,
    sheet: &'a CsvSheet,
    texts: &mut SharedTexts<'a>,
) -> Result<u64, SidecarError> {
    let letters: Vec<String> = (0..sheet.column_count).map(column_letters).collect();
    let mut out = Vec::with_capacity(WRITE_BUFFER_BYTES * 2);
    let mut written = 0u64;
    write!(
        out,
        "{XML_HEADER}<worksheet xmlns=\"{MAIN_NS}\"><dimension ref=\"A1:{}{}\"/><sheetData>",
        letters[sheet.column_count - 1],
        sheet.row_count
    )?;
    for chunk in sheet.chunks.values() {
        let mut row_number = String::new();
        let mut open_row = None;
        for cell in &chunk.cells {
            if open_row != Some(cell.row) {
                if open_row.is_some() {
                    out.extend_from_slice(b"</row>");
                }
                row_number = (cell.row + 1).to_string();
                write!(out, "<row r=\"{row_number}\">")?;
                open_row = Some(cell.row);
            }
            let reference = &letters[cell.column];
            match &cell.value {
                Some(CellValue::Number(number)) if cell.style_index > Some(0) => write!(
                    out,
                    "<c r=\"{reference}{row_number}\" s=\"{}\"><v>{number}</v></c>",
                    cell.style_index.unwrap_or(0)
                )?,
                Some(CellValue::Number(number)) => {
                    write!(out, "<c r=\"{reference}{row_number}\"><v>{number}</v></c>")?
                }
                Some(CellValue::String(text)) => write!(
                    out,
                    "<c r=\"{reference}{row_number}\" t=\"s\"><v>{}</v></c>",
                    texts.index_of(text)
                )?,
                _ => {}
            }
        }
        if open_row.is_some() {
            out.extend_from_slice(b"</row>");
        }
        if out.len() >= WRITE_BUFFER_BYTES {
            writer.write_all(&out)?;
            written += out.len() as u64;
            out.clear();
        }
    }
    out.extend_from_slice(b"</sheetData></worksheet>");
    writer.write_all(&out)?;
    Ok(written + out.len() as u64)
}

fn write_shared_strings(writer: &mut impl Write, texts: &[&str]) -> Result<(), SidecarError> {
    let mut out = Vec::with_capacity(WRITE_BUFFER_BYTES * 2);
    write!(
        out,
        "{XML_HEADER}<sst xmlns=\"{MAIN_NS}\" count=\"{0}\" uniqueCount=\"{0}\">",
        texts.len()
    )?;
    for text in texts {
        out.extend_from_slice(b"<si><t xml:space=\"preserve\">");
        push_cell_text(&mut out, text);
        out.extend_from_slice(b"</t></si>");
        if out.len() >= WRITE_BUFFER_BYTES {
            writer.write_all(&out)?;
            out.clear();
        }
    }
    out.extend_from_slice(b"</sst>");
    writer.write_all(&out)?;
    Ok(())
}

/// Text of a converted cell or formula, written as `push_cell_text` writes it.
pub(crate) fn escape_cell_text(text: &str) -> String {
    let mut out = Vec::with_capacity(text.len());
    push_cell_text(&mut out, text);
    String::from_utf8(out).expect("built from a str")
}

/// Cell text as XML character data with the OOXML escapes (`encodeXlsxEscapes`):
/// characters XML cannot hold become `_xHHHH_`, and a literal `_xHHHH_` keeps its
/// underscore as `_x005F_`.
fn push_cell_text(out: &mut Vec<u8>, text: &str) {
    let bytes = text.as_bytes();
    for (index, character) in text.char_indices() {
        match character {
            '&' => out.extend_from_slice(b"&amp;"),
            '<' => out.extend_from_slice(b"&lt;"),
            '>' => out.extend_from_slice(b"&gt;"),
            '"' => out.extend_from_slice(b"&quot;"),
            '_' if bytes.len() >= index + 7
                && bytes[index + 1] == b'x'
                && bytes[index + 2..index + 6]
                    .iter()
                    .all(u8::is_ascii_hexdigit)
                && bytes[index + 6] == b'_' =>
            {
                out.extend_from_slice(b"_x005F_")
            }
            '\u{0}'..='\u{8}'
            | '\u{b}'
            | '\u{c}'
            | '\u{e}'..='\u{1f}'
            | '\r'
            | '\u{fffe}'
            | '\u{ffff}' => {
                let _ = write!(out, "_x{:04X}_", character as u32);
            }
            _ => {
                let mut encoded = [0u8; 4];
                out.extend_from_slice(character.encode_utf8(&mut encoded).as_bytes());
            }
        }
    }
}
