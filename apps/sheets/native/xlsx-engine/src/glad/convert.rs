// SPDX-License-Identifier: Apache-2.0
//! Workbooks of other formats made into an .xlsx, from bytes to bytes. An .xls, an .ods and an
//! XML spreadsheet go through upstream's converter (`convert.rs`), which calls back here for
//! the readers and the formulas. An .xlsx or .xlsb is read cell by cell here: calamine's ranges
//! are dense rectangles, so two populated cells far apart (A1 and XFD1048576) would ask for
//! billions of slots.
use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::io::{BufReader, Cursor, Read, Write};
use std::path::Path;
use std::sync::Arc;

use calamine::{Data, Ods, Range, Reader, Sheet, SheetVisible, Sheets, Xls, Xlsb, Xlsx};
use quick_xml::events::Event;
use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

use super::convert_formula::{FormulaSource, excel_formula};
use super::converted_names::ConvertedNames;
use super::csv_import::escape_cell_text;
use super::memory_files::{self as fs, File};
use super::xls_arrays::{self, ArrayRange};
use super::xls_names;
use super::xlsb_formats::XlsbFormats;
use crate::SidecarError;
use crate::convert::{cell_xml, convert_to_xlsx};
use crate::xlsx_package::{
    STYLES_XML, SheetSpec, cell_reference, worksheet_document, write_package,
};
use crate::xml_util::decode_xlsx_escapes;

const OLE2: [u8; 8] = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];

type Position = (u32, u32);
type Workbook = Sheets<BufReader<File>>;

pub fn convert_to_xlsx_bytes(source: &[u8]) -> Result<Vec<u8>, SidecarError> {
    if source.len() > super::browser::MAX_WORKBOOK_BYTES {
        return Err(SidecarError::Workbook(
            "Legacy workbook exceeds the browser input limit".into(),
        ));
    }
    let legacy = source.starts_with(&OLE2);
    let mut by_cell = false;
    // a ZIP reader accepts bytes before the archive, so the gate does not depend on the first
    // bytes: every ZIP passes a fresh open's directory checks before a reader takes a part of it
    if !legacy && let Ok(zip) = ZipArchive::new(Cursor::new(source)) {
        super::browser::check_office_zip(source)?;
        by_cell = ["xl/workbook.bin", "xl/workbook.xml"]
            .iter()
            .any(|part| zip.index_for_name(part).is_some());
    }
    // upstream looks at the ending to find a BIFF8 file with a wrong code page
    let from = fs::store(if legacy { "book.xls" } else { "book" }, source.into());
    let to = from.with_file_name("converted.xlsx");
    let converted = if by_cell {
        convert_by_cell(&from, &to)
    } else {
        convert_to_xlsx(&from, &to).map(drop)
    }
    .and_then(|()| Ok(fs::read(&to)?));
    fs::forget(&from);
    fs::forget(&to);
    converted
}

/// Opens `source` with the reader for the format its content shows, so a damaged file
/// reports that reader's error; calamine's auto-detection tries each reader in turn and
/// reports only "Cannot detect file format".
pub(crate) fn open_by_content(source: &Path) -> Result<Workbook, calamine::Error> {
    let file = || File::open(source).map(BufReader::new);
    let mut magic = Vec::new();
    file()?.take(8).read_to_end(&mut magic)?;
    if magic == OLE2 {
        return Ok(Sheets::Xls(Xls::new(file()?)?));
    }
    if let Ok(mut zip) = ZipArchive::new(file()?) {
        if zip.index_for_name("xl/workbook.bin").is_some() {
            return Ok(Sheets::Xlsb(Xlsb::new(file()?)?));
        }
        if zip.index_for_name("xl/workbook.xml").is_some() {
            return Ok(Sheets::Xlsx(Xlsx::new(file()?)?));
        }
        let mut mimetype = Vec::new();
        if let Ok(entry) = zip.by_name("mimetype") {
            let _ = entry.take(64).read_to_end(&mut mimetype);
        }
        if zip.index_for_name("content.xml").is_some()
            || mimetype.starts_with(b"application/vnd.oasis.opendocument.spreadsheet")
        {
            let readable = match without_layout_whitespace(&mut zip) {
                Some(bytes) => BufReader::new(File::from(Arc::<[u8]>::from(bytes))),
                None => file()?,
            };
            return Ok(Sheets::Ods(Ods::new(readable)?));
        }
        return Ok(Sheets::Xlsx(Xlsx::new(file()?)?));
    }
    Err(calamine::Error::Msg("Cannot detect file format"))
}

/// Two sheets of one name (Excel compares names without case): a damaged workbook whose
/// sheets cannot be told apart, so a populated sheet never converts blank.
pub(crate) fn check_sheet_names(names: &[String]) -> Result<(), SidecarError> {
    let mut seen = HashSet::new();
    match names.iter().find(|name| !seen.insert(name.to_lowercase())) {
        Some(name) => Err(SidecarError::Workbook(format!(
            "The workbook has two sheets named {name}."
        ))),
        None => Ok(()),
    }
}

/// The `<f>` elements of a workbook's cells. A formula with no faithful Excel form is left
/// out: the cell keeps its value.
pub(crate) struct FormulaElements {
    source: FormulaSource,
    /// Each sheet's array-formula ranges (an .xls file's only; `xls_arrays.rs`).
    arrays: Vec<Vec<ArrayRange>>,
    pub(crate) names: ConvertedNames,
}

impl FormulaElements {
    pub(crate) fn of(workbook: &Workbook, source: &Path) -> Self {
        let (kind, (arrays, xls_names)) = match workbook {
            Sheets::Ods(_) => (FormulaSource::Ods, Default::default()),
            Sheets::Xls(_) => (
                FormulaSource::Xls,
                fs::read(source)
                    .ok()
                    .and_then(|file| xls_arrays::workbook_stream(&file))
                    .map_or_else(Default::default, |stream| {
                        (
                            xls_arrays::array_ranges(&stream),
                            xls_names::name_formulas(&stream),
                        )
                    }),
            ),
            Sheets::Xlsb(_) => (FormulaSource::Xlsb, Default::default()),
            _ => (FormulaSource::Excel, Default::default()),
        };
        Self {
            source: kind,
            arrays,
            names: ConvertedNames::of(kind, workbook.defined_names(), &xls_names),
        }
    }

    pub(crate) fn of_range(
        &self,
        sheet: usize,
        formulas: Option<Range<String>>,
    ) -> HashMap<Position, String> {
        let Some(range) = formulas else {
            return HashMap::new();
        };
        let (row0, column0) = range.start().unwrap_or((0, 0));
        let cells = range
            .used_cells()
            .map(|(row, column, text)| ((row0 + row as u32, column0 + column as u32), text.clone()))
            .collect();
        self.of_cells(sheet, cells)
    }

    /// An array formula stands in its first cell, over its range; the other cells of the range
    /// keep their stored values.
    fn of_cells(&self, sheet: usize, cells: Vec<(Position, String)>) -> HashMap<Position, String> {
        let ranges = self.arrays.get(sheet).map_or(&[][..], Vec::as_slice);
        let positions: Vec<Position> = cells.iter().map(|(position, _)| *position).collect();
        let covering = xls_arrays::covering(ranges, &positions);
        cells
            .into_iter()
            .filter(|(_, text)| !text.is_empty() && !self.names.is_lost_in(text))
            .filter_map(|(position, text)| {
                let array = match covering.get(&position) {
                    Some(&(first, last)) if first == position => format!(
                        r#" t="array" ref="{}:{}""#,
                        cell_reference(first.0, first.1),
                        cell_reference(last.0, last.1)
                    ),
                    Some(_) => return None,
                    None => String::new(),
                };
                let formula = escape_cell_text(&excel_formula(self.source, &text)?);
                Some((position, format!("<f{array}>{formula}</f>")))
            })
            .collect()
    }
}

/// The ods package again with whitespace-only text outside paragraphs dropped from
/// `content.xml`. calamine fails on such text (0.39: "Expecting 'table:named-expressions',
/// found Text" before a sheet's named ranges; 0.36 also between a row's cells), and
/// LibreOffice writes indented content.xml. Inside `text:p` and `text:h` whitespace is
/// text and stays. `None` leaves the package as it is (no or oversized content.xml,
/// XML calamine then reports on).
fn without_layout_whitespace(zip: &mut ZipArchive<BufReader<File>>) -> Option<Vec<u8>> {
    let content = {
        let mut entry = zip.by_name("content.xml").ok()?;
        let declared = entry.size();
        if declared > crate::browser::MAX_ENTRY_BYTES {
            return None;
        }
        let mut bytes = Vec::with_capacity(declared as usize);
        crate::xml_util::copy_entry_bounded(&mut entry, declared, declared, &mut bytes).ok()?;
        bytes
    };
    let mut reader = quick_xml::Reader::from_reader(content.as_slice());
    let config = reader.config_mut();
    config.trim_text(false);
    config.check_end_names = false;
    let mut writer = quick_xml::Writer::new(Vec::with_capacity(content.len()));
    let is_paragraph = |name: &str| matches!(name, "text:p" | "text:h");
    let mut paragraphs = 0_usize;
    loop {
        let event = reader.read_event().ok()?;
        match &event {
            Event::Eof => break,
            Event::Start(start) if is_paragraph(start.name().as_ref()) => paragraphs += 1,
            Event::End(end) if is_paragraph(end.name().as_ref()) => {
                paragraphs = paragraphs.saturating_sub(1)
            }
            Event::Text(text)
                if paragraphs == 0 && text.bytes().all(|byte| byte.is_ascii_whitespace()) =>
            {
                continue;
            }
            _ => {}
        }
        writer.write_event(event).ok()?;
    }
    let content = writer.into_inner();

    let mut out = ZipWriter::new(File::buffer(0));
    for index in 0..zip.len() {
        let entry = zip.by_index_raw(index).ok()?;
        if entry.name().ok()? == "content.xml" {
            drop(entry);
            out.start_file("content.xml", SimpleFileOptions::default())
                .ok()?;
            out.write_all(&content).ok()?;
        } else {
            out.raw_copy_file(entry).ok()?;
        }
    }
    Some(out.finish().ok()?.into_bytes())
}

fn convert_by_cell(source: &Path, target: &Path) -> Result<(), SidecarError> {
    let mut workbook = open_by_content(source)
        .map_err(|error| SidecarError::Workbook(format!("Unable to read workbook: {error}")))?;
    let names = workbook.sheet_names();
    if names.is_empty() {
        return Err(SidecarError::Workbook("The workbook has no sheets.".into()));
    }
    check_sheet_names(&names)?;
    let elements = FormulaElements::of(&workbook, source);
    let date1904 = matches!(&workbook, Sheets::Xlsb(book) if book.has_1904_epoch());
    let own_styles = styles_with_times();
    let mut formats = match &workbook {
        Sheets::Xlsb(_) => XlsbFormats::of(source, &own_styles, OWN_XFS),
        _ => None,
    };
    let mut sheet_xmls = Vec::with_capacity(names.len());
    for (index, name) in names.iter().enumerate() {
        let (cells, formulas) = sheet_cells(&mut workbook, name)
            .map_err(|error| SidecarError::Workbook(format!("Sheet {name}: {error}")))?;
        let formulas = elements.of_cells(index, formulas);
        sheet_xmls.push(match &mut formats {
            Some(formats) => worksheet_xml(&cells, formulas, formats.of_sheet(name)),
            None => worksheet_xml(&cells, formulas, |_| None),
        });
    }
    write_package(
        target,
        &sheet_specs(workbook.sheets_metadata()),
        &elements.names.xml,
        &sheet_xmls,
        &[],
        formats.as_ref().map_or(&own_styles, |it| &it.styles),
        date1904,
    )
}

/// The sheets of the copy; a hidden one stays hidden.
pub(crate) fn sheet_specs(sheets: &[Sheet]) -> Vec<SheetSpec> {
    sheets
        .iter()
        .map(|sheet| SheetSpec {
            name: sheet.name.clone(),
            state: match sheet.visible {
                SheetVisible::Visible => None,
                SheetVisible::Hidden => Some("hidden"),
                SheetVisible::VeryHidden => Some("veryHidden"),
            },
        })
        .collect()
}

/// A sheet's cells that hold a value, and its formulas.
type SheetCells = (Vec<(Position, Data)>, Vec<(Position, String)>);

fn sheet_cells(workbook: &mut Workbook, name: &str) -> Result<SheetCells, String> {
    macro_rules! streamed {
        ($book:expr) => {{
            let mut values = Vec::new();
            let mut reader = $book
                .worksheet_cells_reader(name)
                .map_err(|e| e.to_string())?;
            while let Some(cell) = reader.next_cell().map_err(|e| e.to_string())? {
                let value: Data = cell.get_value().clone().into();
                if value != Data::Empty {
                    values.push((cell.get_position(), value));
                }
            }
            drop(reader);
            // formulas are optional: a sheet whose formulas cannot be read keeps its values
            let mut formulas = Vec::new();
            if let Ok(mut reader) = $book.worksheet_cells_reader(name) {
                while let Ok(Some(cell)) = reader.next_formula() {
                    formulas.push((cell.get_position(), cell.get_value().clone()));
                }
            }
            Ok((values, formulas))
        }};
    }
    // a sheet the workbook names a chart sheet has no cells; any other unreadable sheet stays an
    // error
    let chart = workbook
        .sheets_metadata()
        .iter()
        .any(|s| s.name == name && s.typ == calamine::SheetType::ChartSheet);
    if chart {
        return Ok((Vec::new(), Vec::new()));
    }
    match workbook {
        Sheets::Xlsx(book) => {
            let sheet: Result<SheetCells, String> = streamed!(book);
            // calamine decodes the escapes of an xlsx's text, not of its formulas
            sheet.map(|(values, mut formulas)| {
                for (_, formula) in &mut formulas {
                    if let Cow::Owned(decoded) = decode_xlsx_escapes(formula) {
                        *formula = decoded;
                    }
                }
                (values, formulas)
            })
        }
        Sheets::Xlsb(book) => streamed!(book),
        _ => Err("the sheet is of another format".into()),
    }
}

/// calamine tells a date from a duration, but not a time of day from either: a serial below one
/// is one, as Excel has no date there.
fn time_style(value: &Data) -> Option<u16> {
    match value {
        Data::DateTime(time) if time.is_duration() => Some(3),
        Data::DateTime(time) if (0.0..1.0).contains(&time.as_f64()) => Some(4),
        _ => None,
    }
}

/// The cell formats of `styles_with_times`.
const OWN_XFS: u16 = 5;

/// STYLES_XML with `h:mm:ss` as xf 4.
fn styles_with_times() -> String {
    STYLES_XML.replacen(r#"<cellXfs count="4">"#, r#"<cellXfs count="5">"#, 1).replacen(
        "</cellXfs>",
        r#"<xf numFmtId="21" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>"#,
        1,
    )
}

/// `format_of` is asked once for each cell, in their order.
fn worksheet_xml(
    cells: &[(Position, Data)],
    mut formulas: HashMap<Position, String>,
    mut format_of: impl FnMut(Position) -> Option<u16>,
) -> String {
    let mut written: Vec<(Position, String)> = Vec::with_capacity(cells.len());
    for (position, value) in cells {
        let formula = formulas.remove(position);
        let style = format_of(*position).or_else(|| time_style(value));
        written.extend(
            cell_xml(*position, value, formula.as_deref(), style)
                .map(|cell| (*position, cell)),
        );
    }
    // what is left stands in cells without a value
    written.extend(formulas.into_iter().filter_map(|(position, formula)| {
        Some((
            position,
            cell_xml(position, &Data::Empty, Some(&formula), None)?,
        ))
    }));
    written.sort_unstable_by_key(|(position, _)| *position);
    let mut body = String::new();
    for row in written.chunk_by(|(a, _), (b, _)| a.0 == b.0) {
        body.push_str(&format!(r#"<row r="{}">"#, row[0].0.0 + 1));
        body.extend(row.iter().map(|(_, cell)| cell.as_str()));
        body.push_str("</row>");
    }
    let dimension = match cells.first() {
        Some(&((row, column), _)) => {
            let (mut top, mut left, mut bottom, mut right) = (row, column, row, column);
            for &((row, column), _) in cells {
                (top, left) = (top.min(row), left.min(column));
                (bottom, right) = (bottom.max(row), right.max(column));
            }
            format!(
                "{}:{}",
                cell_reference(top, left),
                cell_reference(bottom, right),
            )
        }
        None => "A1:A1".into(),
    };
    worksheet_document(&dimension, "", &body, "")
}

#[cfg(test)]
#[path = "convert_tests.rs"]
mod tests;
