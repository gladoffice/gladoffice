// SPDX-License-Identifier: Apache-2.0
//! Bounded worksheet projections and byte-range replacement streams.
use crate::{SidecarError, browser::MAX_ENTRY_BYTES};
use quick_xml::{Reader, Writer, events::Event};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeSet, HashSet};
use std::io::{BufRead, BufReader, Read, Write};

#[derive(Debug, Serialize)]
pub struct XmlSlice {
    pub start: u64,
    pub end: u64,
    pub xml: String,
}
#[derive(Debug, Serialize)]
pub struct RowSlice {
    pub row: u32,
    pub start: u64,
    pub end: u64,
    pub xml: String,
}
#[derive(Debug, Serialize)]
pub struct SheetRows {
    pub prefix: XmlSlice,
    pub suffix: XmlSlice,
    pub rows: Vec<RowSlice>,
    pub dimension: String,
}
#[derive(Debug, Deserialize)]
pub struct BytePatch {
    pub start: u64,
    pub end: u64,
    pub bytes: Vec<u8>,
}
#[derive(Debug, Deserialize)]
pub struct PartPatch {
    pub name: String,
    pub patches: Vec<BytePatch>,
}

fn invalid(message: &str) -> SidecarError {
    SidecarError::Workbook(message.into())
}

/// Caps each XML event before quick-xml extends its event buffer. Reset between
/// events, not between physical reads: a huge text node is still one allocation.
pub(crate) struct EventBudget<R> {
    inner: R,
    left: usize,
}
impl<R> EventBudget<R> {
    pub fn new(inner: R) -> Self {
        Self {
            inner,
            left: MAX_ENTRY_BYTES as usize,
        }
    }
    pub fn reset(&mut self) {
        self.left = MAX_ENTRY_BYTES as usize;
    }
}
impl<R: BufRead> Read for EventBudget<R> {
    fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
        let source = self.fill_buf()?;
        let length = out.len().min(source.len());
        out[..length].copy_from_slice(&source[..length]);
        self.consume(length);
        Ok(length)
    }
}
impl<R: BufRead> BufRead for EventBudget<R> {
    fn fill_buf(&mut self) -> std::io::Result<&[u8]> {
        if self.left == 0 {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "An XML token exceeds the browser's 64 MiB allocation limit.",
            ));
        }
        let bytes = self.inner.fill_buf()?;
        Ok(&bytes[..bytes.len().min(self.left)])
    }
    fn consume(&mut self, count: usize) {
        self.left -= count;
        self.inner.consume(count);
    }
}

/// A materialized XML fragment has the same limit as read_entries. Checking on
/// Write keeps both the row scratch buffer and the returned projection bounded.
struct Fragment(Vec<u8>);
impl Write for Fragment {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        if self.0.len().saturating_add(bytes.len()) > MAX_ENTRY_BYTES as usize {
            return Err(std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "The selected worksheet rows exceed the 64 MiB allocation limit. Save fewer edits at a time.",
            ));
        }
        self.0.extend_from_slice(bytes);
        Ok(bytes.len())
    }
    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}
fn xml(bytes: &[u8]) -> Result<String, SidecarError> {
    String::from_utf8(bytes.to_vec()).map_err(|_| invalid("Worksheet XML is not UTF-8."))
}

/// Rows use one-based worksheet coordinates. Missing rows get an empty insertion
/// span before the next row. Shared-formula rows also travel to the planner, which
/// must materialize followers when an edited cell replaces their master; an `exact`
/// read (the formula-value pass, which reads the sheet in bands) leaves them out.
pub(crate) fn select_rows(
    entry: impl Read,
    requested: &[u32],
    exact: bool,
) -> Result<SheetRows, SidecarError> {
    let mut pending: BTreeSet<u32> = requested.iter().copied().collect();
    if pending.iter().any(|row| *row == 0 || *row > 1_048_576) {
        return Err(invalid("Worksheet row is outside Excel's grid."));
    }
    let wanted: HashSet<u32> = pending.iter().copied().collect();
    let mut reader =
        Reader::from_reader(EventBudget::new(BufReader::with_capacity(64 * 1024, entry)));
    let mut buffer = Vec::new();
    let mut fragment = Writer::new(Fragment(Vec::new()));
    let mut rows = Vec::new();
    let mut prefix = None;
    let mut suffix_start = None;
    let mut in_data = false;
    let mut in_row = false;
    let mut row: u32 = 0;
    let mut row_start = 0;
    let mut max_row = 1;
    let mut max_column = 0;
    let mut next_column = 0;
    let mut shared = false;
    let mut has_dimension = false;
    let mut total = 0usize;
    loop {
        reader.get_mut().reset();
        let start = reader.buffer_position();
        let event = reader.read_event_into(&mut buffer)?;
        let local_name = match &event {
            Event::Start(tag) | Event::Empty(tag) => Some(tag.local_name()),
            Event::End(tag) => Some(tag.local_name()),
            _ => None,
        };
        let name = local_name.as_ref().map(|name| name.as_ref()).unwrap_or(b"");
        let end = reader.buffer_position();
        if let Event::Start(_) | Event::Empty(_) = &event {
            if !in_data && name == b"dimension" {
                has_dimension = true;
            }
        }
        if in_row && (!has_dimension || wanted.is_empty()) {
            if let Event::Start(tag) | Event::Empty(tag) = &event {
                if name == b"c" {
                    let address = tag
                        .try_get_attribute("r")
                        .map_err(|e| invalid(&e.to_string()))?
                        .and_then(|a| {
                            crate::parse_address(std::str::from_utf8(&a.value).ok()?).ok()
                        })
                        .unwrap_or((row.saturating_sub(1) as usize, next_column));
                    let (cell_row, column) = address;
                    max_row = max_row.max(cell_row as u32 + 1);
                    next_column = column + 1;
                    max_column = max_column.max(column);
                }
            }
        }
        match &event {
            Event::Start(tag) if name == b"sheetData" => {
                fragment.write_event(event.borrow())?;
                let bytes = &mut fragment.get_mut().0;
                total += bytes.len();
                prefix = Some(XmlSlice {
                    start: 0,
                    end,
                    xml: xml(bytes)?,
                });
                bytes.clear();
                in_data = true;
            }
            Event::Start(tag) | Event::Empty(tag) if in_data && name == b"row" => {
                row = tag
                    .try_get_attribute("r")
                    .map_err(|e| invalid(&e.to_string()))?
                    .and_then(|a| std::str::from_utf8(&a.value).ok()?.parse().ok())
                    .unwrap_or(row + 1);
                while let Some(next) = pending.first().copied().filter(|next| *next < row) {
                    pending.remove(&next);
                    rows.push(RowSlice {
                        row: next,
                        start,
                        end: start,
                        xml: String::new(),
                    });
                }
                pending.remove(&row);
                row_start = start;
                max_row = max_row.max(row);
                next_column = 0;
                in_row = true;
                shared = false;
                fragment.get_mut().0.clear();
                // The projection omits preceding rows, so implicit row addresses
                // must become explicit before the existing planner reads them.
                if !wanted.is_empty() {
                    let mut tag = tag.clone().into_owned();
                    if tag
                        .try_get_attribute("r")
                        .map_err(|e| invalid(&e.to_string()))?
                        .is_none()
                    {
                        tag.push_attribute(("r", row.to_string().as_str()));
                    }
                    fragment.write_event(if matches!(event, Event::Empty(_)) {
                        Event::Empty(tag)
                    } else {
                        Event::Start(tag)
                    })?;
                }
            }
            Event::End(tag) if in_data && name == b"sheetData" => {
                for next in &pending {
                    rows.push(RowSlice {
                        row: *next,
                        start,
                        end: start,
                        xml: String::new(),
                    });
                }
                pending.clear();
                in_data = false;
                suffix_start = Some(start);
                fragment.get_mut().0.clear();
                fragment.write_event(event.borrow())?;
            }
            Event::Eof => break,
            _ => {
                if in_row {
                    if let Event::Start(tag) | Event::Empty(tag) = &event {
                        if name == b"f"
                            && tag
                                .try_get_attribute("t")
                                .map_err(|e| invalid(&e.to_string()))?
                                .is_some_and(|a| a.value.as_ref() == b"shared")
                        {
                            shared = true;
                        }
                    }
                }
                if !in_data || (in_row && !wanted.is_empty()) {
                    fragment.write_event(event.borrow())?;
                }
            }
        }
        let row_end = in_row
            && match &event {
                Event::End(_) => name == b"row",
                Event::Empty(_) => name == b"row",
                _ => false,
            };
        if row_end {
            if wanted.contains(&row) || (shared && !exact && !wanted.is_empty()) {
                let bytes = &fragment.get_ref().0;
                total = total.saturating_add(bytes.len());
                if total > MAX_ENTRY_BYTES as usize {
                    return Err(invalid(
                        "The selected worksheet rows exceed the 64 MiB allocation limit. Save fewer edits at a time.",
                    ));
                }
                rows.push(RowSlice {
                    row,
                    start: row_start,
                    end,
                    xml: xml(bytes)?,
                });
            }
            fragment.get_mut().0.clear();
            in_row = false;
        }
        buffer.clear();
    }
    let prefix = prefix.ok_or_else(|| invalid("Worksheet has no sheetData element."))?;
    let start =
        suffix_start.ok_or_else(|| invalid("Worksheet has no closing sheetData element."))?;
    total = total.saturating_add(fragment.get_ref().0.len());
    if total > MAX_ENTRY_BYTES as usize {
        return Err(invalid(
            "Worksheet metadata exceeds the 64 MiB allocation limit.",
        ));
    }
    let mut column = max_column + 1;
    let mut letters = Vec::new();
    while column > 0 {
        letters.push(b'A' + ((column - 1) % 26) as u8);
        column = (column - 1) / 26;
    }
    letters.reverse();
    let dimension = format!("A1:{}{}", String::from_utf8(letters).unwrap(), max_row);
    Ok(SheetRows {
        dimension,
        prefix,
        suffix: XmlSlice {
            start,
            end: reader.buffer_position(),
            xml: xml(&fragment.get_ref().0)?,
        },
        rows,
    })
}

pub(crate) fn patched_size(declared: u64, patches: &[BytePatch]) -> Result<u64, SidecarError> {
    let mut last = 0;
    let mut size = declared;
    for patch in patches {
        if patch.start < last || patch.end < patch.start || patch.end > declared {
            return Err(invalid(
                "Worksheet byte patches overlap or exceed the source part.",
            ));
        }
        if patch.bytes.len() as u64 > MAX_ENTRY_BYTES {
            return Err(invalid(
                "An edited fragment exceeds the 64 MiB allocation limit.",
            ));
        }
        size = size
            .checked_sub(patch.end - patch.start)
            .and_then(|s| s.checked_add(patch.bytes.len() as u64))
            .ok_or_else(|| invalid("Invalid edited worksheet size."))?;
        last = patch.end;
    }
    Ok(size)
}

pub(crate) fn copy_patched(
    mut entry: impl Read,
    declared: u64,
    patches: &[BytePatch],
    out: &mut impl Write,
) -> Result<(), SidecarError> {
    patched_size(declared, patches)?;
    let mut at = 0;
    for patch in patches {
        copy_exact(&mut entry, patch.start - at, out)?;
        copy_exact(&mut entry, patch.end - patch.start, &mut std::io::sink())?;
        out.write_all(&patch.bytes)?;
        at = patch.end;
    }
    copy_exact(&mut entry, declared - at, out)?;
    let mut extra = [0];
    if entry.read(&mut extra)? != 0 {
        return Err(invalid("ZIP entry inflates past the size it declares."));
    }
    Ok(())
}
fn copy_exact(
    entry: &mut impl Read,
    length: u64,
    out: &mut impl Write,
) -> Result<(), SidecarError> {
    let copied = std::io::copy(&mut entry.take(length), out)?;
    if copied != length {
        return Err(invalid("ZIP entry is shorter than the size it declares."));
    }
    Ok(())
}

/// Large XML parts may be streamed, but no individual parser event may request
/// an unsafe buffer. The archive gate runs this before any workbook parser.
pub(crate) fn validate_xml_stream(entry: impl Read) -> Result<(), SidecarError> {
    let mut reader =
        Reader::from_reader(EventBudget::new(BufReader::with_capacity(64 * 1024, entry)));
    let mut buffer = Vec::new();
    loop {
        reader.get_mut().reset();
        if matches!(reader.read_event_into(&mut buffer)?, Event::Eof) {
            return Ok(());
        }
        buffer.clear();
    }
}
