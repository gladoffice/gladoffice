// SPDX-License-Identifier: Apache-2.0
//! Refuses workbooks that would make IronCalc's importer panic.
//!
//! The importer (ironcalc 0.7) indexes and unwraps where producers other than
//! Excel leave gaps: a styles.xml without one of its required sections, a
//! theme or indexed colour outside its table, a comment run with no text.
//! Unwinding builds contain such a panic, but the WASM build aborts and takes
//! the worker with it, so these workbooks are refused before the import with
//! the error an unwinding build reports. Panics elsewhere in IronCalc are not
//! covered; the worker client then restarts the worker (see the spec).

use std::borrow::Cow;
use std::io::{BufReader, Cursor, Read, Seek};

use quick_xml::Reader;
use quick_xml::events::Event;
use zip::ZipArchive;

use crate::SidecarError;
use crate::browser::MAX_ENTRY_BYTES;
use crate::xml_util::{attribute_value, copy_entry_bounded};

pub(crate) const UNPROCESSABLE: &str = "The formula engine could not process this workbook.";

/// The styles.xml sections the importer indexes without checking.
const REQUIRED_STYLE_SECTIONS: [&str; 6] = [
    "fonts",
    "fills",
    "borders",
    "cellStyleXfs",
    "cellStyles",
    "cellXfs",
];
/// Elements the importer reads colours from (styles.xml and `<sheetPr>`).
const COLOR_ELEMENTS: [&str; 4] = ["color", "fgColor", "bgColor", "tabColor"];
/// IronCalc's theme colour table has twelve entries.
const THEME_COLORS: i32 = 12;

pub(crate) fn check(bytes: &[u8]) -> Result<(), SidecarError> {
    let mut zip = ZipArchive::new(Cursor::new(bytes))?;
    if !styles_are_importable(&mut zip)? {
        return Err(refused());
    }
    let names = zip
        .file_names()
        .map(|name| name.map(Cow::into_owned))
        .collect::<Result<Vec<String>, _>>()?;
    for name in names {
        let importable = if name.starts_with("xl/worksheets/") && name.ends_with(".xml") {
            sheet_properties_are_importable(&mut zip, &name)?
        } else if is_comments_part(&name) {
            comment_runs_have_text(&mut zip, &name)?
        } else {
            true
        };
        if !importable {
            return Err(refused());
        }
    }
    Ok(())
}

fn refused() -> SidecarError {
    SidecarError::Workbook(UNPROCESSABLE.into())
}

fn is_comments_part(name: &str) -> bool {
    let file = name.rsplit('/').next().unwrap_or(name);
    name.starts_with("xl/") && file.starts_with("comments") && file.ends_with(".xml")
}

/// The importer reads `xl/styles.xml` by its exact name and takes the first
/// child of the document as the style sheet.
fn styles_are_importable<R: Read + Seek>(zip: &mut ZipArchive<R>) -> Result<bool, SidecarError> {
    let Ok(mut entry) = zip.by_name("xl/styles.xml") else {
        // A missing part is an import error, not a panic.
        return Ok(true);
    };
    let declared = entry.size();
    let mut bytes = Vec::new();
    copy_entry_bounded(&mut entry, declared, MAX_ENTRY_BYTES, &mut bytes)?;
    let Ok(text) = String::from_utf8(bytes) else {
        return Ok(true);
    };
    let Ok(document) = roxmltree::Document::parse(&text) else {
        return Ok(true);
    };
    let Some(sheet) = document.root().first_child() else {
        return Ok(true);
    };
    if !REQUIRED_STYLE_SECTIONS
        .iter()
        .all(|section| sheet.children().any(|node| node.has_tag_name(*section)))
    {
        return Ok(false);
    }
    Ok(document
        .descendants()
        .filter(|node| COLOR_ELEMENTS.iter().any(|name| node.has_tag_name(*name)))
        .all(|node| color_is_importable(|name| node.attribute(name).map(str::to_owned))))
}

/// Mirrors the importer's colour reader: `rgb` wins, then `indexed`, then
/// `theme`; an index outside its table panics there.
fn color_is_importable(attribute: impl Fn(&str) -> Option<String>) -> bool {
    if let Some(rgb) = attribute("rgb") {
        return rgb.len() != 8 || rgb.is_ascii();
    }
    if let Some(indexed) = attribute("indexed") {
        return indexed.parse::<i32>().map_or(true, |index| index >= 0);
    }
    if let Some(theme) = attribute("theme") {
        return theme
            .parse::<i32>()
            .map_or(true, |theme| (0..THEME_COLORS).contains(&theme));
    }
    true
}

/// A worksheet's tab colour sits in `<sheetPr>`, before `<sheetData>`; only
/// that head of the part is read.
fn sheet_properties_are_importable<R: Read + Seek>(
    zip: &mut ZipArchive<R>,
    name: &str,
) -> Result<bool, SidecarError> {
    let entry = zip.by_name(name)?;
    let mut reader = Reader::from_reader(BufReader::new(entry));
    let mut buffer = Vec::new();
    loop {
        match reader.read_event_into(&mut buffer) {
            Ok(Event::Start(element) | Event::Empty(element)) => {
                let local = element.local_name();
                if local.as_ref() == b"sheetData" {
                    return Ok(true);
                }
                if local.as_ref() == b"tabColor"
                    && !color_is_importable(|attribute| {
                        attribute_value(&reader, &element, attribute.as_bytes())
                            .ok()
                            .flatten()
                    })
                {
                    return Ok(false);
                }
            }
            // A part the importer cannot parse fails there with an error.
            Ok(Event::Eof) | Err(_) => return Ok(true),
            Ok(_) => {}
        }
        buffer.clear();
    }
}

/// The importer joins the text of every `<t>` in a comment and unwraps it,
/// so an empty run (`<t/>`, `<t></t>`) panics.
fn comment_runs_have_text<R: Read + Seek>(
    zip: &mut ZipArchive<R>,
    name: &str,
) -> Result<bool, SidecarError> {
    let entry = zip.by_name(name)?;
    let mut reader = Reader::from_reader(BufReader::new(entry));
    let mut buffer = Vec::new();
    let mut open_run = false;
    loop {
        let event = match reader.read_event_into(&mut buffer) {
            Ok(event) => event,
            Err(_) => return Ok(true),
        };
        match event {
            Event::Empty(element) if element.local_name().as_ref() == b"t" => return Ok(false),
            Event::Start(element) => open_run = element.local_name().as_ref() == b"t",
            Event::End(element) if element.local_name().as_ref() == b"t" && open_run => {
                return Ok(false);
            }
            Event::Eof => return Ok(true),
            _ => open_run = false,
        }
        buffer.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use zip::ZipWriter;
    use zip::write::SimpleFileOptions;

    const STYLES: &str = r#"<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><color theme="1"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>"#;
    const SHEET: &str = r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><tabColor rgb="FFFF0000"/></sheetPr><dimension ref="A1"/><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData></worksheet>"#;
    const SHEET_RELS: &str = r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments1.xml"/></Relationships>"#;
    const COMMENTS: &str = r#"<comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><authors><author>A</author></authors><commentList><comment ref="A1" authorId="0"><text><r><t>note</t></r></text></comment></commentList></comments>"#;

    /// A workbook IronCalc wrote itself, with the styles, worksheet and
    /// comment parts these tests vary.
    fn workbook(styles: &str, sheet: &str, comments: &str) -> Vec<u8> {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("book.xlsx");
        let model = ironcalc::base::Model::new_empty("book", "en", "UTC", "en").unwrap();
        ironcalc::export::save_to_xlsx(&model, path.to_str().unwrap()).unwrap();
        let mut source = ZipArchive::new(Cursor::new(std::fs::read(&path).unwrap())).unwrap();
        let replaced = [
            ("xl/styles.xml", styles),
            ("xl/worksheets/sheet1.xml", sheet),
            ("xl/worksheets/_rels/sheet1.xml.rels", SHEET_RELS),
            ("xl/comments1.xml", comments),
        ];
        let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
        let options = SimpleFileOptions::default();
        for index in 0..source.len() {
            let mut entry = source.by_index(index).unwrap();
            if replaced
                .iter()
                .any(|(name, _)| *name == entry.name().unwrap())
            {
                continue;
            }
            let mut content = Vec::new();
            entry.read_to_end(&mut content).unwrap();
            writer.start_file(entry.name().unwrap(), options).unwrap();
            writer.write_all(&content).unwrap();
        }
        for (name, content) in replaced {
            writer.start_file(name, options).unwrap();
            writer.write_all(content.as_bytes()).unwrap();
        }
        writer.finish().unwrap().into_inner()
    }

    fn import_panics(bytes: &[u8]) -> bool {
        std::panic::catch_unwind(|| {
            let _ = ironcalc::import::load_from_xlsx_bytes(bytes, "book", "en", "UTC");
        })
        .is_err()
    }

    /// Each refused workbook really panics the importer; the guard turns
    /// that into the ordinary error.
    fn assert_refused(bytes: &[u8]) {
        assert!(import_panics(bytes), "the importer accepts this workbook");
        let error = check(bytes).unwrap_err();
        assert_eq!(error.to_string(), UNPROCESSABLE);
    }

    #[test]
    fn a_workbook_the_importer_reads_passes() {
        let bytes = workbook(STYLES, SHEET, COMMENTS);
        assert!(!import_panics(&bytes));
        assert!(
            ironcalc::import::load_from_xlsx_bytes(&bytes, "book", "en", "UTC").is_ok(),
            "the base fixture must import"
        );
        assert!(check(&bytes).is_ok());
        let in_range = STYLES.replace(r#"<color theme="1"/>"#, r#"<color theme="11"/>"#);
        assert!(check(&workbook(&in_range, SHEET, COMMENTS)).is_ok());
        let spaced = COMMENTS.replace("<t>note</t>", r#"<t xml:space="preserve"> </t>"#);
        assert!(check(&workbook(STYLES, SHEET, &spaced)).is_ok());
    }

    #[test]
    fn an_indented_style_sheet_reads_as_the_compact_one() {
        let compact = STYLES
            .replace(
                r#"<fonts count="1">"#,
                r#"<numFmts count="1"><numFmt numFmtId="164" formatCode="0.000"/></numFmts><fonts count="2"><font><b/><sz val="20"/><name val="Arial"/></font>"#,
            )
            .replace(
                r#"<cellXfs count="1">"#,
                r#"<cellXfs count="2"><xf numFmtId="164" fontId="1" fillId="1" borderId="0" xfId="0"/>"#,
            );
        let styles = |sheet: &str| {
            let bytes = workbook(sheet, SHEET, COMMENTS);
            ironcalc::import::load_from_xlsx_bytes(&bytes, "book", "en", "UTC")
                .unwrap()
                .styles
        };
        let read = styles(&compact);
        assert_eq!((read.fonts.len(), read.cell_xfs.len()), (2, 2));
        assert_eq!(styles(&compact.replace("><", ">\n  <")), read);
    }

    #[test]
    fn styles_without_cell_styles_are_refused() {
        let styles = STYLES.replace(
            r#"<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>"#,
            "",
        );
        assert_refused(&workbook(&styles, SHEET, COMMENTS));
    }

    #[test]
    fn colors_outside_the_importers_tables_are_refused() {
        let theme = STYLES.replace(r#"<color theme="1"/>"#, r#"<color theme="12"/>"#);
        assert_refused(&workbook(&theme, SHEET, COMMENTS));
        let indexed = STYLES.replace(r#"<color theme="1"/>"#, r#"<color indexed="-1"/>"#);
        assert_refused(&workbook(&indexed, SHEET, COMMENTS));
        let tab = SHEET.replace(r#"rgb="FFFF0000""#, r#"theme="40""#);
        assert_refused(&workbook(STYLES, &tab, COMMENTS));
    }

    #[test]
    fn empty_comment_runs_are_refused() {
        for run in ["<t/>", "<t></t>"] {
            assert_refused(&workbook(
                STYLES,
                SHEET,
                &COMMENTS.replace("<t>note</t>", run),
            ));
        }
    }
}
