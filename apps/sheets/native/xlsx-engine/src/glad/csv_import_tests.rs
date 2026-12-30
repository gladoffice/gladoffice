// SPDX-License-Identifier: Apache-2.0
//! The text import's rules, mirrored from `packages/xlsx-gateway/src/glad/csv-import.ts`
//! (the cases of `apps/sheets/tests/csv-import.test.ts`), and the CSV session against
//! the package it writes.
use crate::csv_import::{self, MAX_CSV_COLUMNS, MAX_CSV_ROWS};
use crate::*;

/// The rows a parse yields, trailing all-empty rows dropped as the import does.
fn rows(text: &str, delimiter: char) -> Vec<Vec<String>> {
    let mut rows = Vec::new();
    csv_import::parse_rows(text, delimiter, |row| {
        rows.push(
            (0..row.len())
                .map(|i| row.field(i).to_owned())
                .collect::<Vec<_>>(),
        );
        true
    });
    while rows
        .last()
        .is_some_and(|row: &Vec<String>| row.iter().all(String::is_empty))
    {
        rows.pop();
    }
    rows
}

fn strings(rows: &[&[&str]]) -> Vec<Vec<String>> {
    rows.iter()
        .map(|row| row.iter().map(|field| (*field).to_owned()).collect())
        .collect()
}

#[test]
fn csv_rows_parse_like_the_text_import() {
    assert_eq!(
        rows("a,\"b,1\",\"say \"\"hi\"\"\",c\r\nd,,e,", ','),
        strings(&[&["a", "b,1", "say \"hi\"", "c"], &["d", "", "e", ""]])
    );
    // a newline inside quotes stays, the byte-order mark goes
    assert_eq!(
        rows("\u{feff}name,note\nx,\"line1\nline2\"", ','),
        strings(&[&["name", "note"], &["x", "line1\nline2"]])
    );
    // CR and CRLF inside quotes become LF; a lone CR outside ends the row
    assert_eq!(
        rows("\"a\r\nb\rc\"\rd", ','),
        strings(&[&["a\nb\nc"], &["d"]])
    );
    assert_eq!(
        rows("a,b\n1,2\n", ','),
        strings(&[&["a", "b"], &["1", "2"]])
    );
    // a quote opens a quoted field only at its start; text after the closing quote
    // joins the field
    assert_eq!(
        rows("ab\"c,\"d\"e,\"\"", ','),
        strings(&[&["ab\"c", "de", ""]])
    );
    // the sep= line is not data
    assert_eq!(
        rows("sep=;\nname;qty\nApple;3\n", ';'),
        strings(&[&["name", "qty"], &["Apple", "3"]])
    );
    // blank lines inside the data stay rows; trailing ones go
    assert_eq!(rows("a\n\nb\n\n\n", ','), strings(&[&["a"], &[""], &["b"]]));
    // an unterminated quote keeps what it read
    assert_eq!(rows("a,\"bc", ','), strings(&[&["a", "bc"]]));
    // a delimiter that is not ASCII
    assert_eq!(rows("sep=¦\na¦b¦é\n", '¦'), strings(&[&["a", "b", "é"]]));
    assert!(rows("\r\n\r\n", ',').is_empty());
}

#[test]
fn the_delimiter_follows_the_shared_case_table() {
    // the table `packages/xlsx-gateway/tests/csv-delimiters.test.ts` reads too
    let table: Vec<serde_json::Value> = serde_json::from_str(include_str!(
        "../../../../../../packages/xlsx-gateway/tests/fixtures/csv-delimiters.json"
    ))
    .unwrap();
    let first = |value: &serde_json::Value| value.as_str().and_then(|text| text.chars().next());
    for case in &table {
        let found = csv_import::resolve(
            case["text"].as_str().unwrap(),
            case["decimalComma"].as_bool().unwrap(),
        );
        let expected = csv_import::CsvDelimiter {
            delimiter: first(&case["delimiter"]).unwrap(),
            alternative: first(&case["alternative"]),
            comma_decimals: case["commaDecimals"].as_bool().unwrap_or(false),
        };
        assert_eq!(found, expected, "{}", case["name"]);
    }
    let prose = "sep=;\nnotes\nhello; world\nplain text\n";
    assert_eq!(csv_import::resolve(prose, false).delimiter, ';');
    assert_eq!(
        csv_import::resolve(&prose["sep=;\n".len()..], false).delimiter,
        ','
    );
    // `separator,x` is data, not a declaration
    assert_eq!(
        csv_import::resolve("separator,x\n1,2\n", false).delimiter,
        ','
    );
    assert_eq!(
        csv_import::resolve("Notes\nhello; world; x, y\nfoo;bar", false).delimiter,
        ';'
    );
}

#[test]
fn numeric_cells_follow_the_text_import_rule() {
    use csv_import::is_numeric_cell;
    for value in [
        "0",
        "42",
        "-3.5",
        "1e3",
        "0.5",
        ".5",
        "1.",
        "-.5",
        "2E-3",
        "123456789012345",
        "0.3333333333333333",
        "0.30000000000000004",
    ] {
        assert!(is_numeric_cell(value), "{value}");
    }
    for value in [
        "007",
        "2025-06-01",
        "1,234",
        "+86",
        "",
        " 5",
        "-",
        ".",
        "1e",
        "1e+",
        "--1",
        "1234567890123456",
        "-1234567890123456",
        "12345678901234567890",
        "1e999",
        "١٢",
    ] {
        assert!(!is_numeric_cell(value), "{value}");
    }
}

/// The blank one-sheet package the page passes (`blankXlsxBuffer`), without its theme.
fn skeleton() -> Vec<u8> {
    use std::io::Write;
    let main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    let rel = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    let package_rel = "http://schemas.openxmlformats.org/package/2006/relationships";
    let ct = "application/vnd.openxmlformats-officedocument";
    let parts = [
        (
            "[Content_Types].xml",
            format!(
                r#"<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="{ct}.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="{ct}.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="{ct}.spreadsheetml.styles+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="{ct}.spreadsheetml.sharedStrings+xml"/></Types>"#
            ),
        ),
        (
            "_rels/.rels",
            format!(
                r#"<Relationships xmlns="{package_rel}"><Relationship Id="rId1" Type="{rel}/officeDocument" Target="xl/workbook.xml"/></Relationships>"#
            ),
        ),
        (
            "xl/workbook.xml",
            format!(
                r#"<workbook xmlns="{main}" xmlns:r="{rel}"><sheets><sheet name="Data" sheetId="1" r:id="rId1"/></sheets></workbook>"#
            ),
        ),
        (
            "xl/_rels/workbook.xml.rels",
            format!(
                r#"<Relationships xmlns="{package_rel}"><Relationship Id="rId1" Type="{rel}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId3" Type="{rel}/styles" Target="styles.xml"/><Relationship Id="rId4" Type="{rel}/sharedStrings" Target="sharedStrings.xml"/></Relationships>"#
            ),
        ),
        (
            "xl/styles.xml",
            format!(
                r#"<styleSheet xmlns="{main}"><fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>"#
            ),
        ),
        (
            "xl/worksheets/sheet1.xml",
            format!(
                r#"<worksheet xmlns="{main}"><dimension ref="A1:A1"/><sheetData></sheetData></worksheet>"#
            ),
        ),
        (
            "xl/sharedStrings.xml",
            format!(r#"<sst xmlns="{main}" count="0" uniqueCount="0"></sst>"#),
        ),
    ];
    let mut writer = zip::ZipWriter::new(std::io::Cursor::new(Vec::new()));
    for (name, xml) in parts {
        writer
            .start_file(name, zip::write::SimpleFileOptions::default())
            .unwrap();
        writer.write_all(xml.as_bytes()).unwrap();
    }
    writer.finish().unwrap().into_inner()
}

fn read_all(sessions: &mut WorkbookSessions, session: &str, sheet: &SheetMetadata) -> String {
    let range = CellRange {
        start_row: 0,
        end_row: sheet.row_count.saturating_sub(1),
        start_column: 0,
        end_column: sheet.column_count.saturating_sub(1),
    };
    let result = sessions.read_range(session, &sheet.id, &range).unwrap();
    serde_json::to_string(&serde_json::json!({
        "cells": result.cells,
        "rows": result.rows,
        "indexedThroughRow": result.indexed_through_row,
        "complete": result.indexing_complete,
    }))
    .unwrap()
}

#[test]
fn a_csv_session_reads_like_its_own_package() {
    let csv = "Item,Qty,Note\n\"A, large\",007,\"two\nlines\"\nB,42,_x0041_ \u{1}\r\n\n,-0,1e3\nC,.5,=SUM(B2:B3)\n,,\n";
    let mut sessions = WorkbookSessions::new();
    let opened = sessions
        .open_csv(
            csv.as_bytes(),
            skeleton(),
            "data.xlsx",
            None,
            "en",
            None,
            None,
        )
        .unwrap();
    assert_eq!(
        (opened.truncated_rows, opened.truncated_columns),
        (0, false)
    );
    let sheet = &opened.metadata.sheets[0];
    assert_eq!(
        (sheet.name.as_str(), sheet.row_count, sheet.column_count),
        ("Data", 6, 3)
    );
    let direct = read_all(&mut sessions, &opened.metadata.session_id, sheet);

    // the package the session saves holds the same sheet
    let (package, name) = sessions.source(&opened.metadata.session_id).unwrap();
    assert_eq!(package, opened.bytes);
    assert_eq!(name, "data.xlsx");
    let reopened = sessions
        .open_bytes(opened.bytes.to_vec(), "data.xlsx", "en", None)
        .unwrap();
    let parsed_sheet = &reopened.metadata_sheet();
    assert_eq!(
        (
            parsed_sheet.row_count,
            parsed_sheet.column_count,
            parsed_sheet.source_xml_bytes
        ),
        (sheet.row_count, sheet.column_count, sheet.source_xml_bytes)
    );
    let parsed = read_all(&mut sessions, &reopened.session_id, parsed_sheet);
    assert_eq!(direct, parsed);
    // the cells themselves: text stays text, numbers are numbers
    assert!(direct.contains(r#""value":"007""#), "{direct}");
    assert!(
        direct.contains(r#""value":42.0"#) || direct.contains(r#""value":42"#),
        "{direct}"
    );
    assert!(direct.contains(r#""value":"=SUM(B2:B3)""#), "{direct}");
    assert!(direct.contains(r#""value":"_x0041_ \u0001""#), "{direct}");

    // an empty CSV opens as an empty sheet
    let empty = sessions
        .open_csv(
            b"\r\n\r\n",
            skeleton(),
            "empty.xlsx",
            None,
            "en",
            None,
            None,
        )
        .unwrap();
    let sheet = &empty.metadata.sheets[0];
    assert_eq!((sheet.row_count, sheet.column_count), (1, 1));
    let reopened = sessions
        .open_bytes(empty.bytes.to_vec(), "empty.xlsx", "en", None)
        .unwrap();
    assert_eq!(
        read_all(&mut sessions, &empty.metadata.session_id, sheet),
        read_all(
            &mut sessions,
            &reopened.session_id,
            reopened.metadata_sheet()
        )
    );

    // a pinned tab keeps comma-heavy fields whole
    let tsv = "Entry\tGene names\nP38398\tBRCA1, RNF3, c.1125dupT\n";
    let pinned = sessions
        .open_csv(
            tsv.as_bytes(),
            skeleton(),
            "genes.xlsx",
            Some('\t'),
            "en",
            None,
            None,
        )
        .unwrap();
    assert_eq!(pinned.metadata.sheets[0].column_count, 2);
}

#[test]
fn a_csv_field_past_excels_cell_limit_is_kept_whole() {
    // a CSV saved in place writes every cell back: an untouched cell must keep its text
    let long = format!("{}Z", "a".repeat(32_767));
    let csv = format!("{long}\n");
    let mut sessions = WorkbookSessions::new();
    let opened = sessions
        .open_csv(
            csv.as_bytes(),
            skeleton(),
            "long.xlsx",
            None,
            "en",
            None,
            None,
        )
        .unwrap();
    let sheet = &opened.metadata.sheets[0];
    let direct = read_all(&mut sessions, &opened.metadata.session_id, sheet);
    assert!(
        direct.contains(&format!(r#""value":"{long}""#)),
        "the whole text"
    );
}

#[test]
fn rows_and_columns_past_excels_limits_are_cut_and_counted() {
    let mut csv = String::with_capacity((MAX_CSV_ROWS + 3) * 4);
    for row in 0..MAX_CSV_ROWS + 3 {
        csv.push_str(&format!("{}\n", row % 10));
    }
    csv.push_str("\n\n");
    let mut sessions = WorkbookSessions::new();
    let opened = sessions
        .open_csv(
            csv.as_bytes(),
            skeleton(),
            "long.xlsx",
            None,
            "en",
            None,
            None,
        )
        .unwrap();
    assert_eq!(
        (opened.truncated_rows, opened.truncated_columns),
        (3, false)
    );
    let sheet = &opened.metadata.sheets[0];
    assert_eq!(sheet.row_count, MAX_CSV_ROWS);
    let last = sessions
        .read_range(
            &opened.metadata.session_id,
            &sheet.id,
            &CellRange {
                start_row: MAX_CSV_ROWS - 1,
                end_row: MAX_CSV_ROWS - 1,
                start_column: 0,
                end_column: 0,
            },
        )
        .unwrap();
    assert_eq!(last.cells.len(), 1);
    assert!(
        matches!(last.cells[0].value, Some(CellValue::Number(n)) if n == ((MAX_CSV_ROWS - 1) % 10) as f64)
    );

    let wide = format!("{}x\n1\n", ",".repeat(MAX_CSV_COLUMNS));
    let opened = sessions
        .open_csv(
            wide.as_bytes(),
            skeleton(),
            "wide.xlsx",
            None,
            "en",
            None,
            None,
        )
        .unwrap();
    assert_eq!((opened.truncated_rows, opened.truncated_columns), (0, true));
    assert_eq!(opened.metadata.sheets[0].column_count, 1);
    // empty fields past the last column cut nothing
    let padded = format!("a{}\n", ",".repeat(MAX_CSV_COLUMNS + 5));
    let opened = sessions
        .open_csv(
            padded.as_bytes(),
            skeleton(),
            "padded.xlsx",
            None,
            "en",
            None,
            None,
        )
        .unwrap();
    assert!(!opened.truncated_columns);
}

#[test]
fn csv_input_is_utf8_within_the_limits() {
    let mut sessions = WorkbookSessions::new();
    assert!(
        sessions
            .open_csv(
                &[0xff, 0xfe, 0x00],
                skeleton(),
                "bad.xlsx",
                None,
                "en",
                None,
                None
            )
            .is_err()
    );
    // more cells than the browser can hold: refused before they are read in
    let row = format!("{}\n", "1,".repeat(10_000));
    let csv = row.repeat(csv_import::MAX_CSV_CELLS / 10_000 + 1);
    let refused = sessions
        .open_csv(
            csv.as_bytes(),
            skeleton(),
            "many.xlsx",
            None,
            "en",
            None,
            None,
        )
        .err()
        .map(|error| error.to_string());
    assert!(refused.is_some_and(|message| message.contains("cells")));
    // a refused CSV leaves no session behind
    assert!(sessions.sessions.is_empty());
}

/// Each cell of a CSV opened in Germany (and of the package it saves) as its value and style.
fn german_cells(csv: &str) -> Vec<(serde_json::Value, serde_json::Value)> {
    let region = csv_import::CsvRegion::new(",.", Some("d.m.yyyy")).unwrap();
    region_cells(csv, Some(&region))
}

#[test]
fn the_decimal_follows_the_shared_case_table() {
    // the table `apps/sheets/tests/csv-decimal.test.ts` reads too
    let table: Vec<serde_json::Value> =
        serde_json::from_str(include_str!("../../../../tests/fixtures/csv-decimals.json")).unwrap();
    for case in &table {
        let region = case["marks"]
            .as_str()
            .and_then(|marks| csv_import::CsvRegion::new(marks, None));
        let values: Vec<_> = region_cells(case["text"].as_str().unwrap(), region.as_ref())
            .into_iter()
            .map(|(value, _)| value)
            .collect();
        let expected = case["values"].as_array().unwrap();
        assert_eq!(values.len(), expected.len(), "{}", case["name"]);
        for (value, want) in values.iter().zip(expected) {
            match want.as_f64() {
                Some(number) => assert_eq!(value.as_f64(), Some(number), "{}", case["name"]),
                None => assert_eq!(value, want, "{}", case["name"]),
            }
        }
    }
}

fn region_cells(
    csv: &str,
    region: Option<&csv_import::CsvRegion>,
) -> Vec<(serde_json::Value, serde_json::Value)> {
    let mut sessions = WorkbookSessions::new();
    let opened = sessions
        .open_csv(
            csv.as_bytes(),
            skeleton(),
            "de.xlsx",
            None,
            "en",
            None,
            region,
        )
        .unwrap();
    let sheet = &opened.metadata.sheets[0];
    let direct = read_all(&mut sessions, &opened.metadata.session_id, sheet);
    let reopened = sessions
        .open_bytes(opened.bytes.to_vec(), "de.xlsx", "en", None)
        .unwrap();
    assert_eq!(
        direct,
        read_all(
            &mut sessions,
            &reopened.session_id,
            reopened.metadata_sheet()
        )
    );
    let json: serde_json::Value = serde_json::from_str(&direct).unwrap();
    json["cells"]
        .as_array()
        .unwrap()
        .iter()
        .map(|cell| (cell["value"].clone(), cell["styleIndex"].clone()))
        .collect()
}

#[test]
fn region_csv_reads_numbers_and_dates_and_keeps_the_rest_text() {
    use serde_json::json;
    let cells = german_cells(
        "Datum;ID;Preis;IP;Code;Menge;Notiz;Wert\n09.03.2016;123456789012345678;1,5;192.168.1.1;007;1.234;\"1,5\";1.5\n",
    );
    let values: Vec<_> = cells[8..].iter().map(|(value, _)| value.clone()).collect();
    assert_eq!(
        values,
        [
            json!(42438.0),
            json!("123456789012345678"),
            json!(1.5),
            json!("192.168.1.1"),
            json!("007"),
            json!(1234.0),
            json!(1.5),
            json!("1.5"),
        ]
    );
    // the date takes the short date style; the rest the default one
    assert_eq!(cells[8].1, json!(1));
    assert_eq!(cells[10].1, json!(0));

    let region = |marks, date| csv_import::CsvRegion::new(marks, Some(date)).unwrap();
    let germany = region(",.", "d.m.yyyy");
    for (field, value) in [
        ("-1.234,5", Some(-1234.5)),
        (",5", Some(0.5)),
        ("1,25E-3", Some(0.00125)),
        ("2016-03-09", Some(42438.0)),
        ("9.3.16", Some(42438.0)),
        ("1.1.1900", Some(1.0)),
        ("31.2.2016", None),
        ("9.3", None),
        ("1,5%", None),
        ("+49", None),
        ("", None),
    ] {
        assert_eq!(germany.value(field).map(|(v, _)| v), value, "{field}");
    }
    let france = region(",\u{202f}", "dd/mm/yyyy");
    assert_eq!(france.value("1 234,5").map(|(v, _)| v), Some(1234.5));
    let mexico = region(".,", "dd/mm/yyyy");
    assert_eq!(mexico.value("1,234.5").map(|(v, _)| v), Some(1234.5));
    assert_eq!(mexico.value("9/3/2016").map(|(v, _)| v), Some(42438.0));
    let japan = region(".,", "yyyy/m/d");
    assert_eq!(japan.value("16/3/9"), None);
    let kyrgyzstan = region(",\u{a0}", "yyyy-dd-mm");
    assert_eq!(
        kyrgyzstan.value("2016-09-03").map(|(v, _)| v),
        Some(42438.0)
    );
}

#[test]
fn region_csv_does_not_split_at_a_decimal_comma() {
    let cells = german_cells("Netto;Brutto\n1,50;1,79\n2,50;2,98\n");
    assert_eq!(cells.len(), 6);
    assert_eq!(cells[2].0, serde_json::json!(1.5));
    // a comma between words still delimits; the quoted decimal Save as CSV writes is read
    let cells = german_cells("Name,Note,Preis\nAda,paid; receipt sent,\"1,5\"\nBob,pending,2\n");
    assert_eq!(cells.len(), 9);
    assert_eq!(cells[5].0, serde_json::json!(1.5));
    // a single column of decimals stays one column (an ambiguous file)
    let cells = german_cells("Preis\n1,50\n2,75\n");
    assert_eq!(cells.len(), 3);
    assert_eq!(cells[2].0, serde_json::json!(2.75));
    // a `sep=` line still names the delimiter
    let cells = german_cells("sep=|\nName|Preis\nApfel|1,50\n");
    assert_eq!(cells[3].0, serde_json::json!(1.5));
}

#[test]
fn region_csv_takes_the_amounts_it_is_given() {
    let marks = ".,\n£5.50\t5.5\t2\n(45.00)\t-45\t0\n";
    let region = csv_import::CsvRegion::new(marks, None).unwrap();
    let cells = region_cells("£5.50\t(45.00)\t£6\t3/9/2016\n", Some(&region));
    let cell = |value, style| (value, serde_json::json!(style));
    assert_eq!(
        cells,
        [
            cell(serde_json::json!(5.5), 2),
            cell(serde_json::json!(-45.0), 0),
            cell(serde_json::json!("£6"), 0),
            // without a short date (en-US) a date stays text
            cell(serde_json::json!("3/9/2016"), 0),
        ]
    );
}

#[test]
fn region_csv_keeps_the_groups_of_a_number_in_its_style() {
    let region = csv_import::CsvRegion::new(".,", None).unwrap();
    for (field, value) in [
        ("1,234", (1234.0, Some(2))),
        ("-1,234.5", (-1234.5, Some(3))),
        // the format would hide a decimal
        ("1,234.567", (1234.567, None)),
        ("1,234e2", (123_400.0, None)),
        ("1234", (1234.0, None)),
    ] {
        assert_eq!(region.value(field), Some(value), "{field}");
    }
}

#[test]
fn region_csv_splits_integers_at_the_comma() {
    let cells = german_cells("1,2,3\n4,5,6\n");
    assert_eq!(cells.len(), 6);
    assert_eq!(cells[5].0, serde_json::json!(6.0));
    let region = csv_import::CsvRegion::new(",.", Some("d.m.yyyy")).unwrap();
    let open = |pinned: Option<char>| {
        WorkbookSessions::new()
            .open_csv(
                b"1,5\n2,5\n",
                skeleton(),
                "de.xlsx",
                pinned,
                "en",
                None,
                Some(&region),
            )
            .unwrap()
    };
    let ambiguous = open(None);
    assert_eq!(ambiguous.delimiter.delimiter, ';');
    assert_eq!(ambiguous.delimiter.alternative, Some(','));
    assert_eq!(ambiguous.metadata.sheets[0].column_count, 1);
    // the notice's other reading, pinned: two columns, nothing left to offer
    let reopened = open(Some(','));
    assert_eq!(reopened.delimiter.delimiter, ',');
    assert_eq!(reopened.delimiter.alternative, None);
    assert_eq!(reopened.metadata.sheets[0].column_count, 2);
}

impl WorkbookMetadata {
    fn metadata_sheet(&self) -> &SheetMetadata {
        &self.sheets[0]
    }
}

#[test]
fn region_csv_reads_the_word_after_the_year() {
    let bg = csv_import::CsvRegion::new(",\u{a0}\tг.", Some("d.mm.yyyy.")).unwrap();
    let csv = "9.3.2016 г.;9.3.2016\u{a0}г.;9.3.2016г.;9.3.2016\u{202f}г.";
    let cells = region_cells(csv, Some(&bg));
    assert_eq!(cells.len(), 4);
    for (value, style) in cells {
        assert_eq!(value, 42438.0);
        assert_eq!(style, 1);
    }
    for text in ["9.3.2016 x.", "9.3.2016 г", "2016-03-09 г."] {
        assert_eq!(bg.value(text), None);
    }
}
