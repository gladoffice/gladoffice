// SPDX-License-Identifier: Apache-2.0
//! The ranges of an .xls file's array formulas ({=…} entered with Ctrl+Shift+Enter), per
//! sheet. calamine 0.39 returns an array formula's text for every cell of its range and keeps
//! no trace of the range, so the converter would write it into each cell as an ordinary
//! formula (each one #VALUE!). The BIFF Array record (MS-XLS 2.4.4) names the range. calamine
//! also reads only the first token of a defined name (OFFSET(Data!$A$1,…) as Data!$A$1), so the
//! length of each name's formula is read here too (Lbl, 2.4.150), and whether it reads several
//! sheets, of which calamine names the first (ExternSheet, 2.4.105).

use std::io::{Cursor, Read};

/// Rows and columns, first and last, zero-based and inclusive.
pub(crate) type ArrayRange = ((u32, u32), (u32, u32));

const BOUND_SHEET: u16 = 0x0085;
const BOF: u16 = 0x0809;
const EOF: u16 = 0x000A;
const ARRAY: u16 = 0x0221;
const FILE_PASS: u16 = 0x002F;
const LBL: u16 = 0x0018;
const EXTERN_SHEET: u16 = 0x0017;

/// One list per sheet, in the order the workbook lists them (BoundSheet8 records), which is
/// the order of calamine's `sheet_names`. Empty when the file cannot be read this way
/// (an encrypted or damaged workbook stream); calamine then reports on the file itself.
pub(crate) fn array_ranges(source: &[u8]) -> Vec<Vec<ArrayRange>> {
    workbook_stream(source)
        .map(|stream| ranges_in(&stream))
        .unwrap_or_default()
}

/// The bytes of each defined name's formula, in the order of calamine's `defined_names`; 0 for
/// one that reads a span of sheets (`Jan:Mar!$B$2`).
pub(crate) fn name_lengths(source: &[u8]) -> Vec<u16> {
    workbook_stream(source)
        .map(|stream| name_lengths_in(&stream))
        .unwrap_or_default()
}

fn name_lengths_in(stream: &[u8]) -> Vec<u16> {
    let globals = || records(stream, 0).take_while(|(kind, _)| *kind != EOF);
    // a count, then the workbook, first and last sheet of each entry
    let spans: Vec<bool> = globals()
        .filter(|(kind, _)| *kind == EXTERN_SHEET)
        .flat_map(|(_, data)| data.get(2..).unwrap_or_default().chunks_exact(6))
        .map(|entry| entry[2..4] != entry[4..6])
        .collect();
    globals()
        .filter(|(kind, data)| *kind == LBL && data.len() >= 6)
        .map(|(_, data)| {
            let length = u16::from_le_bytes([data[4], data[5]]);
            // the formula ends the record; its token is one byte, then the entry's number
            let entry = data
                .len()
                .checked_sub(length as usize)
                .and_then(|start| data.get(start + 1..start + 3))
                .map(|at| u16::from_le_bytes([at[0], at[1]]) as usize);
            let spanned = entry.is_some_and(|at| spans.get(at) == Some(&true));
            if spanned { 0 } else { length }
        })
        .collect()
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

/// For each of `positions` inside one of `ranges`, that range. One sweep down the rows:
/// a sheet can hold tens of thousands of each, so no position is tried against every
/// range. Array ranges never overlap in a file Excel wrote; in one that overlaps, a
/// position may be matched to none of them and keeps its formula.
pub(crate) fn covering(
    ranges: &[ArrayRange],
    positions: &[(u32, u32)],
) -> std::collections::HashMap<(u32, u32), ArrayRange> {
    use std::cmp::Reverse;
    use std::collections::{BTreeSet, BinaryHeap, HashMap};
    let mut by_top: Vec<usize> = (0..ranges.len()).collect();
    by_top.sort_unstable_by_key(|&index| ranges[index].0);
    let mut sorted = positions.to_vec();
    sorted.sort_unstable();
    let mut found = HashMap::new();
    // the ranges over the current row, by first column; the heap drops them past their last row
    let mut active: BTreeSet<(u32, usize)> = BTreeSet::new();
    let mut ending: BinaryHeap<Reverse<(u32, u32, usize)>> = BinaryHeap::new();
    let mut next = 0;
    for (row, column) in sorted {
        while let Some(&index) = by_top.get(next).filter(|&&index| ranges[index].0.0 <= row) {
            let ((_, left), (bottom, _)) = ranges[index];
            active.insert((left, index));
            ending.push(Reverse((bottom, left, index)));
            next += 1;
        }
        while let Some(&Reverse((_, left, index))) = ending.peek().filter(|e| e.0.0 < row) {
            active.remove(&(left, index));
            ending.pop();
        }
        if let Some(&(_, index)) = active.range(..=(column, usize::MAX)).next_back()
            && ranges[index].1.1 >= column
        {
            found.insert((row, column), ranges[index]);
        }
    }
    found
}

fn records(stream: &[u8], start: usize) -> impl Iterator<Item = (u16, &[u8])> {
    let mut at = start;
    std::iter::from_fn(move || {
        // a sheet's start comes from the file (lbPlyPos, up to u32::MAX): usize is 32 bits
        // in WebAssembly, so the sums are checked
        let body = at.checked_add(4)?;
        let header = stream.get(at..body)?;
        let kind = u16::from_le_bytes([header[0], header[1]]);
        let len = u16::from_le_bytes([header[2], header[3]]) as usize;
        let end = body.checked_add(len)?;
        let data = stream.get(body..end)?;
        at = end;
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

#[cfg(test)]
mod tests {
    use super::*;

    fn record(kind: u16, data: &[u8]) -> Vec<u8> {
        let mut bytes = kind.to_le_bytes().to_vec();
        bytes.extend((data.len() as u16).to_le_bytes());
        bytes.extend(data);
        bytes
    }

    #[test]
    fn a_sheet_starting_past_the_stream_or_at_the_end_of_the_address_space_has_no_ranges() {
        for start in [u32::MAX, u32::MAX - 3, 1_000] {
            let mut sheet = start.to_le_bytes().to_vec();
            sheet.extend([0, 0, 1, b'S']);
            let stream = [record(BOUND_SHEET, &sheet), record(EOF, &[])].concat();
            assert_eq!(ranges_in(&stream), vec![Vec::new()]);
            assert_eq!(records(&stream, usize::MAX - 2).count(), 0);
        }
    }

    #[test]
    fn covering_matches_each_position_to_the_range_over_it() {
        // one range above another, narrower one; a range ended before a wider one starts
        let ranges = [((0, 3), (2, 5)), ((5, 0), (8, 9)), ((10, 2), (10, 2))];
        let positions = [
            (1, 4),
            (1, 6),
            (4, 4),
            (6, 4),
            (6, 0),
            (9, 0),
            (10, 2),
            (10, 3),
        ];
        let found = covering(&ranges, &positions);
        let mut matched: Vec<_> = found.into_iter().collect();
        matched.sort_unstable();
        assert_eq!(
            matched,
            vec![
                ((1, 4), ranges[0]),
                ((6, 0), ranges[1]),
                ((6, 4), ranges[1]),
                ((10, 2), ranges[2]),
            ]
        );
    }

    #[test]
    fn covering_matches_twenty_thousand_ranges_and_sixty_thousand_formulas() {
        let ranges: Vec<ArrayRange> = (0..20_000).map(|row| ((row, 0), (row, 2))).collect();
        let positions: Vec<(u32, u32)> = (0..20_000)
            .flat_map(|row| [(row, 0), (row, 1), (row, 3)])
            .collect();
        let found = covering(&ranges, &positions);
        assert_eq!(found.len(), 40_000);
        assert_eq!(found[&(19_999, 1)], ((19_999, 0), (19_999, 2)));
    }

    #[test]
    fn reads_the_length_of_each_name_of_the_workbook() {
        let mut stream = record(LBL, &[0, 0, 0, 4, 7, 0, 0, 0]);
        stream.extend(record(BOUND_SHEET, &[0; 8]));
        stream.extend(record(LBL, &[0, 0, 0, 4, 29, 0, 0, 0]));
        stream.extend(record(EOF, &[]));
        stream.extend(record(LBL, &[0, 0, 0, 4, 11, 0, 0, 0]));
        assert_eq!(name_lengths_in(&stream), [7, 29]);
    }

    #[test]
    fn a_name_over_several_sheets_has_no_length() {
        let name = |entry: u8| {
            let mut data = vec![0, 0, 0, 1, 7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, b'Q'];
            data.extend([0x3A, entry, 0, 1, 0, 1, 0]);
            record(LBL, &data)
        };
        let sheets = [2, 0, 0, 0, 0, 0, 2, 0, 0, 0, 1, 0, 1, 0];
        let stream = [
            record(EXTERN_SHEET, &sheets),
            name(0),
            name(1),
            record(EOF, &[]),
        ]
        .concat();
        assert_eq!(name_lengths_in(&stream), [0, 7]);
    }

    #[test]
    fn reads_an_array_record_of_the_sheet_and_not_of_an_embedded_chart() {
        let array = |rows: [u16; 2], columns: [u8; 2]| {
            let mut data = [rows[0].to_le_bytes(), rows[1].to_le_bytes()].concat();
            data.extend(columns);
            record(ARRAY, &data)
        };
        // BoundSheet8 (4 + 8 bytes) and EOF (4)
        let globals_len = 12 + 4;
        let mut sheet = (globals_len as u32).to_le_bytes().to_vec();
        sheet.extend([0, 0, 1, b'S']);
        let stream = [
            record(BOUND_SHEET, &sheet),
            record(EOF, &[]),
            record(BOF, &[]),
            array([4, 6], [1, 1]),
            record(BOF, &[]),
            array([0, 9], [0, 9]),
            record(EOF, &[]),
            record(EOF, &[]),
        ]
        .concat();
        assert_eq!(ranges_in(&stream), vec![vec![((4, 1), (6, 1))]]);
    }
}
