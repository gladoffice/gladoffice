// SPDX-License-Identifier: Apache-2.0
//! The ranges of an .xls file's array formulas ({=…} entered with Ctrl+Shift+Enter), per
//! sheet. calamine 0.39 returns an array formula's text for every cell of its range and keeps
//! no trace of the range, so the converter would write it into each cell as an ordinary
//! formula (each one #VALUE!). The BIFF Array record (MS-XLS 2.4.4) names the range; nothing
//! else of the file is read here.

use std::io::{Cursor, Read};

/// Rows and columns, first and last, zero-based and inclusive.
pub(crate) type ArrayRange = ((u32, u32), (u32, u32));

const BOUND_SHEET: u16 = 0x0085;
const BOF: u16 = 0x0809;
const EOF: u16 = 0x000A;
const ARRAY: u16 = 0x0221;
const FILE_PASS: u16 = 0x002F;

/// One list per sheet, in the order the workbook lists them (BoundSheet8 records), which is
/// the order of calamine's `sheet_names`. Empty when the file cannot be read this way
/// (an encrypted or damaged workbook stream); calamine then reports on the file itself.
pub(crate) fn array_ranges(source: &[u8]) -> Vec<Vec<ArrayRange>> {
    workbook_stream(source)
        .map(|stream| ranges_in(&stream))
        .unwrap_or_default()
}

fn workbook_stream(source: &[u8]) -> Option<Vec<u8>> {
    let mut file = cfb::CompoundFile::open(Cursor::new(source)).ok()?;
    let mut stream = file
        .open_stream("Workbook")
        .or_else(|_| file.open_stream("Book"))
        .ok()?;
    let mut bytes = Vec::new();
    stream
        .by_ref()
        .take(crate::browser::MAX_WORKBOOK_BYTES as u64)
        .read_to_end(&mut bytes)
        .ok()?;
    Some(bytes)
}

fn records(stream: &[u8], start: usize) -> impl Iterator<Item = (u16, &[u8])> {
    let mut at = start;
    std::iter::from_fn(move || {
        let header = stream.get(at..at + 4)?;
        let kind = u16::from_le_bytes([header[0], header[1]]);
        let len = u16::from_le_bytes([header[2], header[3]]) as usize;
        let data = stream.get(at + 4..at + 4 + len)?;
        at += 4 + len;
        Some((kind, data))
    })
}

fn ranges_in(stream: &[u8]) -> Vec<Vec<ArrayRange>> {
    let mut sheet_starts = Vec::new();
    for (kind, data) in records(stream, 0) {
        match kind {
            FILE_PASS => return Vec::new(),
            BOUND_SHEET if data.len() >= 4 => {
                sheet_starts.push(u32::from_le_bytes([data[0], data[1], data[2], data[3]]))
            }
            EOF => break,
            _ => {}
        }
    }
    sheet_starts
        .into_iter()
        .map(|start| sheet_ranges(stream, start as usize))
        .collect()
}

fn sheet_ranges(stream: &[u8], start: usize) -> Vec<ArrayRange> {
    let mut ranges = Vec::new();
    // the sheet's own BOF opens depth 1; an embedded chart's substream nests inside it
    let mut depth = 0_usize;
    for (kind, data) in records(stream, start) {
        match kind {
            BOF => depth += 1,
            EOF => {
                depth = depth.saturating_sub(1);
                if depth == 0 {
                    break;
                }
            }
            // RefU: rwFirst, rwLast (u16), colFirst, colLast (u8)
            ARRAY if depth == 1 && data.len() >= 6 => {
                let row = |at: usize| u16::from_le_bytes([data[at], data[at + 1]]) as u32;
                let (first, last) = ((row(0), data[4] as u32), (row(2), data[5] as u32));
                if first.0 <= last.0 && first.1 <= last.1 {
                    ranges.push((first, last));
                }
            }
            _ => {}
        }
    }
    ranges
}
