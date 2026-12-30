// SPDX-License-Identifier: Apache-2.0
use super::*;
use ironcalc::export::save_to_xlsx;
use std::path::Path;

/// Recalculates the workbook file at `path`, keyed by its path as the
/// session id. Reads lazily so request validation still runs first.
fn recalc_cells(
    cache: &mut RecalcCache,
    path: &Path,
    edits: &[RecalcEdit],
    reads: &[RecalcRead],
) -> Result<RecalcResult, SidecarError> {
    let bytes = std::fs::read(path).unwrap_or_default();
    cache.recalc(&session(path), &bytes, "recalc.xlsx", edits, reads)
}

fn session(path: &Path) -> String {
    path.to_string_lossy().into_owned()
}

fn fixture(path: &Path) {
    write_fixture(path, &[("A1", "10"), ("A2", "20"), ("A3", "=SUM(A1:A2)")]);
}

#[test]
fn today_and_now_are_in_the_given_time_zone() {
    let now = |computer: Option<&str>| {
        let zone = engine_zone(computer.map(str::to_owned));
        let mut model = Model::new_empty("fixture", "en", &zone, "en").unwrap();
        model.set_user_input(0, 1, 1, "=NOW()".into()).unwrap();
        model.evaluate();
        match model.get_cell_value_by_index(0, 1, 1).unwrap() {
            ironcalc::base::cell::CellValue::Number(serial) => serial,
            other => panic!("{other:?}"),
        }
    };
    // UTC+14 all year
    let ahead = now(Some("Pacific/Kiritimati")) - now(None);
    assert!((ahead - 14.0 / 24.0).abs() < 0.01);
    // a browser may name a zone that is none
    assert!((now(Some("Etc/Unknown")) - now(None)).abs() < 0.01);
}

fn write_fixture(path: &Path, cells: &[(&str, &str)]) {
    let mut model = Model::new_empty("fixture", "en", "UTC", "en").unwrap();
    for (address, input) in cells {
        let column = (address.as_bytes()[0] - b'A' + 1) as i32;
        let row: i32 = address[1..].parse().unwrap();
        model
            .set_user_input(0, row, column, (*input).to_string())
            .unwrap();
    }
    model.evaluate();
    if path.exists() {
        std::fs::remove_file(path).unwrap();
    }
    save_to_xlsx(&model, path.to_str().unwrap()).unwrap();
}

fn edit(address: &str, input: &str) -> RecalcEdit {
    RecalcEdit {
        sheet: "Sheet1".into(),
        row: address[1..].parse::<u32>().unwrap() - 1,
        column: (address.as_bytes()[0] - b'A') as u32,
        input: input.into(),
    }
}

fn read_a1_a3() -> RecalcRead {
    RecalcRead {
        sheet: "Sheet1".into(),
        range: CellRange {
            start_row: 0,
            end_row: 2,
            start_column: 0,
            end_column: 0,
        },
    }
}

fn sum_value(result: &RecalcResult) -> String {
    result
        .cells
        .iter()
        .find(|cell| cell.row == 2)
        .unwrap()
        .formatted
        .clone()
}

#[test]
fn yearfrac_matches_excel_cached_whole_days() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../../fixtures/sheets/10-text-date-functions.xlsx");
    let mut sessions = crate::WorkbookSessions::new();
    let metadata = sessions.open(&path).unwrap();
    let range = CellRange {
        start_row: 15,
        end_row: 15,
        start_column: 2,
        end_column: 2,
    };
    let cached = sessions
        .read_range(&metadata.session_id, &metadata.sheets[1].id, &range)
        .unwrap();
    let result = recalc_cells(
        &mut RecalcCache::new(),
        &path,
        &[],
        &[RecalcRead {
            sheet: "Dates".into(),
            range,
        }],
    )
    .unwrap();
    let Some(crate::CellValue::Number(expected)) = cached.cells[0].value else {
        panic!("Expected numeric cache")
    };
    assert_eq!(expected, 0.7562);
    assert_eq!(result.cells[0].number, Some(expected));
}

#[test]
fn keeps_at_most_one_heavy_model_resident() {
    let mut cache = RecalcCache::new();
    for (name, size) in [
        ("heavy-old", HEAVY_SOURCE_BYTES + 1),
        ("heavy-new", HEAVY_SOURCE_BYTES + 2),
        ("light", 1),
    ] {
        cache.tick += 1;
        cache.entries.insert(
            name.to_owned(),
            ResidentModel {
                model: Model::new_empty("fixture", "en", "UTC", "en").unwrap(),
                size,
                applied: HashMap::new(),
                last_used: cache.tick,
            },
        );
        cache.evict_beyond_cap();
    }
    assert!(!cache.entries.contains_key("heavy-old"));
    assert!(cache.entries.contains_key("heavy-new"));
    assert!(cache.entries.contains_key("light"));
}

#[test]
fn recalculates_after_edits() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("recalc.xlsx");
    fixture(&path);
    let mut cache = RecalcCache::new();
    let result = recalc_cells(&mut cache, &path, &[edit("A1", "100")], &[read_a1_a3()]).unwrap();
    let sum = result.cells.iter().find(|cell| cell.row == 2).unwrap();
    assert_eq!(sum.formatted, "120");
    assert_eq!(sum.number, Some(120.0));
    assert!(sum.is_formula);
    assert!(!result.cached);
}

#[test]
fn types_error_results_but_not_error_looking_text() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("recalc.xlsx");
    fixture(&path);
    let mut cache = RecalcCache::new();
    let result = recalc_cells(
        &mut cache,
        &path,
        &[edit("A1", "=1/0"), edit("A2", "=\"#N/A\"")],
        &[read_a1_a3()],
    )
    .unwrap();
    let at = |row: u32| result.cells.iter().find(|cell| cell.row == row).unwrap();
    assert_eq!(at(0).formatted, "#DIV/0!");
    assert!(at(0).is_error);
    assert_eq!(at(1).formatted, "#N/A");
    assert!(!at(1).is_error);
}

#[test]
fn reports_boolean_results_apart_from_text() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("recalc.xlsx");
    fixture(&path);
    let mut cache = RecalcCache::new();
    let result = recalc_cells(
        &mut cache,
        &path,
        &[edit("A1", "=1<2"), edit("A2", "=\"TRUE\"")],
        &[read_a1_a3()],
    )
    .unwrap();
    let at = |row: u32| result.cells.iter().find(|cell| cell.row == row).unwrap();
    assert_eq!(at(0).boolean, Some(true));
    assert_eq!(at(0).number, None);
    assert_eq!(at(1).formatted, "TRUE");
    assert_eq!(at(1).boolean, None);
}

#[test]
fn reuses_the_resident_model_and_applies_edits_incrementally() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("recalc.xlsx");
    fixture(&path);
    let mut cache = RecalcCache::new();
    let first = recalc_cells(&mut cache, &path, &[edit("A1", "100")], &[read_a1_a3()]).unwrap();
    assert!(!first.cached);
    assert_eq!(sum_value(&first), "120");
    // same edit again: reused model, nothing re-applied
    let second = recalc_cells(&mut cache, &path, &[edit("A1", "100")], &[read_a1_a3()]).unwrap();
    assert!(second.cached);
    assert_eq!(sum_value(&second), "120");
    // changed edit: reused model, incremental set_user_input
    let third = recalc_cells(&mut cache, &path, &[edit("A1", "200")], &[read_a1_a3()]).unwrap();
    assert!(third.cached);
    assert_eq!(sum_value(&third), "220");
}

#[test]
fn rebuilds_when_an_edit_is_reverted() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("recalc.xlsx");
    fixture(&path);
    let mut cache = RecalcCache::new();
    let first = recalc_cells(&mut cache, &path, &[edit("A1", "100")], &[read_a1_a3()]).unwrap();
    assert_eq!(sum_value(&first), "120");
    // undo removed the A1 edit: only the file knows A1's original value
    let second = recalc_cells(&mut cache, &path, &[], &[read_a1_a3()]).unwrap();
    assert!(!second.cached);
    assert_eq!(sum_value(&second), "30");
}

#[test]
fn purge_drops_the_resident_model() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("recalc.xlsx");
    fixture(&path);
    let mut cache = RecalcCache::new();
    recalc_cells(&mut cache, &path, &[], &[read_a1_a3()]).unwrap();
    cache.purge(&session(&path));
    let result = recalc_cells(&mut cache, &path, &[], &[read_a1_a3()]).unwrap();
    assert!(!result.cached);
}

#[test]
fn an_errored_request_does_not_poison_the_cache() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("recalc.xlsx");
    fixture(&path);
    let mut cache = RecalcCache::new();
    recalc_cells(&mut cache, &path, &[], &[read_a1_a3()]).unwrap();
    let error = recalc_cells(
        &mut cache,
        &path,
        &[],
        &[RecalcRead {
            sheet: "Nope".into(),
            range: CellRange {
                start_row: 0,
                end_row: 0,
                start_column: 0,
                end_column: 0,
            },
        }],
    )
    .unwrap_err();
    assert!(matches!(error, SidecarError::InvalidRequest(_)));
    // the entry was taken out and not re-inserted; next call reloads cleanly
    let after = recalc_cells(&mut cache, &path, &[], &[read_a1_a3()]).unwrap();
    assert!(!after.cached);
    assert_eq!(sum_value(&after), "30");
}

#[test]
fn caps_resident_models() {
    let dir = tempfile::tempdir().unwrap();
    let mut cache = RecalcCache::new();
    let mut paths = Vec::new();
    for index in 0..3 {
        let path = dir.path().join(format!("recalc-{index}.xlsx"));
        fixture(&path);
        recalc_cells(&mut cache, &path, &[], &[read_a1_a3()]).unwrap();
        paths.push(path);
    }
    assert_eq!(cache.entries.len(), MAX_RESIDENT_MODELS);
    // the oldest was evicted, the newest survives
    assert!(!cache.entries.contains_key(&session(&paths[0])));
    assert!(cache.entries.contains_key(&session(&paths[2])));
}

#[test]
fn rejects_unknown_sheets() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("recalc.xlsx");
    fixture(&path);
    let error = recalc_cells(
        &mut RecalcCache::new(),
        &path,
        &[],
        &[RecalcRead {
            sheet: "Nope".into(),
            range: CellRange {
                start_row: 0,
                end_row: 0,
                start_column: 0,
                end_column: 0,
            },
        }],
    )
    .unwrap_err();
    assert!(matches!(error, SidecarError::InvalidRequest(_)));
}

#[test]
fn caps_read_volume() {
    let error = recalc_cells(
        &mut RecalcCache::new(),
        Path::new("/nonexistent.xlsx"),
        &[],
        &[RecalcRead {
            sheet: "Sheet1".into(),
            range: CellRange {
                start_row: 0,
                end_row: 999,
                start_column: 0,
                end_column: 999,
            },
        }],
    )
    .unwrap_err();
    assert!(matches!(error, SidecarError::InvalidRequest(_)));
}

/// Two sheets, one named `R&D`, and a Summary formula written the way
/// every other producer writes it: quoted name, no cached value.
fn write_ampersand_sheet_fixture(path: &Path, formula: &str) {
    use std::io::Write;
    let sheet1 = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:A1"/><sheetData><row r="1"><c r="A1"><f>{formula}</f><v /></c></row></sheetData></worksheet>"#
    );
    let entries: [(&str, &str); 7] = [
        (
            "[Content_Types].xml",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/worksheets/sheet2.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>"#,
        ),
        (
            "_rels/.rels",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"#,
        ),
        (
            "xl/workbook.xml",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Summary" sheetId="1" r:id="rId1"/><sheet name="R&amp;D" sheetId="2" r:id="rId2"/></sheets></workbook>"#,
        ),
        (
            "xl/_rels/workbook.xml.rels",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>"#,
        ),
        (
            "xl/styles.xml",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>"#,
        ),
        ("xl/worksheets/sheet1.xml", &sheet1),
        (
            "xl/worksheets/sheet2.xml",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:A2"/><sheetData><row r="1"><c r="A1"><v>59.5</v></c></row><row r="2"><c r="A2"><v>10</v></c></row></sheetData></worksheet>"#,
        ),
    ];
    let mut writer = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for (name, content) in entries {
        writer.start_file(name, options).unwrap();
        writer.write_all(content.as_bytes()).unwrap();
    }
    writer.finish().unwrap();
}

fn read_summary_a1(path: &Path) -> RecalcCell {
    let mut cache = RecalcCache::new();
    let result = recalc_cells(
        &mut cache,
        path,
        &[],
        &[RecalcRead {
            sheet: "Summary".into(),
            range: CellRange {
                start_row: 0,
                end_row: 0,
                start_column: 0,
                end_column: 0,
            },
        }],
    )
    .unwrap();
    result.cells.into_iter().next().unwrap()
}

/// IronCalc 0.7.1 drops the quotes around a sheet name containing `&`
/// when it converts an imported formula to R1C1 (`name_needs_quoting` in
/// `expressions/utils` omits `&`), so the file's `'R&D'!A1` is stored as
/// the unparsable `R&D!A1`. The engine puts the quotes back, and the
/// value matches what Excel and the app's grid show.
#[test]
fn ampersand_sheet_references_resolve_across_sheets() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("ampersand.xlsx");
    write_ampersand_sheet_fixture(&path, "'R&amp;D'!A1");
    let cell = read_summary_a1(&path);
    assert_eq!(cell.formatted, "59.5");
    assert_eq!(cell.number, Some(59.5));
    assert!(!cell.is_error);
}

/// One formula, several references to the same broken name: the repair
/// walks the whole text, not just the first match.
#[test]
fn every_reference_in_one_formula_is_requoted() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("ampersand-twice.xlsx");
    write_ampersand_sheet_fixture(&path, "'R&amp;D'!A1+'R&amp;D'!A2");
    let cell = read_summary_a1(&path);
    assert_eq!(cell.number, Some(69.5));
    assert!(!cell.is_error);
}

/// A formula naming a sheet of this workbook that still will not parse
/// after the repair keeps its #ERROR!. The pin exists for
/// external-workbook references whose source is unreachable; here the
/// data is in the file, and a producer that writes no cached value
/// (openpyxl writes a bare `<v />`) imports as zero — pinning that would
/// report a number nobody computed.
#[test]
fn an_irreparable_local_reference_is_not_pinned_to_an_invented_zero() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("malformed.xlsx");
    write_ampersand_sheet_fixture(&path, "R&amp;D!A1++");
    let cell = read_summary_a1(&path);
    assert_eq!(cell.formatted, "#ERROR!");
    assert!(cell.is_error);
    assert_eq!(cell.number, None);
}

#[test]
fn quoting_covers_every_bare_reference_and_leaves_the_rest_alone() {
    let names = vec![
        "Sheet1".to_string(),
        "R&D".to_string(),
        "R&D Notes".to_string(),
    ];
    assert_eq!(
        quote_bare_sheet_names("R&D!R[-17]C[0]", &names).unwrap(),
        "'R&D'!R[-17]C[0]"
    );
    assert_eq!(
        quote_bare_sheet_names("R&D!R[1]C[1]+R&D!R[2]C[1]", &names).unwrap(),
        "'R&D'!R[1]C[1]+'R&D'!R[2]C[1]"
    );
    // longest name wins, so the shorter one does not truncate it
    assert_eq!(
        quote_bare_sheet_names("R&D Notes!R[1]C[1]", &names).unwrap(),
        "'R&D Notes'!R[1]C[1]"
    );
    // a sheet name inside a text literal is not a reference
    assert_eq!(quote_bare_sheet_names(r#""R&D!""#, &names), None);
    // external workbooks and already-quoted names are left as they are
    assert_eq!(quote_bare_sheet_names("[1]Sheet1!R[0]C[0]*2", &names), None);
    assert_eq!(quote_bare_sheet_names("'R&D'!R[1]C[1]", &names), None);
    assert_eq!(
        quote_bare_sheet_names("SUM(R[1]C[1]:R[2]C[1])", &names),
        None
    );
}

#[test]
fn a_sheet_name_is_recognised_only_as_a_bare_reference() {
    let names = vec!["Sheet1".to_string(), "R&D".to_string()];
    assert!(references_a_sheet_of_this_workbook(
        "R&D!R[-17]C[0]",
        &names
    ));
    assert!(references_a_sheet_of_this_workbook(
        "SUM(R&D!R[1]C[1])",
        &names
    ));
    // external workbooks keep their pin
    assert!(!references_a_sheet_of_this_workbook(
        "[1]Sheet1!R[0]C[0]*2",
        &names
    ));
    assert!(!references_a_sheet_of_this_workbook(
        r#"'[1]Sheet1'!R[0]C[0]&" units""#,
        &names
    ));
    // a longer name that merely ends in one of ours
    assert!(!references_a_sheet_of_this_workbook(
        "OldSheet1!R[0]C[0]",
        &names
    ));
    // a sheet name inside a text literal is not a reference
    assert!(!references_a_sheet_of_this_workbook(
        r#"[1]Sheet1!R[0]C[0]&" from Sheet1! ""#,
        &names
    ));
    assert!(references_a_sheet_of_this_workbook(
        r#""see Sheet1!"&Sheet1!R[0]C[0]"#,
        &names
    ));
}

fn write_external_link_fixture(path: &Path) {
    use std::io::Write;
    let entries: [(&str, &str); 8] = [
        (
            "[Content_Types].xml",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/xl/externalLinks/externalLink1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.externalLink+xml"/></Types>"#,
        ),
        (
            "_rels/.rels",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>"#,
        ),
        (
            "xl/workbook.xml",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets><externalReferences><externalReference r:id="rId3"/></externalReferences></workbook>"#,
        ),
        (
            "xl/_rels/workbook.xml.rels",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLink" Target="externalLinks/externalLink1.xml"/></Relationships>"#,
        ),
        (
            "xl/styles.xml",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>"#,
        ),
        (
            "xl/externalLinks/externalLink1.xml",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><externalLink xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><externalBook r:id="rId1"><sheetNames><sheetName val="Sheet1"/></sheetNames><sheetDataSet><sheetData sheetId="0"><row r="1"><cell r="A1"><v>42</v></cell></row></sheetData></sheetDataSet></externalBook></externalLink>"#,
        ),
        (
            "xl/externalLinks/_rels/externalLink1.xml.rels",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLinkPath" Target="file:///C:/data/source.xlsx" TargetMode="External"/></Relationships>"#,
        ),
        (
            "xl/worksheets/sheet1.xml",
            r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><dimension ref="A1:C2"/><sheetViews><sheetView workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/><sheetData><row r="1"><c r="A1"><f>[1]Sheet1!A1*2</f><v>84</v></c><c r="B1"><f>A1+1</f><v>85</v></c><c r="C1" t="str"><f>'[1]Sheet1'!A1&amp;" units"</f><v>42 units</v></c></row><row r="2"><c r="A2"><v>5</v></c><c r="B2"><f>SUM(A1:A2)</f><v>89</v></c></row></sheetData></worksheet>"#,
        ),
    ];
    let mut writer = zip::ZipWriter::new(std::fs::File::create(path).unwrap());
    let options = zip::write::SimpleFileOptions::default()
        .compression_method(zip::CompressionMethod::Deflated);
    for (name, content) in entries {
        writer.start_file(name, options).unwrap();
        writer.write_all(content.as_bytes()).unwrap();
    }
    writer.finish().unwrap();
}

/// External-workbook references never parse in IronCalc; the file's
/// cached values must stand in for them so dependents keep computing
/// instead of cascading #ERROR! (public issue 235).
#[test]
fn external_link_formulas_keep_their_cached_values() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("external.xlsx");
    write_external_link_fixture(&path);
    let mut cache = RecalcCache::new();
    let result = recalc_cells(
        &mut cache,
        &path,
        &[edit("A2", "10")],
        &[RecalcRead {
            sheet: "Sheet1".into(),
            range: CellRange {
                start_row: 0,
                end_row: 1,
                start_column: 0,
                end_column: 2,
            },
        }],
    )
    .unwrap();
    let at = |row: u32, column: u32| {
        result
            .cells
            .iter()
            .find(|cell| cell.row == row && cell.column == column)
            .unwrap()
    };
    assert!(result.cells.iter().all(|cell| cell.formatted != "#ERROR!"));
    // pinned to the cache and no longer reported as formulas
    assert_eq!(
        (at(0, 0).formatted.as_str(), at(0, 0).is_formula),
        ("84", false)
    );
    assert_eq!(
        (at(0, 2).formatted.as_str(), at(0, 2).is_formula),
        ("42 units", false)
    );
    // dependents compute against the pinned values
    assert_eq!(
        (at(0, 1).formatted.as_str(), at(0, 1).is_formula),
        ("85", true)
    );
    assert_eq!(
        (at(1, 1).formatted.as_str(), at(1, 1).is_formula),
        ("94", true)
    );
}

/// Writes the workbook at `path` again with one part changed by `edit`.
fn change_part(path: &Path, part: &str, edit: impl Fn(&str) -> String) {
    use std::io::{Read, Write};
    let mut archive = zip::ZipArchive::new(std::fs::File::open(path).unwrap()).unwrap();
    let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    let options = zip::write::SimpleFileOptions::default();
    let mut changed = false;
    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).unwrap();
        let mut content = String::new();
        entry.read_to_string(&mut content).unwrap();
        let name = entry.name().unwrap().into_owned();
        writer.start_file(name.as_str(), options).unwrap();
        if name == part {
            let edited = edit(&content);
            changed = edited != content;
            content = edited;
        }
        writer.write_all(content.as_bytes()).unwrap();
    }
    assert!(changed, "{part} was not changed");
    std::fs::write(path, writer.finish().unwrap().into_inner()).unwrap();
}

fn read_columns(path: &Path, end_row: usize, column: usize) -> Vec<String> {
    let range = CellRange {
        start_row: 0,
        end_row,
        start_column: column,
        end_column: column,
    };
    let read = RecalcRead {
        sheet: "Sheet1".into(),
        range,
    };
    let result = recalc_cells(&mut RecalcCache::new(), path, &[], &[read]).unwrap();
    result
        .cells
        .into_iter()
        .map(|cell| cell.formatted)
        .collect()
}

/// Upstream's fix cb76f9df1b: a cell without a value is blank, whatever type it
/// names; a 0 the file holds stays a value.
#[test]
fn valueless_cells_read_as_blank_like_excel() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("valueless.xlsx");
    fixture(&path);
    change_part(&path, "xl/worksheets/sheet1.xml", |xml| {
        let start = xml.find("<sheetData").unwrap();
        let end = xml.find("</sheetData>").unwrap();
        let rows = concat!(
            r#"<sheetData><row r="1"><c r="A1" s="0" t="n"></c><c r="B1"><f>COUNTA(A1:A5)</f></c></row>"#,
            r#"<row r="2"><c r="A2"><v></v></c><c r="B2"><f>ISBLANK(A1)</f></c></row>"#,
            r#"<row r="3"><c r="A3"><v>0</v></c><c r="B3"><f>A2=""</f></c></row>"#,
            r#"<row r="4"><c r="A4" t="s"><v/></c><c r="B4"><f>ISBLANK(A4)</f></c></row>"#,
            r#"<row r="5"><c r="A5" t="str"/><c r="B5"><f>ISBLANK(A3)</f></c></row>"#,
        );
        format!("{}{rows}{}", &xml[..start], &xml[end..])
    });
    assert_eq!(
        read_columns(&path, 4, 1),
        ["1", "TRUE", "TRUE", "TRUE", "FALSE"]
    );
}

/// Upstream's fix 51c3e2abb8: `xfId` is optional, and Open XML SDK writers leave
/// it out; line breaks between the formats count as none of them.
#[test]
fn a_workbook_whose_formats_omit_xf_id_recalculates() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("no-xf-id.xlsx");
    fixture(&path);
    change_part(&path, "xl/styles.xml", |xml| {
        let start = xml.find("<cellXfs").unwrap();
        let end = xml.find("</cellXfs>").unwrap();
        let formats = concat!(
            "<cellXfs count=\"2\">\n<xf numFmtId=\"0\" fontId=\"0\"/>\n",
            "<xf numFmtId=\"9\" fontId=\"0\"/>\n",
        );
        format!("{}{formats}{}", &xml[..start], &xml[end..])
    });
    change_part(&path, "xl/worksheets/sheet1.xml", |xml| {
        let cell = xml.find(r#"r="A1""#).unwrap();
        format!(
            "{}s=\"1\" {}",
            &xml[..cell],
            &xml[cell..].replacen("s=\"0\"", "", 1)
        )
    });
    assert_eq!(read_columns(&path, 2, 0), ["1000%", "20", "30"]);
}

#[test]
fn multiline_table_total_after_edit() {
    use std::io::Write;
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("table.xlsx");
    write_fixture(
        &path,
        &[("A1", "Unit\nPrice"), ("A2", "10"), ("A3", "=SUM(A2)")],
    );
    change_part(&path, "xl/worksheets/sheet1.xml", |xml| {
        xml.replace("SUM(A2)", "SUM(Sales[Unit'\nPrice])")
    });
    let file = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        .open(&path)
        .unwrap();
    let mut zip = zip::ZipWriter::new_append(file).unwrap();
    for (name, xml) in [
        (
            "xl/worksheets/_rels/sheet1.xml.rels",
            r#"<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table1.xml"/></Relationships>"#,
        ),
        (
            "xl/tables/table1.xml",
            "<table name=\"Sales\" ref=\"A1:A2\"><tableColumns><tableColumn id=\"1\" name=\"Unit\nPrice\"/></tableColumns></table>",
        ),
    ] {
        zip.start_file(name, zip::write::SimpleFileOptions::default())
            .unwrap();
        zip.write_all(xml.as_bytes()).unwrap();
    }
    zip.finish().unwrap();
    let result = recalc_cells(
        &mut RecalcCache::new(),
        &path,
        &[edit("A2", "30")],
        &[read_a1_a3()],
    )
    .unwrap();
    assert_eq!(sum_value(&result), "30");
}

#[test]
fn workbook_date_system() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../../fixtures/sheets/30-date-system-1904.xlsx");
    let formulas = [
        "=YEAR(43100)",
        "=DATE(1904,1,1)",
        "=DATEVALUE(\"1/2/1904\")",
        "=EDATE(0,1)",
        "=EOMONTH(0,1)",
        "=WORKDAY(0,1)",
        "=NETWORKDAYS(0,2)",
        "=DATEDIF(0,31,\"m\")",
        "=WEEKNUM(2)",
        "=TODAY()",
        "=NOW()",
    ];
    let edits: Vec<_> = formulas
        .iter()
        .enumerate()
        .map(|(i, formula)| RecalcEdit {
            sheet: "Timesheet".into(),
            ..edit(&format!("H{}", i + 1), formula)
        })
        .collect();
    let mut read = read_a1_a3();
    read.sheet = "Timesheet".into();
    read.range.start_column = 7;
    read.range.end_column = 7;
    read.range.end_row = formulas.len() - 1;
    let result = recalc_cells(&mut RecalcCache::new(), &path, &edits, &[read]).unwrap();
    let numbers: Vec<_> = result.cells.iter().map(|c| c.number).collect();
    assert_eq!(
        &numbers[..9],
        &[2022., 0., 1., 31., 59., 3., 1., 1., 2.].map(Some)
    );
    let utc = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs_f64()
        / 86400.
        + 24107.;
    assert!((numbers[10].unwrap() - utc).abs() < 1.);
    assert_eq!(numbers[9], Some(numbers[10].unwrap().floor()));
}

#[test]
fn excel_serial_dates() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("dates.xlsx");
    fixture(&path);
    let mut cache = RecalcCache::new();
    for (formula, expected) in [
        ("=YEARFRAC(DATE(2019,7,1),DATE(2020,7,1),1)", 1.),
        ("=DATE(1900,1,1)", 1.),
        ("=DATE(1900,2,29)", 60.),
        ("=DAY(60)", 29.),
        ("=MONTH(60)", 2.),
        ("=DAY(61)", 1.),
        ("=DAY(0)", 0.),
        ("=MONTH(0)", 1.),
        ("=YEAR(0)", 1900.),
        ("=WEEKDAY(1)", 1.),
        ("=YEARFRAC(DATE(2020,7,1),DATE(2021,7,1),1)", 1.),
        ("=YEARFRAC(DATE(2019,7,1),DATE(2020,7,2),1)", 367. / 365.5),
    ] {
        let result =
            recalc_cells(&mut cache, &path, &[edit("A1", formula)], &[read_a1_a3()]).unwrap();
        assert_eq!(result.cells[0].number, Some(expected), "{formula}");
    }
    for (serial, expected) in [(0, "1900-01-00"), (60, "1900-02-29"), (61, "1900-03-01")] {
        let formula = format!(r#"=TEXT({serial},"yyyy-mm-dd")"#);
        let result =
            recalc_cells(&mut cache, &path, &[edit("A1", &formula)], &[read_a1_a3()]).unwrap();
        assert_eq!(result.cells[0].formatted, expected);
    }
}

#[test]
fn nested_date_systems_restore_the_callers_epoch() {
    use ironcalc::base::formatter::dates::{date_to_serial_number, with_date_system};
    let epoch = || date_to_serial_number(1, 1, 1904).unwrap();
    with_date_system(true, || {
        assert_eq!(epoch(), 0);
        with_date_system(false, || assert_eq!(epoch(), 1462));
        assert_eq!(epoch(), 0);
    });
    assert_eq!(epoch(), 1462);
}

#[test]
fn sheet_filter_subtotals() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("filtered.xlsx");
    write_fixture(
        &path,
        &[
            ("A1", "Sales"),
            ("A2", "1"),
            ("A3", "2"),
            ("A4", "4"),
            ("B1", "=SUBTOTAL(9,A2:A4)"),
            ("B2", "=SUBTOTAL(109,A2:A4)"),
        ],
    );
    change_part(&path, "xl/worksheets/sheet1.xml", |xml| {
        xml.replace("<row r=\"3\"", "<row hidden=\"true\" r=\"3\"")
            .replace("<row r=\"4\"", "<row hidden=\"1\" r=\"4\"")
            .replace("</sheetData>", r#"</sheetData><autoFilter ref="A1:A3"><filterColumn colId="0"><filters><filter val="1"/></filters></filterColumn></autoFilter>"#)
    });
    assert_eq!(read_columns(&path, 1, 1), ["5", "1"]);
}

#[test]
fn saved_comparison() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("comparison.xlsx");
    write_fixture(&path, &[("A1", r#"="its "&(1=1)&" blue""#)]);
    assert_eq!(read_columns(&path, 0, 0), ["its TRUE blue"]);
}
