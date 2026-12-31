// SPDX-License-Identifier: Apache-2.0
//! What the defined names of an .xls stand for. calamine 0.39 reads the first token of a name's
//! formula only (OFFSET(Data!$A$1,\u2026) as Data!$A$1), but the whole formula of a cell, and both are
//! written in the same tokens (MS-XLS 2.5.198). So it is given a small workbook in which each
//! name's formula stands in a cell, and what it makes of the cells is the text of the names.
use std::io::{Cursor, Write};

use calamine::{Reader, Xls};

use super::convert_formula::xls_name_formula;
use super::xls_arrays::{BOF, BOUND_SHEET, EOF, EXTERN_SHEET, FILE_PASS, LBL, records};

const CODE_PAGE: u16 = 0x0042;
const SUP_BOOK: u16 = 0x01AE;
const FORMULA: u16 = 0x0006;
const BIFF8: [u8; 2] = [0x00, 0x06];
/// A sheet that no workbook has: calamine then writes #REF.
const NO_SHEET: [u8; 2] = [0xFF, 0x7F];

/// The formula of each name, in the order of calamine's `defined_names`; None for one that has no
/// certain text in an .xlsx.
pub(crate) fn name_formulas(stream: &[u8]) -> Vec<Option<String>> {
    formulas_in(stream).unwrap_or_default()
}

fn formulas_in(stream: &[u8]) -> Option<Vec<Option<String>>> {
    let (workbook, count) = names_as_cells(stream)?;
    let mut file = cfb::CompoundFile::create(Cursor::new(Vec::new())).ok()?;
    file.create_stream("Workbook")
        .and_then(|mut stream| stream.write_all(&workbook))
        .ok()?;
    file.flush().ok()?;
    let mut book = Xls::new(Cursor::new(file.into_inner().into_inner())).ok()?;
    let sheet = book.sheet_names().first()?.clone();
    let cells = book.worksheet_formula(&sheet).ok()?;
    let texts = (0..count).map(|index| cells.get_value(cell_of(index)));
    Some(texts.map(|text| xls_name_formula(text?)).collect())
}

fn cell_of(index: usize) -> (u32, u32) {
    ((index % 0x1_0000) as u32, (index / 0x1_0000) as u32)
}

/// The workbook stream of the names, and how many there are.
fn names_as_cells(stream: &[u8]) -> Option<(Vec<u8>, usize)> {
    let globals: Vec<(u16, &[u8])> = records(stream, 0)
        .take_while(|(kind, _)| *kind != EOF)
        .collect();
    let begin = globals.first().filter(|(kind, _)| *kind == BOF)?.1;
    if begin.get(..2)? != BIFF8 || globals.iter().any(|(kind, _)| *kind == FILE_PASS) {
        return None;
    }
    // the workbook itself among those that its formulas name
    let own: Vec<bool> = globals
        .iter()
        .filter(|(kind, _)| *kind == SUP_BOOK)
        .map(|(_, data)| data.len() == 4 && data[2..] == [0x01, 0x04])
        .collect();
    let mut out = Vec::new();
    let mut sheets = Vec::new();
    let mut names = Vec::new();
    for (kind, data) in globals {
        match kind {
            BOF | CODE_PAGE => push(&mut out, kind, data),
            BOUND_SHEET if data.len() >= 4 => {
                sheets.push(out.len() + 4);
                push(&mut out, kind, data);
            }
            EXTERN_SHEET if data.len() >= 2 => {
                let mut data = data.to_vec();
                // a workbook, then its first and last sheet
                for entry in data[2..].chunks_exact_mut(6) {
                    let book = u16::from_le_bytes([entry[0], entry[1]]) as usize;
                    if own.get(book) != Some(&true) || entry[2..4] != entry[4..6] {
                        entry[2..4].copy_from_slice(&NO_SHEET);
                    }
                }
                push(&mut out, kind, &data);
            }
            LBL => {
                names.push(tokens_of(data).unwrap_or_default());
                push(&mut out, kind, data);
            }
            _ => {}
        }
    }
    push(&mut out, EOF, &[]);
    let first = out.len() as u32;
    push(&mut out, BOF, begin);
    for (index, tokens) in names.iter().enumerate() {
        let (row, column) = cell_of(index);
        // the cell, its format, its value, flags and a cache
        let mut data = [row as u16, column as u16].map(u16::to_le_bytes).concat();
        data.resize(20, 0);
        data.extend((tokens.len() as u16).to_le_bytes());
        data.extend(*tokens);
        push(&mut out, FORMULA, &data);
    }
    let end = out.len() as u32;
    push(&mut out, EOF, &[]);
    for (index, at) in sheets.into_iter().enumerate() {
        let start = if index == 0 { first } else { end };
        out[at..at + 4].copy_from_slice(&start.to_le_bytes());
    }
    Some((out, names.len()))
}

/// The tokens of a name's formula (Lbl, 2.4.150).
fn tokens_of(data: &[u8]) -> Option<&[u8]> {
    let characters = *data.get(3)? as usize;
    let length = u16::from_le_bytes([*data.get(4)?, *data.get(5)?]) as usize;
    let wide = data.get(14)? & 1 == 1;
    let start = 15 + if wide { 2 * characters } else { characters };
    let tokens = data.get(start..start + length)?;
    // several ranges stand behind a token with their length (PtgMemFunc, PtgMemArea), which
    // says nothing more and which calamine does not know. Brackets around the ranges, or a
    // function that takes them, come after that length
    let ahead = match tokens.first()? {
        0x29 | 0x49 | 0x69 => 3,
        0x26 | 0x46 | 0x66 => 7,
        _ => return Some(tokens),
    };
    let ranges = tokens.get(ahead..)?;
    let told = u16::from_le_bytes([tokens[ahead - 2], tokens[ahead - 1]]);
    (told as usize <= ranges.len()).then_some(ranges)
}

fn push(out: &mut Vec<u8>, kind: u16, data: &[u8]) {
    out.extend(kind.to_le_bytes());
    out.extend((data.len() as u16).to_le_bytes());
    out.extend(data);
}

#[cfg(test)]
mod tests {
    use super::*;

    fn workbook(sheets: &[&str], books: &[&[u8]], entries: &[[u8; 6]], names: &[&[u8]]) -> Vec<u8> {
        let mut out = Vec::new();
        let mut begin = vec![0; 16];
        begin[1] = 0x06;
        push(&mut out, BOF, &begin);
        for sheet in sheets {
            let head = [0, 0, 0, 0, 0, 0, sheet.len() as u8, 0];
            push(
                &mut out,
                BOUND_SHEET,
                &[&head[..], sheet.as_bytes()].concat(),
            );
        }
        for book in books {
            push(&mut out, SUP_BOOK, book);
        }
        let count = (entries.len() as u16).to_le_bytes();
        push(
            &mut out,
            EXTERN_SHEET,
            &[&count[..], &entries.concat()].concat(),
        );
        for tokens in names {
            let mut data = vec![0; 15];
            (data[3], data[4]) = (1, tokens.len() as u8);
            push(&mut out, LBL, &[&data[..], b"N", tokens].concat());
        }
        push(&mut out, EOF, &[]);
        out
    }

    #[test]
    fn a_name_is_read_whole_or_not_at_all() {
        const OWN: &[u8] = &[2, 0, 0x01, 0x04];
        let stream = workbook(
            &["One", "Two"],
            &[OWN, &[1, 0, 1, 0, 0, b'x']],
            &[[0, 0, 1, 0, 1, 0], [0, 0, 0, 0, 1, 0], [1, 0, 0, 0, 0, 0]],
            &[
                // Two!$B$1, a span of sheets, another workbook, and one token of a cell beside
                &[0x3A, 0, 0, 0, 0, 1, 0],
                &[0x3A, 1, 0, 0, 0, 1, 0],
                &[0x3A, 2, 0, 0, 0, 1, 0],
                &[0x3A, 0, 0, 0, 0, 1, 0xC0],
                // 12*Two!$B$1, an array constant, EVALUATE("1"), nothing
                &[0x1E, 12, 0, 0x3A, 0, 0, 0, 0, 1, 0, 0x05],
                &[0x60, 0, 0, 0, 0, 0, 0, 0],
                &[0x17, 1, 0, b'1', 0x41, 1, 1],
                &[],
            ],
        );
        let expected = [Some("Two!$B$1"), None, None, None, Some("12*Two!$B$1")];
        let mut found = name_formulas(&stream);
        assert_eq!(found.split_off(5), [None, None, None]);
        assert_eq!(found, expected.map(|text| text.map(str::to_string)));
    }
}
