// SPDX-License-Identifier: Apache-2.0
//! The rows a sheet with `zeroHeight` hides by having no `<row>` for them, which no range read
//! can report (spreadsheet.md, Hidden rows without an element). Runs, as they reach the sheet's
//! last row.
use serde::Serialize;

use crate::workbook::SHEET_MAX_ROWS;
use crate::RANGE_WAIT_MAX_LAG_ROWS;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RowRun {
    pub start_row: usize,
    pub end_row: usize,
}

#[derive(Default)]
pub(crate) struct HiddenRows {
    pub(crate) zero_height: bool,
    next_row: usize,
    runs: Vec<RowRun>,
}

impl HiddenRows {
    /// The file has a `<row>` for `row`.
    pub(crate) fn seen(&mut self, row: usize) {
        if self.zero_height && row > self.next_row {
            self.runs.push(RowRun {
                start_row: self.next_row,
                end_row: row - 1,
            });
        }
        self.next_row = self.next_row.max(row + 1);
    }

    pub(crate) fn finish(mut self) -> Vec<RowRun> {
        self.seen(SHEET_MAX_ROWS);
        self.runs
    }
}

// The envelope scan already inflates the cells. Only the block crossing the grid
// limit needs a second look for rows before a final LibreOffice height marker.
#[derive(Default)]
pub(crate) struct RowExtent {
    pub(crate) count: usize,
    pub(crate) grid: usize,
    partial: Vec<u8>,
}

impl RowExtent {
    fn record(&mut self, row: usize, implicit: usize) {
        self.count = self.count.max(row + implicit);
        if row <= RANGE_WAIT_MAX_LAG_ROWS {
            self.grid = (row + implicit).min(RANGE_WAIT_MAX_LAG_ROWS);
        }
    }

    pub(crate) fn scan(&mut self, block: &[u8], overlap: usize) {
        if !self.partial.is_empty() {
            let rest = &block[overlap..];
            let Some(end) = memchr::memchr(b'>', rest) else {
                self.partial.extend_from_slice(rest);
                return;
            };
            self.partial.extend_from_slice(&rest[..=end]);
            self.record(row_number(&self.partial).unwrap_or(self.count + 1), 0);
            self.partial.clear();
        }
        // Keep three bytes of overlap for a split "<row".
        let data = &block[overlap.saturating_sub(3)..];
        let previous = self.count;
        let mut implicit = 0;
        for start in memchr::memmem::rfind_iter(data, b"<row") {
            let tag = &data[start..];
            if !tag.contains(&b'>') {
                self.partial.extend_from_slice(tag);
            } else if let Some(row) = row_number(tag) {
                self.record(row, implicit);
                if previous >= RANGE_WAIT_MAX_LAG_ROWS || row <= RANGE_WAIT_MAX_LAG_ROWS {
                    return;
                }
                implicit = 0;
            } else {
                implicit += 1;
            }
        }
        self.record(previous, implicit);
    }
}

fn row_number(tag: &[u8]) -> Option<usize> {
    use quick_xml::events::Event;
    let mut reader = quick_xml::Reader::from_reader(tag);
    let (Event::Start(row) | Event::Empty(row)) = reader.read_event().ok()? else {
        return None;
    };
    crate::attribute_value(&reader, &row, "r")
        .ok()??
        .parse()
        .ok()
}

pub(crate) fn read_rows(
    reader: &mut quick_xml::Reader<impl std::io::BufRead>,
) -> Result<RowExtent, crate::SidecarError> {
    let mut rows = RowExtent::default();
    use quick_xml::events::Event;
    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf)? {
            Event::Start(row) | Event::Empty(row) if row.local_name().as_ref() == "row" => {
                let row = crate::attribute_value(reader, &row, "r")?
                    .and_then(|r| r.parse().ok())
                    .unwrap_or(rows.count + 1);
                rows.record(row, 0);
            }
            Event::End(end) if end.local_name().as_ref() == "sheetData" => return Ok(rows),
            Event::Eof => return Ok(rows),
            _ => {}
        }
        buf.clear();
    }
}
