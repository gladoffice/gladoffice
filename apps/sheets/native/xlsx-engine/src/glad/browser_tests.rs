// SPDX-License-Identifier: Apache-2.0
use crate::browser::{self, BytesEntry};
use crate::*;
const FIXTURE: &[u8] = include_bytes!("../../../../../../packages/xlsx-wasm/tests/fixture.xlsx");

#[test]
fn browser_open_reads_shared_parser_metadata_and_cells_without_files() {
    let mut sessions = WorkbookSessions::new();
    let book = sessions
        .open_bytes(FIXTURE.to_vec(), "fixture.xlsx", "en", None)
        .unwrap();
    assert_eq!(book.name, "fixture.xlsx");
    assert_eq!(book.sheets.len(), 1);
    let range = CellRange {
        start_row: 0,
        end_row: 2,
        start_column: 0,
        end_column: 2,
    };
    let result = sessions
        .read_range(&book.session_id, &book.sheets[0].id, &range)
        .unwrap();
    assert_eq!(result.cells.len(), 9);
    assert!(result.indexing_complete);
    let formulas = sessions
        .read_formula_cells(&book.session_id, &book.sheets[0].id)
        .unwrap();
    assert_eq!(formulas.cells.len(), 1000);
    sessions.close(&book.session_id).unwrap();
    assert!(
        sessions
            .read_range(&book.session_id, &book.sheets[0].id, &range)
            .is_err()
    );
}

#[test]
fn browser_clean_archive_is_byte_identical_and_edited_archive_preserves_other_entries() {
    assert_eq!(
        browser::save_archive(FIXTURE, &[], &[], &[]).unwrap(),
        FIXTURE
    );
    let names = vec!["customXml/untouched.xml".to_owned()];
    let before = browser::read_entries(FIXTURE, &names, false).unwrap();
    let output = browser::save_archive(
        FIXTURE,
        &[BytesEntry {
            name: "xl/worksheets/sheet1.xml".into(),
            bytes: b"<worksheet/>".to_vec(),
        }],
        &[],
        &[],
    )
    .unwrap();
    assert_eq!(
        browser::read_entries(&output, &names, false).unwrap()[0].bytes,
        before[0].bytes
    );
    let before_manifest = browser::manifest(FIXTURE, false).unwrap();
    let after_manifest = browser::manifest(&output, false).unwrap();
    for entry in before_manifest
        .iter()
        .filter(|e| e.name != "xl/worksheets/sheet1.xml")
    {
        assert_eq!(
            after_manifest.iter().find(|after| after.name == entry.name),
            Some(entry)
        );
    }
    assert!(
        browser::save_archive(
            FIXTURE,
            &[],
            &[],
            &[BytesEntry {
                name: "../escape.xml".into(),
                bytes: vec![]
            }]
        )
        .is_err()
    );
}

#[test]
fn browser_ironcalc_reuses_model_and_rebuilds_for_undo() {
    let mut cache = recalc::RecalcCache::default();
    let read = recalc::RecalcRead {
        sheet: "Sheet1".into(),
        range: CellRange {
            start_row: 0,
            end_row: 0,
            start_column: 2,
            end_column: 2,
        },
    };
    let edits = vec![recalc::RecalcEdit {
        sheet: "Sheet1".into(),
        row: 0,
        column: 0,
        input: "21".into(),
    }];
    let result = cache
        .recalc(
            "id",
            FIXTURE,
            "fixture.xlsx",
            &edits,
            std::slice::from_ref(&read),
        )
        .unwrap();
    assert_eq!(result.cells[0].number, Some(42.0));
    assert!(!result.cached);
    assert!(
        cache
            .recalc(
                "id",
                FIXTURE,
                "fixture.xlsx",
                &edits,
                std::slice::from_ref(&read)
            )
            .unwrap()
            .cached
    );
    let undo = cache
        .recalc("id", FIXTURE, "fixture.xlsx", &[], &[read])
        .unwrap();
    assert_eq!(undo.cells[0].number, Some(2.0));
    assert!(!undo.cached);
}

#[test]
fn browser_calamine_conversion_is_a_real_readable_workbook() {
    let bytes = convert::convert_to_xlsx_bytes(FIXTURE).unwrap();
    let mut sessions = WorkbookSessions::new();
    let book = sessions
        .open_bytes(bytes, "converted.xlsx", "en", None)
        .unwrap();
    assert_eq!(book.sheets[0].row_count, 1000);
}

#[test]
fn browser_rejects_underdeclared_decompression_and_empty_archives() {
    let mut malicious = FIXTURE.to_vec();
    // Under-declare an actual worksheet in its central-directory record.
    let mut changed = false;
    for i in 0..malicious.len().saturating_sub(46) {
        if &malicious[i..i + 4] == b"PK\x01\x02" {
            let length = u16::from_le_bytes([malicious[i + 28], malicious[i + 29]]) as usize;
            if malicious.get(i + 46..i + 46 + length) == Some(b"xl/worksheets/sheet1.xml") {
                malicious[i + 24..i + 28].copy_from_slice(&1u32.to_le_bytes());
                changed = true;
                break;
            }
        }
    }
    assert!(changed);
    assert!(browser::open_archive(malicious.as_slice().into(), false).is_err());
    // Archive commands parse the central directory and inflate only what
    // they are asked for: the lying entry fails, its neighbours still read.
    assert!(browser::manifest(&malicious, false).is_ok());
    assert!(browser::read_entries(&malicious, &["xl/workbook.xml".into()], false).is_ok());
    let lying = ["xl/worksheets/sheet1.xml".to_owned()];
    assert!(browser::read_entries(&malicious, &lying, false).is_err());
    assert!(browser::scan_entries(&malicious, &lying, "x", false).is_err());
    assert!(
        WorkbookSessions::new()
            .open_bytes(vec![], "bad.xlsx", "en", None)
            .is_err()
    );
}

#[test]
fn browser_metadata_projection_preserves_the_used_extent() {
    let xml = b"<worksheet><dimension ref=\"A1:XFD1048576\"/><sheetData><row r=\"3\"><c r=\"D3\"><v>42</v></c><c><v>7</v></c></row><row><c r=\"B9\"><v>9</v></c></row></sheetData><extLst><ext uri=\"kept\"/></extLst></worksheet>";
    let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    writer
        .start_file("sheet.xml", zip::write::SimpleFileOptions::default())
        .unwrap();
    writer.write_all(xml).unwrap();
    let bytes = writer.finish().unwrap().into_inner();
    let metadata = browser::read_sheet_rows(&bytes, "sheet.xml", &[], false).unwrap();
    assert_eq!(metadata.dimension, "A1:E9");
    assert!(metadata.rows.is_empty());
    assert!(metadata.suffix.xml.contains("uri=\"kept\""));
    assert!(!metadata.prefix.xml.contains("<row"));
}

#[test]
fn browser_streams_large_parts_but_refuses_large_allocations() {
    use std::io::Cursor;
    let mut writer = zip::ZipWriter::new(Cursor::new(Vec::new()));
    writer
        .start_file(
            "large.xml",
            zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Deflated),
        )
        .unwrap();
    let chunk = [b' '; 8192];
    writer.write_all(b"<root>").unwrap();
    for _ in 0..browser::MAX_ENTRY_BYTES / chunk.len() as u64 + 1 {
        writer.write_all(b"<data>").unwrap();
        writer.write_all(&chunk).unwrap();
        writer.write_all(b"</data>").unwrap();
    }
    writer.write_all(b"</root>").unwrap();
    let bytes = writer.finish().unwrap().into_inner();
    browser::open_archive(bytes.clone().into(), false).unwrap();
    assert!(browser::read_entries(&bytes, &["large.xml".into()], false).is_err());
    assert_eq!(browser::save_archive(&bytes, &[], &[], &[]).unwrap(), bytes);
}

#[test]
fn browser_streaming_patches_preserve_untouched_bytes_and_reject_overruns() {
    let xml = b"<worksheet><sheetData><row r=\"1\"><c r=\"A1\"><v>1</v></c></row><row r=\"3\"><c r=\"A3\"><v>3</v></c></row></sheetData></worksheet>";
    let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    writer
        .start_file("sheet.xml", zip::write::SimpleFileOptions::default())
        .unwrap();
    writer.write_all(xml).unwrap();
    let bytes = writer.finish().unwrap().into_inner();
    let selected = browser::read_sheet_rows(&bytes, "sheet.xml", &[1, 2], false).unwrap();
    assert_eq!(selected.rows.len(), 2);
    assert_eq!(selected.rows[1].start, selected.rows[1].end);
    let row = &selected.rows[0];
    let patches = [browser::PartPatch {
        name: "sheet.xml".into(),
        patches: vec![browser::BytePatch {
            start: row.start,
            end: row.end,
            bytes: b"<row r=\"1\"><c r=\"A1\"><v>42</v></c></row>".to_vec(),
        }],
    }];
    let saved = browser::save_archive_patched(&bytes, &[], &[], &[], &patches, false).unwrap();
    let result = browser::read_entries(&saved, &["sheet.xml".into()], false).unwrap();
    assert_eq!(
        String::from_utf8(result[0].bytes.clone()).unwrap(),
        String::from_utf8(xml.to_vec())
            .unwrap()
            .replacen(">1<", ">42<", 1)
    );
    let bad = [browser::PartPatch {
        name: "sheet.xml".into(),
        patches: vec![browser::BytePatch {
            start: 0,
            end: xml.len() as u64 + 1,
            bytes: vec![],
        }],
    }];
    assert!(browser::save_archive_patched(&bytes, &[], &[], &[], &bad, false).is_err());
}

#[test]
fn browser_streaming_rejects_large_tokens_and_expanded_outputs() {
    let token = std::io::repeat(b'x').take(browser::MAX_ENTRY_BYTES + 1);
    assert!(crate::glad::part_stream::validate_xml_stream(token).is_err());
    let mut bytes = FIXTURE.to_vec();
    // The archive's total cap still applies before decompression.
    for i in 0..bytes.len().saturating_sub(46) {
        if &bytes[i..i + 4] == b"PK\x01\x02" {
            bytes[i + 24..i + 28].copy_from_slice(
                &((browser::MAX_TOTAL_UNCOMPRESSED_BYTES + 1) as u32).to_le_bytes(),
            );
            break;
        }
    }
    assert!(browser::manifest(&bytes, false).is_err());
    let total: u64 = browser::manifest(FIXTURE, false)
        .unwrap()
        .iter()
        .map(|entry| entry.uncompressed_size)
        .sum();
    let mut at_limit = FIXTURE.to_vec();
    for i in 0..at_limit.len().saturating_sub(46) {
        if &at_limit[i..i + 4] == b"PK\x01\x02" {
            let size = u32::from_le_bytes(at_limit[i + 24..i + 28].try_into().unwrap()) as u64;
            let declared = size + browser::MAX_TOTAL_UNCOMPRESSED_BYTES - total;
            at_limit[i + 24..i + 28].copy_from_slice(&(declared as u32).to_le_bytes());
            break;
        }
    }
    let error = browser::save_archive(
        &at_limit,
        &[],
        &[],
        &[BytesEntry {
            name: "extra.xml".into(),
            bytes: vec![0],
        }],
    )
    .unwrap_err();
    assert!(error.to_string().contains("256 MiB expanded limit"));
    let name = "xl/worksheets/sheet1.xml";
    let patch = browser::PartPatch {
        name: name.into(),
        patches: vec![browser::BytePatch {
            start: 0,
            end: 0,
            bytes: vec![0; browser::MAX_ENTRY_BYTES as usize + 1],
        }],
    };
    assert!(browser::save_archive_patched(FIXTURE, &[], &[], &[], &[patch], false).is_err());
}

/// A generated session (a CSV's package) may be read past the Office input limits, but
/// whatever the writer returns, recovery copies included, must pass a fresh open.
#[test]
fn browser_refuses_to_write_a_workbook_a_fresh_open_would_refuse() {
    let total: u64 = browser::manifest(FIXTURE, false)
        .unwrap()
        .iter()
        .map(|entry| entry.uncompressed_size)
        .sum();
    let declare_total = |wanted: u64| {
        let mut bytes = FIXTURE.to_vec();
        for i in 0..bytes.len().saturating_sub(46) {
            if &bytes[i..i + 4] == b"PK\x01\x02" {
                let size = u32::from_le_bytes(bytes[i + 24..i + 28].try_into().unwrap()) as u64;
                let declared = size + wanted - total;
                bytes[i + 24..i + 28].copy_from_slice(&(declared as u32).to_le_bytes());
                break;
            }
        }
        bytes
    };
    let extra = || BytesEntry {
        name: "extra.xml".into(),
        bytes: vec![0],
    };
    // an edit that takes a generated session past the expanded limit
    let at_limit = declare_total(browser::MAX_TOTAL_UNCOMPRESSED_BYTES);
    let error =
        browser::save_archive_patched(&at_limit, &[], &[], &[extra()], &[], true).unwrap_err();
    assert!(
        error.to_string().contains("256 MiB expanded limit"),
        "{error}"
    );
    // an unedited generated session already past it
    let over = declare_total(browser::MAX_TOTAL_UNCOMPRESSED_BYTES + 1);
    assert!(browser::manifest(&over, true).is_ok());
    let error = browser::save_archive_patched(&over, &[], &[], &[], &[], true).unwrap_err();
    assert!(
        error.to_string().contains("256 MiB expanded limit"),
        "{error}"
    );
    // an output past the 128 MiB file limit, from a session under it
    let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    writer
        .start_file(
            "xl/media/stored.bin",
            zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Stored),
        )
        .unwrap();
    let chunk = vec![0u8; 1 << 20];
    for _ in 0..127 {
        writer.write_all(&chunk).unwrap();
    }
    let near = writer.finish().unwrap().into_inner();
    assert!(near.len() <= browser::MAX_WORKBOOK_BYTES);
    let mut state = 0x2545_f491u32;
    let noise = (0..2 << 20)
        .map(|_| {
            state ^= state << 13;
            state ^= state >> 17;
            state ^= state << 5;
            state as u8
        })
        .collect::<Vec<_>>();
    for generated in [false, true] {
        let error = browser::save_archive_patched(
            &near,
            &[],
            &[],
            &[BytesEntry {
                name: "xl/media/noise.bin".into(),
                bytes: noise.clone(),
            }],
            &[],
            generated,
        )
        .unwrap_err();
        assert!(error.to_string().contains("128 MiB"), "{error}");
    }
    // under both limits the generated session still saves
    assert!(browser::save_archive_patched(FIXTURE, &[], &[], &[extra()], &[], true).is_ok());
}

/// An original XLSB passes the same directory checks as an XLSX before calamine reads it.
#[test]
fn browser_checks_an_xlsb_before_converting_it() {
    let error = crate::convert::convert_to_xlsx_bytes(&oversized_xlsb()).unwrap_err();
    assert!(
        error.to_string().contains("256 MiB expanded limit"),
        "{error}"
    );
}

/// The gate does not depend on the first bytes: a ZIP reader accepts a preamble, so a byte
/// before the archive must not skip the checks.
#[test]
fn browser_checks_an_xlsb_with_a_preamble_before_converting_it() {
    let mut bytes = vec![0u8];
    bytes.extend(oversized_xlsb());
    let error = crate::convert::convert_to_xlsx_bytes(&bytes).unwrap_err();
    assert!(
        error.to_string().contains("256 MiB expanded limit"),
        "{error}"
    );
}

/// Input the converter refuses outright: neither an OLE2 .xls nor a ZIP the gate can read.
#[test]
fn browser_converter_refuses_input_that_is_neither_xls_nor_zip() {
    assert!(crate::convert::convert_to_xlsx_bytes(b"not a workbook").is_err());
}

/// An XLSB whose shared strings declare 300 MiB in the central directory.
fn oversized_xlsb() -> Vec<u8> {
    let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let stored =
        zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Stored);
    for name in ["xl/workbook.bin", "xl/sharedStrings.bin"] {
        writer.start_file(name, stored).unwrap();
        writer.write_all(b"x").unwrap();
    }
    let mut bytes = writer.finish().unwrap().into_inner();
    // the shared strings declare 300 MiB in the central directory
    let name = b"xl/sharedStrings.bin";
    for i in 0..bytes.len() - 46 {
        if &bytes[i..i + 4] == b"PK\x01\x02" && bytes[i + 46..].starts_with(name) {
            bytes[i + 24..i + 28].copy_from_slice(&(300u32 << 20).to_le_bytes());
        }
    }
    bytes
}

#[test]
fn browser_large_xml_allocation_guard_is_case_insensitive() {
    let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    writer
        .start_file(
            "large.XML",
            zip::write::SimpleFileOptions::default()
                .compression_method(zip::CompressionMethod::Deflated),
        )
        .unwrap();
    writer.write_all(b"<root>").unwrap();
    let chunk = [b'x'; 8192];
    for _ in 0..browser::MAX_ENTRY_BYTES / chunk.len() as u64 + 1 {
        writer.write_all(&chunk).unwrap();
    }
    writer.write_all(b"</root>").unwrap();
    let bytes = writer.finish().unwrap().into_inner();
    assert!(browser::open_archive(bytes.into(), false).is_err());
}

// Codex review 13: the browser's save of a large worksheet refuses a value edit inside an
// array formula's range; the ranges come from a stream of the part, references decoded
#[test]
fn browser_array_ranges_reads_every_array_formula_ref() {
    let sheet = br#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><f t="arr&#97;y" ref="A1:A3">ROW(1:3)</f><v>1</v></c><c r="B1"><f t="shared" ref="B1:B2" si="0">1</f></c><c r="C1"><f t='array' ref='C1'>1</f></c><c r="D1"><f t="normal" v:t="array" ref="D1:D2" xmlns:v="urn:v">1</f></c></row></sheetData><extLst><ext uri="x" xmlns:v="urn:v"><v:f t="array" ref="E1:E2"/></ext></extLst></worksheet>"#;
    let output = browser::save_archive(
        FIXTURE,
        &[BytesEntry {
            name: "xl/worksheets/sheet1.xml".into(),
            bytes: sheet.to_vec(),
        }],
        &[],
        &[],
    )
    .unwrap();
    assert_eq!(
        browser::array_ranges(&output, "xl/worksheets/sheet1.xml", false).unwrap(),
        vec!["A1:A3".to_owned(), "C1".to_owned()]
    );
    assert!(browser::array_ranges(&output, "xl/worksheets/missing.xml", false).is_err());
    // Codex review 15: a namespace spelled with a reference refuses, never reads as none
    let encoded = br#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/m&#97;in"><sheetData><row r="1"><c r="A1"><f t="array" ref="A1:A3">ROW(1:3)</f></c></row></sheetData></worksheet>"#;
    let output = browser::save_archive(
        FIXTURE,
        &[BytesEntry {
            name: "xl/worksheets/sheet1.xml".into(),
            bytes: encoded.to_vec(),
        }],
        &[],
        &[],
    )
    .unwrap();
    assert!(browser::array_ranges(&output, "xl/worksheets/sheet1.xml", false).is_err());
    for skipped in [
        &br#"<worksheet xmlns="urn:other"><sheetData/></worksheet>"#[..],
        &br#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><u:f t="array" ref="A1:A2">1</u:f></c></row></sheetData></worksheet>"#[..],
    ] {
        let output = browser::save_archive(
            FIXTURE,
            &[BytesEntry {
                name: "xl/worksheets/sheet1.xml".into(),
                bytes: skipped.to_vec(),
            }],
            &[],
            &[],
        )
        .unwrap();
        assert!(browser::array_ranges(&output, "xl/worksheets/sheet1.xml", false).is_err());
    }
}

// Codex review 14: the array scan keeps every XML token under the 64 MiB allocation limit
#[test]
fn browser_array_ranges_refuses_an_oversized_token() {
    let mut sheet = b"<worksheet xmlns=\"http://schemas.openxmlformats.org/spreadsheetml/2006/main\"><sheetData><row r=\"1\"><c r=\"A1\" t=\"inlineStr\"><is><t>".to_vec();
    sheet.resize(sheet.len() + 65 * 1024 * 1024, b'x');
    sheet.extend_from_slice(b"</t></is></c></row></sheetData></worksheet>");
    let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    writer
        .start_file("sheet.xml", zip::write::SimpleFileOptions::default())
        .unwrap();
    writer.write_all(&sheet).unwrap();
    let output = writer.finish().unwrap().into_inner();
    assert!(browser::array_ranges(&output, "sheet.xml", false).is_err());
}
