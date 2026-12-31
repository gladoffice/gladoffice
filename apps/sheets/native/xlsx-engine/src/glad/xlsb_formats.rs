// SPDX-License-Identifier: Apache-2.0
//! The number formats of an .xlsb's cells (MS-XLSB). calamine tells only a date from a number, so
//! the style index of each cell record and the format tables of `xl/styles.bin` are read here,
//! beside it. What cannot be read gives no format, and the converter writes the cell as it does
//! without one.
use std::collections::{BTreeMap, HashMap};
use std::io::{self, BufRead, BufReader, Read};
use std::path::Path;

use zip::ZipArchive;

use super::memory_files::File;
use crate::visuals::{read_relationships, resolve_part_target};
use crate::xlsx_package::escape_xml;

const WORKBOOK: &str = "xl/workbook.bin";
const STYLES: &str = "xl/styles.bin";

const ROW: u16 = 0x0000;
/// BrtCellRk to BrtFmlaError, the cell records calamine gives a value for.
const CELLS_WITH_VALUES: std::ops::RangeInclusive<u16> = 0x0002..=0x000B;
const END_SHEET_DATA: u16 = 0x0092;
const SHEET: u16 = 0x009C;
const END_SHEETS: u16 = 0x0090;
const FORMAT: u16 = 0x002C;
const XF: u16 = 0x002F;
const BEGIN_CELL_XFS: u16 = 0x0269;
const END_CELL_XFS: u16 = 0x026A;

/// Of a longer record only this much is kept: a format code has at most 255 characters, and a
/// sheet's record its relationship and its name.
const KEPT_BYTES: usize = 1024;
/// Excel's limit of cell formats in a workbook, less the copy's own.
const MAX_XFS: usize = 65_000;

type Position = (u32, u32);

pub(crate) struct XlsbFormats {
    zip: ZipArchive<File>,
    /// Each sheet's part.
    parts: HashMap<String, String>,
    /// For each of the file's cell formats, the one of the copy.
    xfs: Vec<Option<u16>>,
    /// The copy's styles.xml.
    pub(crate) styles: String,
}

impl XlsbFormats {
    /// `styles` is the copy's own styles.xml with `own_xfs` cell formats; the file's come after
    /// them.
    pub(crate) fn of(source: &Path, styles: &str, own_xfs: u16) -> Option<Self> {
        let mut zip = ZipArchive::new(File::open(source).ok()?).ok()?;
        let parts = sheet_parts(&mut zip)?;
        let (codes, ids) = format_tables(&mut zip)?;
        let mut added = BTreeMap::new();
        let (mut num_fmts, mut num_fmt_count, mut added_xfs) = (String::new(), 0, String::new());
        let mut xfs = Vec::with_capacity(ids.len());
        for id in ids {
            let code = codes.get(&id);
            let known = match code {
                Some(code) => code.is_some(),
                // the built-in ones, which the file does not spell out
                None => matches!(id, 1..=22 | 27..=62 | 67..=81),
            };
            let next = own_xfs + added.len() as u16;
            xfs.push(known.then(|| {
                *added.entry(id).or_insert_with(|| {
                    if let Some(Some(code)) = code {
                        let code = escape_xml(code);
                        num_fmts += &format!(r#"<numFmt numFmtId="{id}" formatCode="{code}"/>"#);
                        num_fmt_count += 1;
                    }
                    added_xfs += &format!(
                        r#"<xf numFmtId="{id}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>"#
                    );
                    next
                })
            }));
        }
        if num_fmt_count > 0 {
            num_fmts = format!(r#"<numFmts count="{num_fmt_count}">{num_fmts}</numFmts>"#);
        }
        let count = own_xfs as usize + added.len();
        let styles = styles
            .replacen("<fonts ", &format!("{num_fmts}<fonts "), 1)
            .replacen(
                &format!(r#"<cellXfs count="{own_xfs}">"#),
                &format!(r#"<cellXfs count="{count}">"#),
                1,
            )
            .replacen("</cellXfs>", &format!("{added_xfs}</cellXfs>"), 1);
        Some(Self {
            zip,
            parts,
            xfs,
            styles,
        })
    }

    /// The copy's cell format of each cell of a sheet. It is asked for calamine's cells in their
    /// order, which is the order of the records, so no table of them is held in memory.
    pub(crate) fn of_sheet(&mut self, name: &str) -> impl FnMut(Position) -> Option<u16> + '_ {
        let xfs = &self.xfs;
        let part = self.parts.get(name).map_or("", String::as_str);
        let mut cells = open(&mut self.zip, part).map(|records| CellStyles { records, row: 0 });
        move |position| {
            let (_, style) = cells.as_mut()?.find(|(at, _)| *at == position)?;
            *xfs.get(style as usize)?
        }
    }
}

struct Records<R> {
    from: R,
    body: Vec<u8>,
}

impl<R: BufRead> Records<R> {
    /// The next record's type; `body` then holds the start of its content.
    fn next(&mut self) -> Option<u16> {
        let first = self.byte()?;
        let mut kind = (first & 0x7F) as u16;
        if first & 0x80 != 0 {
            kind |= ((self.byte()? & 0x7F) as u16) << 7;
        }
        let mut length = 0_usize;
        for shift in [0, 7, 14, 21] {
            let byte = self.byte()?;
            length |= ((byte & 0x7F) as usize) << shift;
            if byte & 0x80 == 0 {
                break;
            }
        }
        self.body.resize(length.min(KEPT_BYTES), 0);
        self.from.read_exact(&mut self.body).ok()?;
        let rest = (length - self.body.len()) as u64;
        if rest > 0 {
            let skipped = io::copy(&mut self.from.by_ref().take(rest), &mut io::sink()).ok()?;
            (skipped == rest).then_some(())?;
        }
        Some(kind)
    }

    fn byte(&mut self) -> Option<u8> {
        let mut byte = [0];
        self.from.read_exact(&mut byte).ok()?;
        Some(byte[0])
    }
}

struct CellStyles<R> {
    records: Records<R>,
    row: u32,
}

impl<R: BufRead> Iterator for CellStyles<R> {
    type Item = (Position, u32);

    fn next(&mut self) -> Option<Self::Item> {
        loop {
            match self.records.next()? {
                ROW => self.row = u32_at(&self.records.body, 0)?,
                END_SHEET_DATA => return None,
                kind if CELLS_WITH_VALUES.contains(&kind) => {
                    let column = u32_at(&self.records.body, 0)?;
                    // the index has 24 bits, flags follow
                    let style = u32_at(&self.records.body, 4)? & 0x00FF_FFFF;
                    return Some(((self.row, column), style));
                }
                _ => {}
            }
        }
    }
}

fn u32_at(bytes: &[u8], at: usize) -> Option<u32> {
    Some(u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?))
}

fn u16_at(bytes: &[u8], at: usize) -> Option<u16> {
    Some(u16::from_le_bytes(bytes.get(at..at + 2)?.try_into().ok()?))
}

/// The text at `at` (a count, then UTF-16) and where it ends.
fn text_at(bytes: &[u8], at: usize) -> Option<(String, usize)> {
    let start = at + 4;
    let end = start.checked_add((u32_at(bytes, at)? as usize).checked_mul(2)?)?;
    let units: Vec<u16> = bytes
        .get(start..end)?
        .chunks_exact(2)
        .map(|unit| u16::from_le_bytes([unit[0], unit[1]]))
        .collect();
    Some((String::from_utf16(&units).ok()?, end))
}

/// calamine finds a part in other capitals or with `\` too, and takes the last of several.
fn open<'a>(zip: &'a mut ZipArchive<File>, part: &str) -> Option<Records<impl BufRead + use<'a>>> {
    let index = zip
        .file_names()
        .enumerate()
        .filter(|(_, name)| {
            name.as_ref()
                .is_ok_and(|name| name.replace('\\', "/").eq_ignore_ascii_case(part))
        })
        .last()?
        .0;
    Some(Records {
        from: BufReader::new(zip.by_index(index).ok()?),
        body: Vec::new(),
    })
}

fn sheet_parts(zip: &mut ZipArchive<File>) -> Option<HashMap<String, String>> {
    let relationships = read_relationships(zip, WORKBOOK).ok()?;
    let mut records = open(zip, WORKBOOK)?;
    let mut parts = HashMap::new();
    loop {
        match records.next()? {
            SHEET => {
                // its state and its number stand first
                let part = text_at(&records.body, 8).and_then(|(id, end)| {
                    let target = &relationships.get(&id)?.target;
                    let (name, _) = text_at(&records.body, end)?;
                    Some((name, resolve_part_target(WORKBOOK, target).ok()?))
                });
                parts.extend(part);
            }
            END_SHEETS => return Some(parts),
            _ => {}
        }
    }
}

/// The file's own format codes by number, `None` for one that cannot be written, and the
/// format number of each cell format.
type FormatTables = (HashMap<u16, Option<String>>, Vec<u16>);

fn format_tables(zip: &mut ZipArchive<File>) -> Option<FormatTables> {
    let mut records = open(zip, STYLES)?;
    let mut codes = HashMap::new();
    let mut ids = Vec::new();
    let mut in_cell_xfs = false;
    loop {
        match records.next()? {
            FORMAT => {
                let code = text_at(&records.body, 2)
                    .map(|(code, _)| code)
                    .filter(|code| !code.is_empty() && !code.contains(char::is_control));
                codes.insert(u16_at(&records.body, 0)?, code);
            }
            BEGIN_CELL_XFS => in_cell_xfs = true,
            // the parent style's number stands first
            XF if in_cell_xfs && ids.len() < MAX_XFS => ids.push(u16_at(&records.body, 2)?),
            END_CELL_XFS => return Some((codes, ids)),
            _ => {}
        }
    }
}

#[cfg(test)]
#[path = "xlsb_formats_tests.rs"]
mod tests;
