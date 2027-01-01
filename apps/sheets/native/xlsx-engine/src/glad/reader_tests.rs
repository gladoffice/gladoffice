// SPDX-License-Identifier: Apache-2.0
//! What this engine reads beyond upstream's reader; a child of `tests.rs` for its helpers.
use super::*;

#[test]
fn excel_fixture_cell_font_effects_reach_the_wire() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../../fixtures/sheets/02-fonts-fills-borders.xlsx");
    let mut sessions = WorkbookSessions::new();
    let metadata = sessions.open(&path).unwrap();
    let result = sessions
        .read_range(
            &metadata.session_id,
            &metadata.sheets[0].id,
            &CellRange {
                start_row: 0,
                end_row: 16,
                start_column: 1,
                end_column: 1,
            },
        )
        .unwrap();
    let styles = serde_json::to_value(&metadata.styles).unwrap();
    // Excel's PDF shifts B16 up and B17 down; B13 is double and B14 is
    // cell-wide accounting underline. Resolve through each cell's engine index.
    for (row, key, expected) in [
        (15, "vertAlign", "superscript"),
        (16, "vertAlign", "subscript"),
        (12, "underlineStyle", "double"),
        (13, "underlineStyle", "singleAccounting"),
    ] {
        let cell = result.cells.iter().find(|cell| cell.row == row).unwrap();
        assert_eq!(
            styles[cell.style_index.unwrap()][key],
            expected,
            "row {}",
            row + 1
        );
    }
    assert!(styles[0].get("vertAlign").is_none());
    assert!(styles[0].get("underlineStyle").is_none());
}

#[test]
fn a_sheet_tells_that_it_hides_zeros() {
    let wire = |view: &str| {
        let sheet = format!(
            r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews>{view}</sheetViews><sheetData/></worksheet>"#
        );
        let mut entries = rich_data_fixture_entries();
        entries.retain(|(name, _)| *name != "xl/worksheets/sheet1.xml");
        entries.push(("xl/worksheets/sheet1.xml", &sheet));
        let (_dir, path) = open_fixture(&entries);
        let book = WorkbookSessions::new().open(&path).unwrap();
        serde_json::to_value(&book.sheets[0]).unwrap()["showZeros"].clone()
    };
    assert_eq!(wire(r#"<sheetView showZeros="0"/>"#), false);
    assert!(wire("<sheetView/>").is_null());
}

#[test]
fn a_sheet_tells_its_active_cell_and_where_its_view_starts() {
    let view = |views: &str, after: &str| {
        let sheet = format!(
            r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews>{views}</sheetViews><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>{after}</worksheet>"#
        );
        let mut entries = rich_data_fixture_entries();
        entries.retain(|(name, _)| *name != "xl/worksheets/sheet1.xml");
        entries.push(("xl/worksheets/sheet1.xml", &sheet));
        let (_dir, path) = open_fixture(&entries);
        let sheet = WorkbookSessions::new()
            .open(&path)
            .unwrap()
            .sheets
            .remove(0);
        let saved = sheet
            .saved_view
            .map(|view| (view.row, view.column, view.top_row, view.top_column));
        (saved, sheet.freeze.is_some())
    };
    let scrolled =
        r#"<sheetView topLeftCell="J40"><selection activeCell="L45" sqref="L45:N49"/></sheetView>"#;
    assert_eq!(view(scrolled, ""), (Some((44, 11, 39, 9)), false));
    // the frozen pane is what scrolls, and its selection is the one that takes the typing
    let frozen = r#"<sheetView><pane ySplit="1" topLeftCell="A121" activePane="bottomLeft" state="frozen"/><selection activeCell="B1"/><selection pane="bottomLeft" activeCell="C130"/></sheetView>"#;
    assert_eq!(view(frozen, ""), (Some((129, 2, 120, 0)), true));
    let plain = r#"<sheetView><selection activeCell="A1" sqref="A1"/></sheetView>"#;
    assert_eq!(view(plain, ""), (None, false));
    let custom = r#"<customSheetViews><customSheetView guid="{1}"><pane ySplit="1" topLeftCell="A9" state="frozen"/><selection activeCell="D9"/></customSheetView></customSheetViews>"#;
    assert_eq!(view(plain, custom), (None, false));
    assert_eq!(view("<sheetView/>", custom), (None, false));
    // two windows on one sheet: the first is the one that opens
    let second = r#"<sheetView workbookViewId="1"><pane ySplit="2" state="frozen"/><selection activeCell="B2"/></sheetView>"#;
    assert_eq!(
        view(&format!("{scrolled}{second}"), ""),
        (Some((44, 11, 39, 9)), false)
    );
}

#[test]
fn a_workbook_with_two_windows_opens_on_the_sheet_of_the_first() {
    let active = |windows: &str| {
        let workbook = format!(
            r#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews>{windows}</bookViews><sheets><sheet name="A" sheetId="1" r:id="rId1"/><sheet name="B" sheetId="2" r:id="rId1"/></sheets></workbook>"#
        );
        let mut entries = rich_data_fixture_entries();
        entries.retain(|(name, _)| *name != "xl/workbook.xml");
        entries.push(("xl/workbook.xml", &workbook));
        let (_dir, path) = open_fixture(&entries);
        WorkbookSessions::new().open(&path).unwrap().active_tab
    };
    assert_eq!(active(r#"<workbookView activeTab="1"/>"#), 1);
    // a window on the first sheet does not name it
    assert_eq!(active(r#"<workbookView/><workbookView activeTab="1"/>"#), 0);
    assert_eq!(
        active(r#"<workbookView activeTab="1"/><workbookView activeTab="0"/>"#),
        1
    );
}

#[test]
fn spill_and_implicit_intersection_storage_forms_read_as_excel_shows_them() {
    assert_eq!(
        strip_future_function_markers("ROWS(_xlfn.ANCHORARRAY(F2))"),
        "ROWS(F2#)"
    );
    assert_eq!(
        strip_future_function_markers("SUM(_xlfn.ANCHORARRAY('My sheet'!$F$2))"),
        "SUM('My sheet'!$F$2#)"
    );
    assert_eq!(
        strip_future_function_markers("SUM(_xlfn.SINGLE(A1:A9))+_xlfn.SINGLE(INDEX(A:A,2))"),
        "SUM(@A1:A9)+@INDEX(A:A,2)"
    );
    assert_eq!(
        strip_future_function_markers("_xlfn.SINGLE(A1:A3*2)"),
        "@(A1:A3*2)"
    );
    assert_eq!(
        strip_future_function_markers("_xlfn.SINGLE(_xlfn.ANCHORARRAY(F2))"),
        "@F2#"
    );
    assert_eq!(
        strip_future_function_markers("CONCAT(\"_xlfn.ANCHORARRAY(F2)\",[@Qty])"),
        "CONCAT(\"_xlfn.ANCHORARRAY(F2)\",[@Qty])"
    );
}

/// The sixth byte of these names is inside a letter.
#[test]
fn names_in_other_scripts_read_as_they_are() {
    for formula in [
        "Sheet・1!$A$1:$A$9",
        "Moyenè(A1)",
        "_xlfn.IFS(Sheet・1!A1,2)",
    ] {
        assert_eq!(
            strip_future_function_markers(formula),
            formula.replace("_xlfn.", "")
        );
    }
}

#[test]
fn let_and_lambda_parameters_read_without_xlpm() {
    assert_eq!(
        strip_future_function_markers("_xlfn.LET(_xlpm.avg,AVERAGE(C2:C11),ROUND(_xlpm.avg,1))"),
        "LET(avg,AVERAGE(C2:C11),ROUND(avg,1))"
    );
    assert_eq!(
        strip_future_function_markers("_xlfn.MAP(A1:A3,_xlfn.LAMBDA(_xlpm.v,_xlpm.v*2))"),
        "MAP(A1:A3,LAMBDA(v,v*2))"
    );
    assert_eq!(
        strip_future_function_markers("_xlfn.LET(_xlpm.x,1,\"_xlpm.x\"&_xlpm.x)"),
        "LET(x,1,\"_xlpm.x\"&x)"
    );
}

#[test]
fn flags_only_modeled_sheet_scoped_names_as_blocking_a_duplicate() {
    let sheet = r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData/></worksheet>"#;
    let (_dir, path) = open_fixture(&[
        (
            "xl/workbook.xml",
            r#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Filtered" sheetId="1" r:id="rId1"/><sheet name="Named" sheetId="2" r:id="rId2"/><sheet name="Empty" sheetId="3" r:id="rId3"/><sheet name="Closed" sheetId="4" r:id="rId4"/><sheet name="Hidden" sheetId="5" r:id="rId5"/></sheets><definedNames><definedName name="_xlnm._FilterDatabase" localSheetId="0" hidden="1">Filtered!$A$1:$B$10</definedName><definedName name="solver_adj" localSheetId="0" hidden="1">Filtered!$B$2</definedName><definedName name="Local" localSheetId="1">Named!$A$1</definedName><definedName name="Blank" localSheetId="2"></definedName><definedName name="Closed" localSheetId="3"/><definedName name="_xlnm.Criteria" localSheetId="4"/><definedName name="Quiet" localSheetId="4" hidden="1"/></definedNames></workbook>"#,
        ),
        (
            "xl/_rels/workbook.xml.rels",
            r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet3.xml"/><Relationship Id="rId4" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet4.xml"/><Relationship Id="rId5" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet5.xml"/></Relationships>"#,
        ),
        ("xl/worksheets/sheet1.xml", sheet),
        ("xl/worksheets/sheet2.xml", sheet),
        ("xl/worksheets/sheet3.xml", sheet),
        ("xl/worksheets/sheet4.xml", sheet),
        ("xl/worksheets/sheet5.xml", sheet),
    ]);
    let mut sessions = WorkbookSessions::new();
    let metadata = sessions.open(&path).unwrap();
    // The save clones hidden and _xlnm.* scoped names onto a duplicate;
    // only names the editor would model block it, empty and self-closing
    // ones too, so Duplicate never succeeds where the save then refuses.
    let flags: Vec<bool> = metadata
        .sheets
        .iter()
        .map(|sheet| sheet.has_scoped_defined_names)
        .collect();
    assert_eq!(flags, vec![false, true, true, true, false]);
    let modeled: Vec<&str> = metadata
        .defined_names
        .iter()
        .map(|defined| defined.name.as_str())
        .collect();
    assert_eq!(modeled, vec!["Local"]);
}

/// `t="d"` cells hold an ISO 8601 date (the corpus's roo_1900_base.xlsx writes
/// `2009-06-15` and `2013-04-19`); Excel reads them as serials in the
/// workbook's date system, so the cell's date format applies.
#[test]
fn iso_date_cells_read_as_serials_in_the_workbook_date_system() {
    let read = |workbook_pr: &str| {
        let workbook = format!(
            r#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">{workbook_pr}<sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>"#
        );
        let (_dir, path) = open_fixture(&[
            ("xl/workbook.xml", workbook.as_str()),
            (
                "xl/_rels/workbook.xml.rels",
                r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#,
            ),
            (
                "xl/worksheets/sheet1.xml",
                r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="d"><v>2009-06-15</v></c><c r="B1" t="d"><v>2013-04-19T12:00:00</v></c><c r="C1" t="d"><v>not a date</v></c></row></sheetData></worksheet>"#,
            ),
        ]);
        let mut sessions = WorkbookSessions::new();
        let metadata = sessions.open(&path).unwrap();
        let range = CellRange {
            start_row: 0,
            end_row: 0,
            start_column: 0,
            end_column: 2,
        };
        sessions
            .read_range(&metadata.session_id, "sheet-1", &range)
            .unwrap()
            .cells
            .into_iter()
            .map(|cell| cell.value)
            .collect::<Vec<_>>()
    };
    let values = read("");
    assert!(matches!(values[0], Some(CellValue::Number(n)) if n == 39979.0));
    assert!(matches!(values[1], Some(CellValue::Number(n)) if n == 41383.5));
    assert!(matches!(&values[2], Some(CellValue::String(text)) if &**text == "not a date"));
    let values = read(r#"<workbookPr date1904="1"/>"#);
    assert!(matches!(values[0], Some(CellValue::Number(n)) if n == 39979.0 - 1462.0));
}

/// Every cell that names a shared string gets its own copy, so one huge string named by
/// thousands of cells exhausted the WASM heap and trapped. Excel keeps at most 32,767
/// UTF-16 units in a cell; the reader cuts longer shared strings and their runs to that.
#[test]
fn oversized_shared_strings_are_cut_to_excels_cell_limit() {
    // A surrogate pair straddles the limit, so the cut falls before it.
    let plain = format!("{}\u{1F600}tail", "a".repeat(32_766));
    let first_run = "r".repeat(30_000);
    let second_run = "s".repeat(10_000);
    // One unit of room is left for a two-unit character: the run it would start is
    // dropped, not kept empty, and nothing after it is kept.
    let edge_run = "a".repeat(32_766);
    let emoji = "\u{1F600}";
    let shared = format!(
        r#"<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="4" uniqueCount="4"><si><t>{plain}</t></si><si><r><rPr><b/></rPr><t>{first_run}</t></r><r><t>{second_run}</t></r><r><t>gone</t></r></si><si><t>short</t></si><si><r><rPr><b/></rPr><t>{edge_run}</t></r><r><t>{emoji}</t></r><r><t>b</t></r></si></sst>"#
    );
    let (_dir, path) = open_fixture(&[
        (
            "xl/workbook.xml",
            r#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>"#,
        ),
        (
            "xl/_rels/workbook.xml.rels",
            r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#,
        ),
        ("xl/sharedStrings.xml", &shared),
        (
            "xl/worksheets/sheet1.xml",
            r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row></sheetData></worksheet>"#,
        ),
    ]);
    let mut sessions = WorkbookSessions::new();
    let metadata = sessions.open(&path).unwrap();
    let sheet_id = metadata.sheets[0].id.clone();
    let range = CellRange {
        start_row: 0,
        end_row: 0,
        start_column: 0,
        end_column: 3,
    };
    let result = loop {
        let result = sessions
            .read_range(&metadata.session_id, &sheet_id, &range)
            .unwrap();
        if result.indexing_complete {
            break result;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
    };
    let text = |column: usize| match &result.cells[column].value {
        Some(CellValue::String(text)) => text.to_string(),
        other => panic!("column {column}: {other:?}"),
    };
    assert_eq!(text(0), "a".repeat(32_766));
    assert_eq!(text(1), format!("{first_run}{}", "s".repeat(2_767)));
    assert_eq!(text(2), "short");
    let runs = result.cells[1].rich.as_ref().unwrap();
    assert_eq!(runs.len(), 2);
    assert!(runs[0].bold);
    assert_eq!(runs[0].text, first_run);
    assert_eq!(runs[1].text, "s".repeat(2_767));
    assert_eq!(text(3), edge_run);
    let edge_runs = result.cells[3].rich.as_ref().unwrap();
    assert_eq!(edge_runs.len(), 1);
    assert!(edge_runs[0].bold);
    assert_eq!(edge_runs[0].text, edge_run);
}

/// Cells of one sheet, read once its index is complete.
fn indexed_cells(shared: &str, sheet_data: &str, end_column: usize) -> Vec<CellRecord> {
    let sheet = format!(
        r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>{sheet_data}</sheetData></worksheet>"#
    );
    let (_dir, path) = open_fixture(&[
        (
            "xl/workbook.xml",
            r#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>"#,
        ),
        (
            "xl/_rels/workbook.xml.rels",
            r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#,
        ),
        ("xl/sharedStrings.xml", shared),
        ("xl/worksheets/sheet1.xml", &sheet),
    ]);
    let mut sessions = WorkbookSessions::new();
    let metadata = sessions.open(&path).unwrap();
    let sheet_id = metadata.sheets[0].id.clone();
    let range = CellRange {
        start_row: 0,
        end_row: metadata.sheets[0].row_count.saturating_sub(1),
        start_column: 0,
        end_column,
    };
    loop {
        let result = sessions
            .read_range(&metadata.session_id, &sheet_id, &range)
            .unwrap();
        if result.indexing_complete {
            break result.cells;
        }
        std::thread::sleep(std::time::Duration::from_millis(5));
    }
}

fn cell_text(cell: &CellRecord) -> String {
    match &cell.value {
        Some(CellValue::String(text)) => text.to_string(),
        other => panic!("{other:?}"),
    }
}

/// Each cell naming a shared string used to get its own copy: 150,000 cells naming one
/// 32,767-character string took gigabytes and trapped the worker. They share it now.
#[test]
fn cells_naming_one_shared_string_share_its_text_and_runs() {
    let shared = r#"<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="2" uniqueCount="1"><si><r><rPr><b/></rPr><t>bold</t></r><r><t xml:space="preserve"> plain</t></r></si></sst>"#;
    let cells = indexed_cells(
        shared,
        r#"<row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>0</v></c></row>"#,
        0,
    );
    let (Some(CellValue::String(first)), Some(CellValue::String(second))) =
        (&cells[0].value, &cells[1].value)
    else {
        panic!("{cells:?}");
    };
    assert_eq!(&**first, "bold plain");
    assert!(std::sync::Arc::ptr_eq(first, second));
    let (Some(first_runs), Some(second_runs)) = (&cells[0].rich, &cells[1].rich) else {
        panic!("{cells:?}");
    };
    assert!(std::sync::Arc::ptr_eq(first_runs, second_runs));
}

/// A shared string's runs always spell its value: text before the first run counts as an
/// unformatted run, escapes decode run by run, and a run without text is dropped.
#[test]
fn shared_string_runs_spell_the_cell_value() {
    let long = "a".repeat(32_767);
    let empty_runs = r#"<r><rPr><b/></rPr><t></t></r>"#.repeat(1_000);
    let shared = format!(
        r#"<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="4" uniqueCount="4"><si><t>{long}</t><r><rPr><b/></rPr><t>Z</t></r></si><si><r><t>x_x00</t></r><r><rPr><b/></rPr><t>41_y</t></r></si><si><t>a</t>{empty_runs}</si><si><t xml:space="preserve">lead </t><r><rPr><i/></rPr><t>tail</t></r></si></sst>"#
    );
    let cells = indexed_cells(
        &shared,
        r#"<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" t="s"><v>2</v></c><c r="D1" t="s"><v>3</v></c></row>"#,
        3,
    );
    for cell in &cells {
        if let Some(runs) = &cell.rich {
            let spelled: String = runs.iter().map(|run| run.text.as_str()).collect();
            assert_eq!(spelled, cell_text(cell), "column {}", cell.column);
            assert!(runs.iter().all(|run| !run.text.is_empty()));
        }
    }
    // the cut keeps only the plain text: nothing bold is left
    assert_eq!(cell_text(&cells[0]), long);
    assert!(cells[0].rich.is_none());
    assert_eq!(cell_text(&cells[2]), "a");
    assert!(cells[2].rich.is_none());
    let runs = cells[3].rich.as_ref().unwrap();
    assert_eq!(cell_text(&cells[3]), "lead tail");
    assert_eq!(runs.len(), 2);
    assert!(!runs[0].italic && runs[1].italic);
}

#[test]
fn imports_excel_above_average_attributes() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../../../fixtures/sheets/13-cf-cell-rules.xlsx");
    let mut archive = ZipArchive::new(File::open(path).unwrap()).unwrap();
    let mut xml = String::new();
    archive
        .by_name("xl/worksheets/sheet1.xml")
        .unwrap()
        .read_to_string(&mut xml)
        .unwrap();
    let rules = conditional_rules_of(&xml);
    let averages = rules
        .iter()
        .filter(|rule| rule.rule_type == "aboveAverage")
        .map(|rule| serde_json::to_value(rule).unwrap())
        .collect::<Vec<_>>();
    assert_eq!(averages.len(), 2);
    assert_eq!(averages[0]["aboveAverage"], true);
    assert_eq!(averages[0]["equalAverage"], false);
    assert_eq!(averages[0]["stdDev"], 0);
    assert_eq!(averages[1]["aboveAverage"], false);
    assert_eq!(averages[1]["stdDev"], 1);
}

#[test]
fn a_format_of_the_extension_list_alone_comes_after_those_of_the_sheet() {
    let rules = conditional_rules_of(
        r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>
<conditionalFormatting sqref="B1"><cfRule type="dataBar" priority="1"><dataBar><cfvo type="min"/><cfvo type="max"/><color rgb="FF638EC6"/></dataBar><extLst><ext uri="{B025F937-C7B1-47D3-B67F-A62EFF666E3E}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:id>{1}</x14:id></ext></extLst></cfRule></conditionalFormatting>
<extLst><ext uri="{78C0D931-6437-407d-A8EE-F0AAD7539E65}" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main"><x14:conditionalFormattings>
<x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:cfRule type="dataBar" priority="1" id="{1}"><x14:dataBar/></x14:cfRule><xm:sqref>B1</xm:sqref></x14:conditionalFormatting>
<x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:cfRule type="expression" priority="3" stopIfTrue="1" id="{2}"><xm:f>A1&lt;&gt;Data!B1</xm:f><x14:dxf><font><b/></font><fill><patternFill><bgColor theme="4"/></patternFill></fill></x14:dxf></x14:cfRule><xm:sqref>A1:A3 C1</xm:sqref></x14:conditionalFormatting>
<x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:cfRule type="iconSet" priority="2" id="{3}"><x14:iconSet showValue="0" custom="1"><x14:cfvo type="percent"><xm:f>0</xm:f></x14:cfvo><x14:cfvo type="num" gte="0"><xm:f>5</xm:f></x14:cfvo><x14:cfvo type="formula"><xm:f>$D$1</xm:f></x14:cfvo><x14:cfIcon iconSet="3Flags" iconId="1"/></x14:iconSet></x14:cfRule><xm:sqref>D1:D3</xm:sqref></x14:conditionalFormatting>
<x14:conditionalFormatting xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main"><x14:cfRule type="expression" priority="4" id="{4}"><xm:f>A1</xm:f></x14:cfRule><xm:sqref>A:A</xm:sqref></x14:conditionalFormatting>
</x14:conditionalFormattings></ext></extLst></worksheet>"#,
    );
    let rules = rules
        .iter()
        .map(|rule| serde_json::to_value(rule).unwrap())
        .collect::<Vec<_>>();
    assert_eq!(rules.len(), 3);
    assert!(rules[0].get("dxf").is_none() && rules[0].get("icons").is_none());
    let (format, icons) = (&rules[1], &rules[2]);
    assert_eq!(format["ranges"].as_array().unwrap().len(), 2);
    assert_eq!(format["formulas"], serde_json::json!(["A1<>Data!B1"]));
    assert_eq!(format["stopIfTrue"], true);
    assert_eq!(format["dxf"]["bold"], true);
    assert_eq!(format["dxf"]["fillColor"], "#4F81BD");
    assert_eq!(icons["priority"], 2);
    assert_eq!(icons["showValue"], false);
    assert_eq!(
        icons["cfvos"][1],
        serde_json::json!({"kind": "num", "value": "5", "gte": false})
    );
    assert_eq!(
        icons["icons"],
        serde_json::json!([{"set": "3Flags", "id": 1}])
    );
}

#[test]
fn parses_distributed_alignment_with_justify_last_line() {
    let (_dir, path) = open_fixture(&[
        (
            "xl/workbook.xml",
            r#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>"#,
        ),
        (
            "xl/_rels/workbook.xml.rels",
            r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#,
        ),
        (
            "xl/styles.xml",
            r#"<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<fonts count="1"><font><sz val="11"/></font></fonts>
<fills count="1"><fill><patternFill patternType="none"/></fill></fills>
<borders count="1"><border/></borders>
<cellXfs count="3"><xf/><xf applyAlignment="1"><alignment horizontal="distributed" vertical="distributed" indent="2" justifyLastLine="1"/></xf><xf applyAlignment="1"><alignment horizontal="distributed"/></xf></cellXfs>
</styleSheet>"#,
        ),
        (
            "xl/worksheets/sheet1.xml",
            r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<sheetData><row r="1"><c r="A1" s="1" t="str"><v>text</v></c></row></sheetData>
</worksheet>"#,
        ),
    ]);

    let mut sessions = WorkbookSessions::new();
    let metadata = sessions.open(&path).unwrap();
    assert!(!metadata.styles[0].justify_last_line);
    let distributed = &metadata.styles[1];
    assert!(distributed.justify_last_line);
    assert_eq!(
        distributed.horizontal_alignment.as_deref(),
        Some("distributed")
    );
    assert_eq!(
        distributed.vertical_alignment.as_deref(),
        Some("distributed")
    );
    assert_eq!(distributed.indent, Some(2));
    assert!(!metadata.styles[2].justify_last_line);
}

/// Real drawing parts, both ordinary and grouped, with the same picture source.
fn linked_picture_fixture(blip: &str) -> (tempfile::TempDir, PathBuf) {
    let pic = format!(
        r#"<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="1" name="Linked picture"/></xdr:nvPicPr><xdr:blipFill><a:blip {blip}/></xdr:blipFill><xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm></xdr:spPr></xdr:pic>"#
    );
    let anchor = |body: &str| {
        format!(
            r#"<xdr:oneCellAnchor><xdr:from><xdr:col>2</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>3</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:from><xdr:ext cx="914400" cy="914400"/>{body}<xdr:clientData/></xdr:oneCellAnchor>"#
        )
    };
    let group = format!(
        r#"<xdr:grpSp><xdr:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/><a:chOff x="0" y="0"/><a:chExt cx="914400" cy="914400"/></a:xfrm></xdr:grpSpPr>{pic}</xdr:grpSp>"#
    );
    let drawing = format!(
        r#"<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">{}{}</xdr:wsDr>"#,
        anchor(&pic),
        anchor(&group)
    );
    open_fixture(&[
        (
            "xl/workbook.xml",
            r#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>"#,
        ),
        (
            "xl/_rels/workbook.xml.rels",
            r#"<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#,
        ),
        (
            "xl/worksheets/sheet1.xml",
            r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetData><row r="1"><c r="A1"><v>7</v></c></row></sheetData><drawing r:id="rId1"/></worksheet>"#,
        ),
        (
            "xl/worksheets/_rels/sheet1.xml.rels",
            r#"<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/></Relationships>"#,
        ),
        ("xl/drawings/drawing1.xml", &drawing),
        (
            "xl/drawings/_rels/drawing1.xml.rels",
            r#"<Relationships><Relationship Id="remote" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="https://example.com/picture.png" TargetMode="External"/><Relationship Id="local" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image1.png"/></Relationships>"#,
        ),
        ("xl/media/image1.png", "image bytes"),
    ])
}

fn assert_linked_picture_media(blip: &str, media: Option<&str>) {
    let (_dir, path) = linked_picture_fixture(blip);
    let mut sessions = WorkbookSessions::new();
    let metadata = sessions.open(&path).unwrap();
    assert_eq!(metadata.visuals.len(), 2);
    for visual in &metadata.visuals {
        assert_eq!(visual.kind, "image");
        assert_eq!(visual.media_path.as_deref(), media);
        assert_eq!(visual.media_type.as_deref(), media.map(|_| "image/png"));
        assert_eq!((visual.anchor.from_row, visual.anchor.from_column), (3, 2));
        assert_eq!(
            visual.drawing_path.as_deref(),
            Some("xl/drawings/drawing1.xml")
        );
    }
}

#[test]
fn external_embed_pictures_open_without_package_media() {
    assert_linked_picture_media(r#"r:embed="remote""#, None);
}

#[test]
fn link_only_pictures_open_without_package_media() {
    assert_linked_picture_media(r#"r:link="remote""#, None);
}

#[test]
fn linked_pictures_with_embedded_copies_use_package_media() {
    // Attribute order must not select the remote link ahead of the embedded copy.
    assert_linked_picture_media(
        r#"r:link="remote" r:embed="local""#,
        Some("xl/media/image1.png"),
    );
}

/// An Excel 5 dialog sheet has no cells: it keeps its tab and is marked like a chart
/// sheet, so the grid refuses cell edits there and the save keeps the part as it was.
#[test]
fn dialog_sheet_keeps_its_tab_without_cells() {
    let (_dir, path) = open_fixture(&[
        (
            "xl/workbook.xml",
            r#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Dialog1" sheetId="4" r:id="rId1"/><sheet name="Sheet1" sheetId="1" r:id="rId2"/></sheets></workbook>"#,
        ),
        (
            "xl/_rels/workbook.xml.rels",
            r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/dialogsheet" Target="dialogsheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#,
        ),
        (
            "xl/dialogsheets/sheet1.xml",
            r#"<dialogsheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetFormatPr defaultRowHeight="5.25"/><pageMargins left="0.7" right="0.7" top="0.75" bottom="0.75" header="0.3" footer="0.3"/></dialogsheet>"#,
        ),
        (
            "xl/worksheets/sheet1.xml",
            r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>8</v></c></row></sheetData></worksheet>"#,
        ),
    ]);
    let mut sessions = WorkbookSessions::new();
    let metadata = sessions.open(&path).unwrap();
    let names: Vec<&str> = metadata
        .sheets
        .iter()
        .map(|sheet| sheet.name.as_str())
        .collect();
    assert_eq!(names, ["Dialog1", "Sheet1"]);
    assert!(metadata.sheets[0].chart_sheet);
    assert!(!metadata.sheets[1].chart_sheet);
}

#[test]
fn an_empty_logical_or_error_value_is_no_value() {
    let (_dir, path) = open_fixture(&[
        (
            "xl/workbook.xml",
            r#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>"#,
        ),
        (
            "xl/_rels/workbook.xml.rels",
            r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#,
        ),
        (
            "xl/worksheets/sheet1.xml",
            r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="b"><f t="array" ref="A1">TRUE()</f><v/></c><c r="B1" t="b"><f>TRUE()</f><v></v></c><c r="C1" t="e"><f>NA()</f><v/></c><c r="D1" t="b"><v>0</v></c></row></sheetData></worksheet>"#,
        ),
    ]);
    let mut sessions = WorkbookSessions::new();
    let metadata = sessions.open(&path).unwrap();
    let range = CellRange {
        start_row: 0,
        end_row: 0,
        start_column: 0,
        end_column: 3,
    };
    let result = sessions
        .read_range(&metadata.session_id, "sheet-1", &range)
        .unwrap();
    let value = |column: usize| {
        result
            .cells
            .iter()
            .find(|cell| cell.column == column)
            .and_then(|cell| cell.value.clone())
    };
    assert!(value(0).is_none(), "{:?}", value(0));
    assert!(value(1).is_none(), "{:?}", value(1));
    assert!(value(2).is_none(), "{:?}", value(2));
    assert!(matches!(value(3), Some(CellValue::Boolean(false))));
}

#[test]
fn a_tables_calculated_columns_are_told() {
    let path =
        Path::new(env!("CARGO_MANIFEST_DIR")).join("../../../../fixtures/sheets/17-tables.xlsx");
    let metadata = WorkbookSessions::new().open(&path).unwrap();
    let table = &metadata.sheets[0].tables[0];
    // Amount and Share
    assert_eq!(table.calculated_columns, [6, 7]);
    assert_eq!(table.columns.len(), 8);
}

/// A table's own filter comes in the same way; one without criteria has nothing to give. The
/// tables come from the top down.
#[test]
fn a_tables_filter_comes_as_the_file_writes_it() {
    let table = |area: &str, filter: &str| {
        format!(
            r#"<table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="T" displayName="T" ref="{area}">{filter}<tableColumns count="2"><tableColumn id="1" name="C1"/><tableColumn id="2" name="C2"/></tableColumns></table>"#
        )
    };
    let inside = r#"<filterColumn colId="0"><filters><dateGroupItem year="2026" dateTimeGrouping="year"/></filters></filterColumn><filterColumn colId="1" hiddenButton="1"/></autoFilter>"#;
    let (_dir, path) = open_fixture(&[
        (
            "xl/workbook.xml",
            r#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>"#,
        ),
        (
            "xl/_rels/workbook.xml.rels",
            r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#,
        ),
        (
            "xl/worksheets/sheet1.xml",
            r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetData/><tableParts count="2"><tablePart r:id="rId1"/><tablePart r:id="rId2"/></tableParts></worksheet>"#,
        ),
        (
            "xl/worksheets/_rels/sheet1.xml.rels",
            r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table2.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table3.xml"/></Relationships>"#,
        ),
        (
            "xl/tables/table1.xml",
            &table("A21:B29", &format!(r#"<autoFilter ref="A21:B29">{inside}"#)),
        ),
        (
            "xl/tables/table2.xml",
            &table("A1:B9", r#"<autoFilter ref="A1:B9"/>"#),
        ),
        ("xl/tables/table3.xml", &table("A11:B19", "")),
    ]);
    let metadata = WorkbookSessions::new().open(&path).unwrap();
    let filters: Vec<_> = metadata.sheets[0]
        .tables
        .iter()
        .map(|table| table.auto_filter_xml.as_str())
        .collect();
    // the second has its buttons off
    assert_eq!(filters, [r#"<autoFilter ref="A1:B9"/>"#, "", inside]);
}

/// The criteria the grid has no form for come as the file writes them, beside the shown ones.
#[test]
fn a_filters_unshown_criteria_come_as_the_file_writes_them() {
    let (_dir, path) = open_fixture(&[
        (
            "xl/workbook.xml",
            r#"<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="S" sheetId="1" r:id="rId1"/></sheets></workbook>"#,
        ),
        (
            "xl/_rels/workbook.xml.rels",
            r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#,
        ),
        (
            "xl/worksheets/sheet1.xml",
            r#"<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData><autoFilter ref="A1:E9"><filterColumn colId="0"><filters blank="1"><filter val="R&amp;D"/><dateGroupItem year="2026" dateTimeGrouping="year"/></filters></filterColumn><filterColumn colId="1"><filters><filter val="kept"/></filters></filterColumn><filterColumn colId="2" hiddenButton="1"/><filterColumn colId="3"><top10 val="3" filterVal="81"/></filterColumn></autoFilter><customSheetViews><customSheetView guid="{1}"><autoFilter ref="A1:A2"><filterColumn colId="0"><colorFilter dxfId="0"/></filterColumn></autoFilter></customSheetView></customSheetViews></worksheet>"#,
        ),
    ]);
    let mut sessions = WorkbookSessions::new();
    let metadata = sessions.open(&path).unwrap();
    let range = CellRange {
        start_row: 0,
        end_row: 0,
        start_column: 0,
        end_column: 0,
    };
    let result = sessions
        .read_range(&metadata.session_id, "sheet-1", &range)
        .unwrap();
    assert_eq!(
        result.auto_filter_xml,
        r#"<filterColumn colId="0"><filters blank="1"><filter val="R&amp;D"/><dateGroupItem year="2026" dateTimeGrouping="year"/></filters></filterColumn><filterColumn colId="1"><filters><filter val="kept"/></filters></filterColumn><filterColumn colId="2" hiddenButton="1"/><filterColumn colId="3"><top10 val="3" filterVal="81"/></filterColumn></autoFilter>"#
    );
    let shown: Vec<_> = result
        .auto_filter_columns
        .iter()
        .map(|c| c.col_id)
        .collect();
    assert_eq!(shown, [1]);
}

#[test]
fn note_picture_beside_a_header_picture() {
    let rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    let main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    let image = |name| {
        format!(
            r#"<Relationships><Relationship Id="pic" Type="{rel}/image" Target="../media/{name}.png"/></Relationships>"#
        )
    };
    let (_dir, path) = open_fixture(&[
        (
            "xl/workbook.xml",
            &format!(
                r#"<workbook xmlns="{main}" xmlns:r="{rel}"><sheets><sheet name="S" sheetId="1" r:id="sheet"/></sheets></workbook>"#
            ),
        ),
        (
            "xl/_rels/workbook.xml.rels",
            &format!(
                r#"<Relationships><Relationship Id="sheet" Type="{rel}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>"#
            ),
        ),
        (
            "xl/worksheets/sheet1.xml",
            &format!(
                r#"<worksheet xmlns="{main}" xmlns:r="{rel}"><sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>
<headerFooter><oddHeader>&amp;L&amp;G</oddHeader></headerFooter>
<legacyDrawing r:id="notes"/><legacyDrawingHF r:id="header"/></worksheet>"#
            ),
        ),
        (
            "xl/worksheets/_rels/sheet1.xml.rels",
            &format!(
                r#"<Relationships>
<Relationship Id="header" Type="{rel}/vmlDrawing" Target="../drawings/header.vml"/>
<Relationship Id="notes" Type="{rel}/vmlDrawing" Target="../drawings/notes.vml"/>
<Relationship Id="comments" Type="{rel}/comments" Target="../comments1.xml"/></Relationships>"#
            ),
        ),
        (
            "xl/comments1.xml",
            &format!(
                r#"<comments xmlns="{main}"><authors><author>Ada</author></authors><commentList><comment ref="A1" authorId="0"><text><t>Photo</t></text></comment></commentList></comments>"#
            ),
        ),
        (
            "xl/drawings/notes.vml",
            r#"<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel"><v:shape><v:fill type="frame" o:relid="pic"/><x:ClientData ObjectType="Note"><x:Row>0</x:Row><x:Column>0</x:Column></x:ClientData></v:shape></xml>"#,
        ),
        (
            "xl/drawings/header.vml",
            r#"<xml xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"><v:shape id="LH" style="width:100pt;height:50pt"><v:imagedata o:relid="pic"/></v:shape></xml>"#,
        ),
        ("xl/drawings/_rels/notes.vml.rels", &image("photo")),
        ("xl/drawings/_rels/header.vml.rels", &image("logo")),
        ("xl/media/photo.png", "photo"),
        ("xl/media/logo.png", "logo"),
    ]);
    // Relationship maps have a different iteration order on each open.
    for _ in 0..12 {
        let metadata = WorkbookSessions::new().open(&path).unwrap();
        let image = metadata.sheets[0].comments[0].image.as_ref().unwrap();
        assert_eq!(image.media_path, "xl/media/photo.png");
    }
}
