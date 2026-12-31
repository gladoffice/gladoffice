// SPDX-License-Identifier: Apache-2.0
use super::*;
use crate::glad::convert_formula::xls_formula;
use crate::xlsx_package::escape_xml;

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
    let elements = FormulaElements {
        source: FormulaSource::Excel,
        arrays: vec![vec![((0, 0), (1, 0))]],
        names: Default::default(),
    };
    let array = elements.of_cells(0, vec![((0, 0), "\"_x0041_\"".to_owned())]);
    assert_eq!(
        array[&(0, 0)],
        r#"<f t="array" ref="A1:A2">&quot;_x005F_x0041_&quot;</f>"#
    );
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
    let source = include_bytes!("../../../../tests/fixtures/legacy-array-formula.xls");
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

/// LibreOffice's .xls of names for a rate, a unit, a total, two ranges, the cell beside and one
/// range, each used by one cell of column D: calamine 0.39 gives the first reference of a name
/// at most.
#[test]
fn an_xls_keeps_the_formulas_that_use_names_for_more_than_one_range() {
    let source = include_bytes!("../../../../tests/fixtures/legacy-names.xls");
    let target = convert_to_xlsx_bytes(source).unwrap();
    let book = read_entry(&target, "xl/workbook.xml");
    for name in [
        r#"<definedName name="Tax">0.25</definedName>"#,
        r#"<definedName name="Unit">&quot; kg&quot;</definedName>"#,
        r#"<definedName name="Total">SUM('My data'!$A$1:$A$3)</definedName>"#,
        r#"<definedName name="TaxedTotal">Total*(1+Tax)</definedName>"#,
        r#"<definedName name="Both">('My data'!$A$1:$A$3,'My data'!$C$1:$C$3)</definedName>"#,
        r#"<definedName name="First">'My data'!$A$1:$A$3</definedName>"#,
    ] {
        assert!(book.contains(name), "{name} in {book}");
    }
    assert!(!book.contains("Beside"), "{book}");
    let sheet = read_entry(&target, "xl/worksheets/sheet1.xml");
    for cell in [
        r#"<c r="D1"><f>A1*Tax</f><v>2.5</v></c>"#,
        r#"<c r="D2"><f>Total+1</f><v>61</v></c>"#,
        r#"<c r="D3"><f>SUM(Both)</f><v>66</v></c>"#,
        "<f>A1&amp;Unit</f>",
        r#"<c r="D5"><f>TaxedTotal</f><v>75</v></c>"#,
        r#"<c r="D7"><f>SUM(First)</f><v>60</v></c>"#,
    ] {
        assert!(sheet.contains(cell), "{cell} in {sheet}");
    }
    assert!(!sheet.contains("Beside"), "{sheet}");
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

#[test]
fn binary_workbooks_keep_the_1904_epoch() {
    let source = include_bytes!("../../../../../../e2e/fixtures/conversion-matrix/matrix.xlsb");
    let mut input = ZipArchive::new(Cursor::new(source)).unwrap();
    let mut out = ZipWriter::new(Cursor::new(Vec::new()));
    for index in 0..input.len() {
        let mut entry = input.by_index(index).unwrap();
        if entry.name().unwrap() == "xl/workbook.bin" {
            let mut book = Vec::new();
            entry.read_to_end(&mut book).unwrap();
            let flags = book.windows(3).position(|w| w == [0x99, 1, 16]).unwrap() + 3;
            book[flags] |= 1;
            out.start_file("xl/workbook.bin", SimpleFileOptions::default())
                .unwrap();
            out.write_all(&book).unwrap();
        } else {
            out.raw_copy_file(entry).unwrap();
        }
    }
    let bytes = convert_to_xlsx_bytes(&out.finish().unwrap().into_inner()).unwrap();
    assert!(read_entry(&bytes, "xl/workbook.xml").contains(r#"date1904="1""#));
}

#[test]
fn a_hidden_sheet_stays_hidden() {
    use calamine::{Sheet, SheetType, SheetVisible};
    let states = [
        SheetVisible::Visible,
        SheetVisible::Hidden,
        SheetVisible::VeryHidden,
    ];
    let specs = sheet_specs(&states.map(|visible| Sheet {
        name: "Data".into(),
        typ: SheetType::WorkSheet,
        visible,
    }));
    assert_eq!(
        specs.iter().map(|sheet| sheet.state).collect::<Vec<_>>(),
        [None, Some("hidden"), Some("veryHidden")]
    );
}

#[test]
fn xlsb_future_functions_and_stored_values() {
    let path = fs::store(
        "book.xlsb",
        include_bytes!("../../../../../../e2e/fixtures/conversion-matrix/matrix.xlsb")
            .as_slice()
            .into(),
    );
    let elements = FormulaElements::of(&open_by_content(&path).unwrap(), &path);
    fs::forget(&path);
    let formulas = elements.of_cells(
        0,
        vec![
            (
                (0, 0),
                r#"User(_xlfn.CONCAT,"User(",User(_xlfn.CONCAT,"A","b"))"#.into(),
            ),
            ((1, 0), "User(unknown,1)".into()),
        ],
    );
    let sheet = worksheet_xml(&[((1, 0), Data::Int(42))], formulas, |_| None);
    assert!(
        sheet.contains(&escape_xml(
            r#"_xlfn.CONCAT("User(",_xlfn.CONCAT("A","b"))"#
        )),
        "{sheet}"
    );
    assert!(sheet.contains(r#"<c r="A2"><v>42</v></c>"#));
}

#[test]
fn a_time_and_a_duration_of_an_xlsb_are_no_dates() {
    use calamine::{ExcelDateTime, ExcelDateTimeType};
    let at = |serial, kind| Data::DateTime(ExcelDateTime::new(serial, kind, false));
    let sheet = worksheet_xml(
        &[
            ((0, 0), at(0.5, ExcelDateTimeType::DateTime)),
            ((0, 1), at(1.25, ExcelDateTimeType::TimeDelta)),
            ((0, 2), at(45351.5, ExcelDateTimeType::DateTime)),
            ((0, 3), at(45351.0, ExcelDateTimeType::DateTime)),
        ],
        HashMap::new(),
        |_| None,
    );
    for cell in [
        r#"<c r="A1" s="4"><v>0.5</v>"#,
        r#"<c r="B1" s="3"><v>1.25</v>"#,
        r#"<c r="C1" s="2">"#,
        r#"<c r="D1" s="1">"#,
    ] {
        assert!(sheet.contains(cell), "{sheet}");
    }
    let formats: Vec<_> = styles_with_times()
        .split("<cellXfs")
        .nth(1)
        .unwrap()
        .split("numFmtId=\"")
        .skip(1)
        .map(|xf| xf.split('"').next().unwrap().to_owned())
        .collect();
    assert_eq!(formats, ["0", "14", "22", "46", "21"]);
}

#[test]
fn a_formula_keeps_its_text_result_as_a_value() {
    let elements = FormulaElements {
        source: FormulaSource::Excel,
        arrays: Vec::new(),
        names: Default::default(),
    };
    let formulas = elements.of_cells(0, vec![((0, 1), "A1".into())]);
    let sheet = worksheet_xml(
        &[((0, 1), Data::String("Private".into()))],
        formulas,
        |_| None,
    );
    assert!(
        sheet.contains(r#"<c r="B1" t="str"><f>A1</f><v>Private</v></c>"#),
        "{sheet}"
    );
}
