// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
//! Legacy-format import: reads an .xls (or anything calamine understands)
//! and writes a minimal .xlsx with values, formulas (in Excel syntax; convert_formula.rs),
//! and date and time number formats.
//! Styles beyond date formats are not carried over — the converted file is a
//! fresh workbook, not a byte-preserving edit.

use std::borrow::Cow;
use std::collections::HashMap;
use std::io::{Cursor, Read, Seek, Write};

use calamine::{Data, Ods, Reader, Sheets, Xls, Xlsb, Xlsx, open_workbook_auto_from_rs};
use quick_xml::events::Event;
use quick_xml::name::QName;
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipArchive, ZipWriter};

use crate::SidecarError;
#[cfg(test)]
use crate::convert_formula::xls_formula;
use crate::convert_formula::{FormulaSource, duration_days, excel_formula, iso_serial};
use crate::xml_util::decode_xlsx_escapes;

pub fn convert_to_xlsx_bytes(source: &[u8]) -> Result<Vec<u8>, SidecarError> {
    if source.len() > crate::browser::MAX_WORKBOOK_BYTES {
        return Err(SidecarError::Workbook(
            "Legacy workbook exceeds the browser input limit".into(),
        ));
    }
    // anything but an OLE2 .xls is a ZIP to calamine (XLSB, XLSX, ODS), and a ZIP reader
    // accepts bytes before the archive, so the gate does not depend on the first bytes: every
    // such input passes a fresh open's directory checks before calamine reads any part of it
    if !source.starts_with(&OLE2) {
        crate::browser::check_office_zip(source)?;
    }
    let mut workbook = open_by_content(source)
        .map_err(|error| SidecarError::Workbook(format!("Unable to read workbook: {error}")))?;
    let arrays = match workbook {
        Sheets::Xls(_) => crate::xls_arrays::array_ranges(source),
        _ => Vec::new(),
    };
    Ok(convert_workbook(&mut workbook, &arrays, Cursor::new(Vec::new()))?.into_inner())
}

type Source<'a> = Cursor<Cow<'a, [u8]>>;

const OLE2: [u8; 8] = [0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1];

/// Opens `source` with the reader for the format its content shows, so a damaged file
/// reports that reader's error; calamine's auto-detection tries each reader in turn and
/// reports only "Cannot detect file format".
fn open_by_content(source: &[u8]) -> Result<Sheets<Source<'_>>, calamine::Error> {
    let borrowed = || Cursor::new(Cow::Borrowed(source));
    if source.starts_with(&OLE2) {
        return Ok(Sheets::Xls(Xls::new(borrowed())?));
    }
    if let Ok(mut zip) = ZipArchive::new(Cursor::new(source)) {
        if zip.index_for_name("xl/workbook.bin").is_some() {
            return Ok(Sheets::Xlsb(Xlsb::new(borrowed())?));
        }
        if zip.index_for_name("xl/workbook.xml").is_some() {
            return Ok(Sheets::Xlsx(Xlsx::new(borrowed())?));
        }
        let mut mimetype = Vec::new();
        if let Ok(entry) = zip.by_name("mimetype") {
            let _ = entry.take(64).read_to_end(&mut mimetype);
        }
        if zip.index_for_name("content.xml").is_some()
            || mimetype.starts_with(b"application/vnd.oasis.opendocument.spreadsheet")
        {
            let normalized = without_layout_whitespace(&mut zip).map(Cow::Owned);
            let bytes = normalized.unwrap_or(Cow::Borrowed(source));
            return Ok(Sheets::Ods(Ods::new(Cursor::new(bytes))?));
        }
    }
    open_workbook_auto_from_rs(borrowed())
}

/// The ods package again with whitespace-only text outside paragraphs dropped from
/// `content.xml`. calamine fails on such text (0.39: "Expecting 'table:named-expressions',
/// found Text" before a sheet's named ranges; 0.36 also between a row's cells), and
/// LibreOffice writes indented content.xml. Inside `text:p` and `text:h` whitespace is
/// text and stays. `None` leaves the package as it is (no or oversized content.xml,
/// XML calamine then reports on).
fn without_layout_whitespace(zip: &mut ZipArchive<Cursor<&[u8]>>) -> Option<Vec<u8>> {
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
    let is_paragraph = |name: QName<'_>| name.as_ref() == b"text:p" || name.as_ref() == b"text:h";
    let mut paragraphs = 0_usize;
    loop {
        let event = reader.read_event().ok()?;
        match &event {
            Event::Eof => break,
            Event::Start(start) if is_paragraph(start.name()) => paragraphs += 1,
            Event::End(end) if is_paragraph(end.name()) => {
                paragraphs = paragraphs.saturating_sub(1)
            }
            Event::Text(text) if paragraphs == 0 && text.iter().all(u8::is_ascii_whitespace) => {
                continue;
            }
            _ => {}
        }
        writer.write_event(event).ok()?;
    }
    let content = writer.into_inner();

    let mut out = ZipWriter::new(Cursor::new(Vec::new()));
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
    Some(out.finish().ok()?.into_inner())
}

/// `arrays`: each sheet's array-formula ranges, by sheet index (an .xls file's only;
/// xls_arrays.rs). Its anchor cell keeps the formula as `t="array"` over the range, the
/// other cells their stored values.
fn convert_workbook<R: Read + Seek, W: Write + Seek>(
    workbook: &mut Sheets<R>,
    arrays: &[Vec<crate::xls_arrays::ArrayRange>],
    target: W,
) -> Result<W, SidecarError> {
    let source = match workbook {
        Sheets::Ods(_) => FormulaSource::Ods,
        Sheets::Xls(_) => FormulaSource::Xls,
        _ => FormulaSource::Excel,
    };
    let names: Vec<String> = workbook.sheet_names().to_vec();
    if names.is_empty() {
        return Err(SidecarError::Workbook("The workbook has no sheets.".into()));
    }
    // two sheets of one name (Excel compares names without case): a damaged workbook whose
    // sheets cannot be told apart, so a populated sheet never converts blank
    let mut seen = std::collections::HashSet::new();
    if let Some(name) = names.iter().find(|name| !seen.insert(name.to_lowercase())) {
        return Err(SidecarError::Workbook(format!(
            "The workbook has two sheets named {name}."
        )));
    }

    let mut sheet_xmls: Vec<String> = Vec::new();
    for (index, name) in names.iter().enumerate() {
        let (cells, formulas) = sheet_cells(workbook, name)
            .map_err(|error| SidecarError::Workbook(format!("Sheet {name}: {error}")))?;
        let ranges = arrays.get(index).map(Vec::as_slice).unwrap_or_default();
        let mut formula_map: HashMap<(u32, u32), String> = HashMap::new();
        let mut array_refs: HashMap<(u32, u32), String> = HashMap::new();
        let positions: Vec<(u32, u32)> = formulas.iter().map(|(position, _)| *position).collect();
        let covering = crate::xls_arrays::covering(ranges, &positions);
        for (position, formula) in formulas {
            match covering.get(&position) {
                Some(&(anchor, end)) if anchor == position => {
                    let range = format!(
                        "{}:{}",
                        cell_reference(anchor.0, anchor.1),
                        cell_reference(end.0, end.1)
                    );
                    array_refs.insert(position, range);
                }
                Some(_) => continue,
                None => {}
            }
            // a formula with no faithful Excel form is left out: the cell keeps its value
            if let Some(formula) = (!formula.is_empty())
                .then(|| excel_formula(source, &formula))
                .flatten()
            {
                formula_map.insert(position, formula);
            }
        }
        sheet_xmls.push(worksheet_xml(&cells, &formula_map, &array_refs));
    }

    let mut writer = ZipWriter::new(target);
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    let mut add = |name: &str, content: &str| -> Result<(), SidecarError> {
        writer.start_file(name, options)?;
        writer.write_all(content.as_bytes())?;
        Ok(())
    };

    add("[Content_Types].xml", &content_types_xml(names.len()))?;
    add("_rels/.rels", ROOT_RELS)?;
    add("xl/workbook.xml", &workbook_xml(&names))?;
    add(
        "xl/_rels/workbook.xml.rels",
        &workbook_rels_xml(names.len()),
    )?;
    add("xl/styles.xml", STYLES_XML)?;
    for (index, xml) in sheet_xmls.iter().enumerate() {
        add(&format!("xl/worksheets/sheet{}.xml", index + 1), xml)?;
    }
    Ok(writer.finish()?)
}

/// A sheet's cells that hold a value, and its formulas, each by absolute (row, column).
/// An xlsx or xlsb sheet is read cell by cell: calamine's ranges are dense rectangles, so
/// two populated cells far apart (A1 and XFD1048576) would ask for billions of slots.
type SheetCells = (Vec<((u32, u32), Data)>, Vec<((u32, u32), String)>);

fn sheet_cells<R: Read + Seek>(workbook: &mut Sheets<R>, name: &str) -> Result<SheetCells, String> {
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
                    if !cell.get_value().is_empty() {
                        formulas.push((cell.get_position(), cell.get_value().clone()));
                    }
                }
            }
            Ok((values, formulas))
        }};
    }
    match workbook {
        Sheets::Xlsx(book) => {
            // a sheet the workbook names a chart sheet has no cells: an empty sheet, as
            // calamine's range gives it; any other unreadable sheet stays an error
            let chart = book
                .sheets_metadata()
                .iter()
                .any(|s| s.name == name && s.typ == calamine::SheetType::ChartSheet);
            if chart {
                return Ok((Vec::new(), Vec::new()));
            }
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
        _ => {
            let range = workbook.worksheet_range(name).map_err(|e| e.to_string())?;
            let (row0, col0) = range.start().unwrap_or((0, 0));
            let values = range
                .used_cells()
                .map(|(r, c, v)| ((row0 + r as u32, col0 + c as u32), v.clone()))
                .collect();
            let formulas = workbook
                .worksheet_formula(name)
                .map(|range| {
                    let (row0, col0) = range.start().unwrap_or((0, 0));
                    range
                        .used_cells()
                        .map(|(r, c, f)| ((row0 + r as u32, col0 + c as u32), f.clone()))
                        .collect()
                })
                .unwrap_or_default();
            Ok((values, formulas))
        }
    }
}

fn worksheet_xml(
    cells: &[((u32, u32), Data)],
    formulas: &HashMap<(u32, u32), String>,
    array_refs: &HashMap<(u32, u32), String>,
) -> String {
    let formula_xml = |position: &(u32, u32), text: &str| match array_refs.get(position) {
        Some(range) => format!(
            r#"<f t="array" ref="{range}">{}</f>"#,
            escape_cell_text(text)
        ),
        None => format!("<f>{}</f>", escape_cell_text(text)),
    };
    // Rows carrying values plus rows carrying only formulas.
    let mut rows: HashMap<u32, Vec<(u32, String)>> = HashMap::new();
    let mut covered = std::collections::HashSet::new();
    for (absolute, value) in cells {
        let formula = formulas
            .get(absolute)
            .map(|text| formula_xml(absolute, text));
        if let Some(cell) = cell_xml(*absolute, value, formula.as_deref()) {
            covered.insert(*absolute);
            rows.entry(absolute.0).or_default().push((absolute.1, cell));
        }
    }
    for (position, formula) in formulas {
        if !covered.contains(position) {
            rows.entry(position.0).or_default().push((
                position.1,
                format!(
                    r#"<c r="{}">{}</c>"#,
                    cell_reference(position.0, position.1),
                    formula_xml(position, formula),
                ),
            ));
        }
    }

    let mut row_numbers: Vec<u32> = rows.keys().copied().collect();
    row_numbers.sort_unstable();
    let mut body = String::new();
    for row in row_numbers {
        let mut line = rows.remove(&row).unwrap_or_default();
        line.sort_unstable_by_key(|(column, _)| *column);
        body.push_str(&format!(r#"<row r="{}">"#, row + 1));
        for (_, cell) in line {
            body.push_str(&cell);
        }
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
    format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="{dimension}"/><sheetData>{body}</sheetData></worksheet>"#,
    )
}

/// `formula`: the cell's `<f>` element, written.
fn cell_xml(position: (u32, u32), value: &Data, formula: Option<&str>) -> Option<String> {
    let reference = cell_reference(position.0, position.1);
    let formula_xml = formula.unwrap_or_default();
    let cell = match value {
        Data::Empty => {
            if formula.is_none() {
                return None;
            }
            format!(r#"<c r="{reference}">{formula_xml}</c>"#)
        }
        Data::String(text) => format!(
            r#"<c r="{reference}" t="inlineStr">{formula_xml}<is><t xml:space="preserve">{}</t></is></c>"#,
            escape_cell_text(text),
        ),
        Data::Float(number) => format!(r#"<c r="{reference}">{formula_xml}<v>{number}</v></c>"#),
        Data::Int(number) => format!(r#"<c r="{reference}">{formula_xml}<v>{number}</v></c>"#),
        Data::Bool(flag) => format!(
            r#"<c r="{reference}" t="b">{formula_xml}<v>{}</v></c>"#,
            if *flag { 1 } else { 0 },
        ),
        Data::DateTime(datetime) => {
            let serial = datetime.as_f64();
            let style = if serial.fract() == 0.0 { 1 } else { 2 };
            format!(r#"<c r="{reference}" s="{style}">{formula_xml}<v>{serial}</v></c>"#)
        }
        Data::Error(error) => format!(
            r#"<c r="{reference}" t="e">{formula_xml}<v>{}</v></c>"#,
            escape_xml(&error.to_string()),
        ),
        // ods dates and times: Excel's serial number with a date or time style, as
        // LibreOffice's own xlsx export writes them
        Data::DateTimeIso(_) | Data::DurationIso(_) if iso_or_duration(value).is_some() => {
            let (serial, style) = iso_or_duration(value)?;
            format!(r#"<c r="{reference}" s="{style}">{formula_xml}<v>{serial}</v></c>"#)
        }
        Data::DateTimeIso(text) | Data::DurationIso(text) => format!(
            r#"<c r="{reference}" t="inlineStr">{formula_xml}<is><t xml:space="preserve">{}</t></is></c>"#,
            escape_cell_text(text),
        ),
    };
    Some(cell)
}

fn iso_or_duration(value: &Data) -> Option<(f64, u32)> {
    match value {
        Data::DateTimeIso(text) => iso_serial(text),
        Data::DurationIso(text) => duration_days(text).map(|days| (days, 3)),
        _ => None,
    }
}

fn cell_reference(row: u32, column: u32) -> String {
    let mut letters = String::new();
    let mut remaining = column + 1;
    while remaining > 0 {
        remaining -= 1;
        letters.insert(0, char::from(b'A' + (remaining % 26) as u8));
        remaining /= 26;
    }
    format!("{letters}{}", row + 1)
}

/// Cell text and formula text with the OOXML escapes too, so a literal `_xHHHH_` reads back
/// as written (spreadsheet.md, Escapes in formula text).
fn escape_cell_text(text: &str) -> String {
    let mut out = Vec::with_capacity(text.len());
    crate::csv_import::push_cell_text(&mut out, text);
    String::from_utf8(out).expect("built from a str")
}

fn escape_xml(text: &str) -> String {
    text.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

fn content_types_xml(sheet_count: usize) -> String {
    let overrides: String = (1..=sheet_count)
        .map(|index| format!(
            r#"<Override PartName="/xl/worksheets/sheet{index}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>"#,
        ))
        .collect();
    format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>{overrides}</Types>"#,
    )
}

const ROOT_RELS: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"#;

fn workbook_xml(names: &[String]) -> String {
    let sheets: String = names
        .iter()
        .enumerate()
        .map(|(index, name)| {
            format!(
                r#"<sheet name="{}" sheetId="{}" r:id="rId{}"/>"#,
                escape_xml(name),
                index + 1,
                index + 1,
            )
        })
        .collect();
    format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>{sheets}</sheets></workbook>"#,
    )
}

fn workbook_rels_xml(sheet_count: usize) -> String {
    let mut relationships: String = (1..=sheet_count)
        .map(|index| format!(
            r#"<Relationship Id="rId{index}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet{index}.xml"/>"#,
        ))
        .collect();
    relationships.push_str(&format!(
        r#"<Relationship Id="rId{}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>"#,
        sheet_count + 1,
    ));
    format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{relationships}</Relationships>"#,
    )
}

/// xf 1 = short date (numFmt 14), xf 2 = date+time (numFmt 22), xf 3 = time (numFmt 46,
/// `[h]:mm:ss`, so a duration over a day shows its hours).
const STYLES_XML: &str = r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="4"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="22" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/><xf numFmtId="46" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>"#;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converted_formulas_and_text_keep_a_literal_escape() {
        let target = convert_to_xlsx_bytes(&xlsx_fixture(
            r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>_x005F_x0041_</t></is></c><c r="B1"><f>"_x005F_x0041_"&amp;"_x000D_"</f></c></row></sheetData></worksheet>"#,
        ))
        .unwrap();
        let sheet = read_entry(&target, "xl/worksheets/sheet1.xml");
        assert!(sheet.contains(">_x005F_x0041_</t>"), "{sheet}");
        assert!(
            sheet.contains("<f>&quot;_x005F_x0041_&quot;&amp;&quot;_x000D_&quot;</f>"),
            "{sheet}"
        );
        // an array formula's text is written the same way
        let array = worksheet_xml(
            &[],
            &HashMap::from([((0, 0), "\"_x0041_\"".to_owned())]),
            &HashMap::from([((0, 0), "A1:A2".to_owned())]),
        );
        assert!(
            array.contains(r#"<f t="array" ref="A1:A2">&quot;_x005F_x0041_&quot;</f>"#),
            "{array}"
        );
    }

    fn read_entry(bytes: &[u8], name: &str) -> String {
        let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut entry = archive.by_name(name).unwrap();
        let mut content = String::new();
        entry.read_to_string(&mut content).unwrap();
        content
    }

    #[test]
    fn converts_a_calamine_readable_workbook_into_minimal_xlsx() {
        // calamine reads xlsx through the same auto-detect path as xls, so a
        // generated xlsx fixture exercises the converter end to end.
        let target = convert_to_xlsx_bytes(&convert_fixture()).unwrap();

        let sheet = read_entry(&target, "xl/worksheets/sheet1.xml");
        assert!(sheet.contains(
            r#"<c r="A1" t="inlineStr"><is><t xml:space="preserve">Name &amp; Co</t></is></c>"#
        ));
        assert!(sheet.contains(r#"<c r="B1"><v>42</v></c>"#));
        assert!(sheet.contains(r#"<c r="A2" t="b"><v>1</v></c>"#));
        assert!(sheet.contains(r#"<c r="B2"><f>B1*2</f>"#));
        let workbook = read_entry(&target, "xl/workbook.xml");
        assert!(workbook.contains(r#"<sheet name="Data" sheetId="1" r:id="rId1"/>"#));
    }

    const ODS_NS: &str = r#"xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0""#;

    fn ods(entries: &[(&str, &str)]) -> Vec<u8> {
        let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
        let options = SimpleFileOptions::default();
        writer.start_file("mimetype", options).unwrap();
        writer
            .write_all(b"application/vnd.oasis.opendocument.spreadsheet")
            .unwrap();
        writer.start_file("META-INF/manifest.xml", options).unwrap();
        writer
            .write_all(br#"<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/></manifest:manifest>"#)
            .unwrap();
        for (name, content) in entries {
            writer.start_file(*name, options).unwrap();
            writer.write_all(content.as_bytes()).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    /// LibreOffice's QA files are often indented. calamine fails on the indentation
    /// (0.39 before the named ranges, 0.36 also between a row's cells); inside a
    /// paragraph, spaces are text and stay.
    #[test]
    fn indented_ods_reads_like_unindented_ods() {
        let content = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?>
<office:document-content {ODS_NS} office:version="1.2">
 <office:body>
  <office:spreadsheet>
   <table:table table:name="Sheet1">
    <table:table-row>
     <table:table-cell office:value-type="string">
      <text:p>A1</text:p>
     </table:table-cell>
     <table:table-cell office:value-type="float" office:value="2">
      <text:p>2</text:p>
     </table:table-cell>
     <table:table-cell office:value-type="string">
      <text:p><text:span>a</text:span> <text:span>b</text:span></text:p>
     </table:table-cell>
    </table:table-row>
   </table:table>
   <table:named-expressions>
    <table:named-range table:name="First" table:base-cell-address="$Sheet1.$A$1" table:cell-range-address="$Sheet1.$A$1"/>
   </table:named-expressions>
  </office:spreadsheet>
 </office:body>
</office:document-content>
"#
        );
        let target = convert_to_xlsx_bytes(&ods(&[("content.xml", &content)])).unwrap();
        let sheet = read_entry(&target, "xl/worksheets/sheet1.xml");
        assert!(
            sheet.contains(r#"<row r="1"><c r="A1" t="inlineStr"><is><t xml:space="preserve">A1</t></is></c><c r="B1"><v>2</v></c><c r="C1" t="inlineStr"><is><t xml:space="preserve">a b</t></is></c></row>"#),
            "{sheet}"
        );
    }

    fn one_sheet_ods(cells: &str) -> Vec<u8> {
        let content = format!(
            r#"<?xml version="1.0" encoding="UTF-8"?><office:document-content {ODS_NS} xmlns:of="urn:oasis:names:tc:opendocument:xmlns:of:1.2" office:version="1.2"><office:body><office:spreadsheet><table:table table:name="Sheet1">{cells}</table:table><table:table table:name="Other sheet"><table:table-row><table:table-cell office:value-type="float" office:value="10"><text:p>10</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>"#
        );
        ods(&[("content.xml", &content)])
    }

    fn formula_cell(formula: &str, value: &str) -> String {
        format!(
            r#"<table:table-cell table:formula="{formula}" office:value-type="float" office:value="{value}"><text:p>{value}</text:p></table:table-cell>"#
        )
    }

    #[test]
    fn ods_formulas_are_written_in_excel_syntax() {
        let cells = [
            formula_cell("of:=[.A1]*3", "6"),
            formula_cell("of:=SUM([.$A$1:.B1];1)", "9"),
            formula_cell("of:=[$&apos;Other sheet&apos;.A1]+1", "11"),
            formula_cell("of:=SUMPRODUCT({1;2|3;4};{5;6|7;8})", "70"),
            formula_cell("of:=COM.MICROSOFT.SEQUENCE(1)", "1"),
            formula_cell("of:=IF([.A1]&gt;1;&quot;a;b&quot;;&quot;c&quot;)", "0"),
            formula_cell("of:=ORG.OPENOFFICE.WEEKS([.A1];[.A1];0)", "4"),
            formula_cell("of:=SUM([.A1:Other.B2])", "5"),
        ]
        .concat();
        let row = format!(
            r#"<table:table-row><table:table-cell office:value-type="float" office:value="2"><text:p>2</text:p></table:table-cell>{cells}</table:table-row>"#
        );
        let target = convert_to_xlsx_bytes(&one_sheet_ods(&row)).unwrap();
        let sheet = read_entry(&target, "xl/worksheets/sheet1.xml");
        for (cell, formula) in [
            ("B1", "A1*3"),
            ("C1", "SUM($A$1:B1,1)"),
            ("D1", "'Other sheet'!A1+1"),
            ("E1", "SUMPRODUCT({1,2;3,4},{5,6;7,8})"),
            ("F1", "_xlfn.SEQUENCE(1)"),
            ("G1", "IF(A1&gt;1,&quot;a;b&quot;,&quot;c&quot;)"),
        ] {
            assert!(
                sheet.contains(&format!(r#"<c r="{cell}"><f>{formula}</f>"#)),
                "{cell}: {sheet}"
            );
        }
        // an ODF-only function and a range across sheets keep their value, without a formula
        assert!(sheet.contains(r#"<c r="H1"><v>4</v></c>"#), "{sheet}");
        assert!(sheet.contains(r#"<c r="I1"><v>5</v></c>"#), "{sheet}");
        assert!(!sheet.contains("of:"), "{sheet}");
    }

    #[test]
    fn ods_dates_and_times_become_serial_numbers_with_a_date_style() {
        let row = r#"<table:table-row><table:table-cell office:value-type="date" office:date-value="2025-01-07"><text:p>07/01/25</text:p></table:table-cell><table:table-cell office:value-type="date" office:date-value="2024-02-29T13:45:30"><text:p>x</text:p></table:table-cell><table:table-cell office:value-type="date" office:date-value="1896-08-12T10:22:22.08"><text:p>x</text:p></table:table-cell><table:table-cell office:value-type="time" office:time-value="PT13H45M30S"><text:p>13:45:30</text:p></table:table-cell></table:table-row>"#;
        let target = convert_to_xlsx_bytes(&one_sheet_ods(row)).unwrap();
        let sheet = read_entry(&target, "xl/worksheets/sheet1.xml");
        assert!(
            sheet.contains(r#"<c r="A1" s="1"><v>45664</v></c>"#),
            "{sheet}"
        );
        let serial = |cell: &str| -> (String, f64) {
            let start = sheet.find(&format!(r#"<c r="{cell}" s=""#)).unwrap();
            let style = sheet[start..].split('"').nth(3).unwrap().to_string();
            let value = sheet[start..]
                .split("<v>")
                .nth(1)
                .unwrap()
                .split('<')
                .next()
                .unwrap();
            (style, value.parse().unwrap())
        };
        let (style, value) = serial("B1");
        assert_eq!(style, "2");
        assert!(
            (value - (45351.0 + 49530.0 / 86400.0)).abs() < 1e-9,
            "{value}"
        );
        // before 1899-12-30: a negative serial, as LibreOffice and Excel's own number
        let (_, value) = serial("C1");
        assert!((value - -1234.5678).abs() < 1e-9, "{value}");
        let (style, value) = serial("D1");
        assert_eq!(style, "3");
        assert!((value - 49530.0 / 86400.0).abs() < 1e-9, "{value}");
        let styles = read_entry(&target, "xl/styles.xml");
        assert!(styles.contains(r#"<cellXfs count="4">"#), "{styles}");
        assert!(styles.contains(r#"numFmtId="46""#), "{styles}");
    }

    #[test]
    fn xls_formulas_with_unknown_functions_or_references_past_iv65536_are_dropped() {
        assert_eq!(
            xls_formula("SUM(A1:B2)*IV65536").as_deref(),
            Some("SUM(A1:B2)*IV65536")
        );
        assert_eq!(
            xls_formula("'My sheet'!$C$3+LOG10(A1)").as_deref(),
            Some("'My sheet'!$C$3+LOG10(A1)")
        );
        assert_eq!(
            xls_formula("SUMPRODUCT($USN$1:$USN$20,$USO$1:$USO$20)"),
            None
        );
        assert_eq!(xls_formula("User(_xlfn.SEQUENCE,5)"), None);
        assert_eq!(xls_formula("A65537"), None);
        assert_eq!(xls_formula("'Q XFD1'!A1").as_deref(), Some("'Q XFD1'!A1"));
        // non-ASCII text and sheet names around references (a CJK workbook panicked here)
        assert_eq!(
            xls_formula("'多语言'!C2+LEN(\"straße 多\")").as_deref(),
            Some("'多语言'!C2+LEN(\"straße 多\")")
        );
    }

    /// LibreOffice's .xls of `{=A1:A3*10}` over B5:B7 and `=$B$1` typed into B2 and B3:
    /// calamine 0.39 returns the array's text for all three cells; written so, each was
    /// an ordinary formula over a range (#VALUE!). The repeated `=$B$1` stays in both cells.
    #[test]
    fn an_xls_array_formula_stays_one_array_formula_over_its_range() {
        let source = include_bytes!("../../../tests/fixtures/legacy-array-formula.xls");
        let target = convert_to_xlsx_bytes(source).unwrap();
        let sheet = read_entry(&target, "xl/worksheets/sheet1.xml");
        assert!(
            sheet.contains(r#"<c r="B2"><f>$B$1</f><v>7</v></c>"#),
            "{sheet}"
        );
        assert!(
            sheet.contains(r#"<c r="B3"><f>$B$1</f><v>7</v></c>"#),
            "{sheet}"
        );
        assert!(
            sheet.contains(r#"<c r="B5"><f t="array" ref="B5:B7">A1:A3*10</f><v>10</v></c>"#),
            "{sheet}"
        );
        assert!(sheet.contains(r#"<c r="B6"><v>20</v></c>"#), "{sheet}");
        assert!(sheet.contains(r#"<c r="B7"><v>30</v></c>"#), "{sheet}");
    }

    #[test]
    fn an_ods_without_content_xml_names_the_missing_part() {
        let error = convert_to_xlsx_bytes(&ods(&[])).unwrap_err().to_string();
        assert!(error.contains("content.xml"), "{error}");
        assert!(!error.contains("Cannot detect"), "{error}");
    }

    fn convert_fixture() -> Vec<u8> {
        xlsx_fixture(
            r#"<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:B2"/><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name &amp; Co</t></is></c><c r="B1"><v>42</v></c></row><row r="2"><c r="A2" t="b"><v>1</v></c><c r="B2"><f>B1*2</f><v>84</v></c></row></sheetData></worksheet>"#,
        )
    }

    /// Two populated cells at opposite corners of the grid: a dense range of them would be
    /// 17 billion slots (a WASM worker has 4 GiB), so the sheet must be read cell by cell.
    #[test]
    fn far_apart_cells_convert_without_a_dense_grid() {
        let target = convert_to_xlsx_bytes(&xlsx_fixture(
            r#"<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>1</v></c></row><row r="2"><c r="B2"><f>A1*2</f><v>2</v></c></row><row r="1048576"><c r="XFD1048576"><v>3</v></c></row></sheetData></worksheet>"#,
        ))
        .unwrap();
        let sheet = read_entry(&target, "xl/worksheets/sheet1.xml");
        assert!(
            sheet.contains(r#"<dimension ref="A1:XFD1048576"/>"#),
            "{sheet}"
        );
        assert!(sheet.contains(r#"<c r="A1"><v>1</v></c>"#), "{sheet}");
        assert!(
            sheet.contains(r#"<c r="B2"><f>A1*2</f><v>2</v></c>"#),
            "{sheet}"
        );
        assert!(
            sheet.contains(r#"<c r="XFD1048576"><v>3</v></c>"#),
            "{sheet}"
        );
    }

    fn xlsx_fixture(sheet: &str) -> Vec<u8> {
        xlsx_book(sheet, None)
    }

    /// A data sheet and a chart sheet: the chart sheet has no cells and the data converts.
    #[test]
    fn a_chart_sheet_converts_as_an_empty_sheet_beside_its_data() {
        let target = convert_to_xlsx_bytes(&xlsx_book(
            r#"<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData></worksheet>"#,
            Some("Chart"),
        ))
        .unwrap();
        let data = read_entry(&target, "xl/worksheets/sheet1.xml");
        assert!(data.contains(r#"<c r="A1"><v>7</v></c>"#), "{data}");
        let chart = read_entry(&target, "xl/worksheets/sheet2.xml");
        assert!(chart.contains("<sheetData></sheetData>"), "{chart}");
    }

    /// Only a sheet the workbook names a chart sheet is empty: a damaged worksheet (no
    /// sheetData) is still an error, never a blank tab.
    #[test]
    fn a_worksheet_without_sheet_data_is_an_error_not_an_empty_sheet() {
        let result = convert_to_xlsx_bytes(&xlsx_fixture(
            r#"<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr/></worksheet>"#,
        ));
        assert!(result.is_err());
    }

    /// Two sheets of one name (a damaged workbook) are refused: which one is the chart sheet
    /// cannot be told, and a populated sheet must never convert blank.
    #[test]
    fn a_workbook_with_two_sheets_of_one_name_is_refused() {
        let result = convert_to_xlsx_bytes(&xlsx_book(
            r#"<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData></worksheet>"#,
            Some("data"),
        ));
        assert!(result.is_err());
    }

    fn xlsx_book(sheet: &str, chart_sheet: Option<&str>) -> Vec<u8> {
        let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
        let options = SimpleFileOptions::default();
        let mut add = |name: &str, content: &str| {
            writer.start_file(name, options).unwrap();
            writer.write_all(content.as_bytes()).unwrap();
        };
        add(
            "[Content_Types].xml",
            r#"<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>"#,
        );
        add(
            "_rels/.rels",
            r#"<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"#,
        );
        let (chart_entry, chart_rel) = match chart_sheet {
            Some(name) => (
                format!(r#"<sheet name="{name}" sheetId="2" r:id="rId2"/>"#),
                r#"<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chartsheet" Target="chartsheets/sheet1.xml"/>"#,
            ),
            None => (String::new(), ""),
        };
        add(
            "xl/workbook.xml",
            &format!(
                r#"<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/>{chart_entry}</sheets></workbook>"#
            ),
        );
        add(
            "xl/_rels/workbook.xml.rels",
            &format!(
                r#"<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>{chart_rel}</Relationships>"#
            ),
        );
        add("xl/worksheets/sheet1.xml", sheet);
        if chart_sheet.is_some() {
            add(
                "xl/chartsheets/sheet1.xml",
                r#"<?xml version="1.0"?><chartsheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr/><sheetViews><sheetView workbookViewId="0"/></sheetViews></chartsheet>"#,
            );
        }
        writer.finish().unwrap().into_inner()
    }
}
