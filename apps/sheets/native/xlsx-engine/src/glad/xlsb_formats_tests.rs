// SPDX-License-Identifier: Apache-2.0
use std::io::{Cursor, Read, Write};

use zip::write::SimpleFileOptions;
use zip::{ZipArchive, ZipWriter};

use super::*;
use crate::convert::convert_to_xlsx_bytes;

fn record(kind: u16, body: &[u8]) -> Vec<u8> {
    let mut bytes = match kind {
        0..0x80 => vec![kind as u8],
        _ => vec![kind as u8 | 0x80, (kind >> 7) as u8],
    };
    let mut length = body.len();
    while length > 0x7F {
        bytes.push(length as u8 | 0x80);
        length >>= 7;
    }
    bytes.push(length as u8);
    bytes.extend(body);
    bytes
}

fn text(value: &str) -> Vec<u8> {
    let units: Vec<u16> = value.encode_utf16().collect();
    let mut bytes = (units.len() as u32).to_le_bytes().to_vec();
    bytes.extend(units.iter().flat_map(|unit| unit.to_le_bytes()));
    bytes
}

fn format(id: u16, code: &str) -> Vec<u8> {
    record(FORMAT, &[id.to_le_bytes().to_vec(), text(code)].concat())
}

/// The tables of styles.bin; a style xf stands before the cell xfs, as in every file.
fn styles(formats: &[Vec<u8>], ids: &[u16]) -> Vec<u8> {
    let xf = |id: &u16| record(XF, &[&[0, 0][..], &id.to_le_bytes(), &[0; 12]].concat());
    [
        record(0x0116, &[]),
        record(0x0267, &(formats.len() as u32).to_le_bytes()),
        formats.concat(),
        record(0x0268, &[]),
        record(0x0272, &1_u32.to_le_bytes()),
        xf(&10),
        record(0x0273, &[]),
        record(BEGIN_CELL_XFS, &(ids.len() as u32).to_le_bytes()),
        ids.iter().flat_map(xf).collect(),
        record(END_CELL_XFS, &[]),
    ]
    .concat()
}

fn number(column: u32, style: u32, value: f64) -> Vec<u8> {
    let head = [column.to_le_bytes(), style.to_le_bytes()].concat();
    record(0x0005, &[&head[..], &value.to_le_bytes()].concat())
}

fn sheet(rows: &[Vec<u8>]) -> Vec<u8> {
    let rows = rows.iter().enumerate().flat_map(|(row, cells)| {
        let head = [&(row as u32).to_le_bytes()[..], &[0; 13]].concat();
        [record(ROW, &head), cells.clone()].concat()
    });
    [
        record(0x0081, &[]),
        record(0x0094, &[0; 16]),
        record(0x0091, &[]),
        rows.collect(),
        record(END_SHEET_DATA, &[]),
        record(0x0082, &[]),
    ]
    .concat()
}

/// An empty sheet stands for a chart sheet.
fn converted(styles: Option<Vec<u8>>, sheets: &[Vec<u8>]) -> Vec<u8> {
    let mut zip = ZipWriter::new(Cursor::new(Vec::new()));
    let mut add = |name: &str, bytes: &[u8]| {
        zip.start_file(name, SimpleFileOptions::default()).unwrap();
        zip.write_all(bytes).unwrap();
    };
    let mut book = [record(0x0083, &[]), record(0x008F, &[])].concat();
    let mut relationships = String::new();
    for (index, bytes) in sheets.iter().enumerate() {
        let number = index + 1;
        let kind = if bytes.is_empty() { "chart" } else { "work" };
        let bytes = if bytes.is_empty() {
            &[0x81, 1, 0, 0x82, 1, 0]
        } else {
            &bytes[..]
        };
        let head = [0_u32.to_le_bytes(), (number as u32).to_le_bytes()].concat();
        let names = [
            text(&format!("rId{number}")),
            text(&format!("Data{number}")),
        ]
        .concat();
        book.extend(record(SHEET, &[head, names].concat()));
        relationships += &format!(
            r#"<Relationship Id="rId{number}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/{kind}sheet" Target="{kind}sheets/sheet{number}.bin"/>"#
        );
        add(&format!("xl/{kind}sheets/Sheet{number}.bin"), bytes);
    }
    book.extend([record(END_SHEETS, &[]), record(0x0084, &[])].concat());
    add(WORKBOOK, &book);
    add(
        "xl/_rels/workbook.bin.rels",
        format!(
            r#"<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">{relationships}</Relationships>"#
        )
        .as_bytes(),
    );
    if let Some(styles) = styles {
        add(STYLES, &styles);
    }
    convert_to_xlsx_bytes(&zip.finish().unwrap().into_inner()).unwrap()
}

fn read(xlsx: &[u8], part: &str) -> String {
    let mut text = String::new();
    ZipArchive::new(Cursor::new(xlsx))
        .unwrap()
        .by_name(part)
        .unwrap()
        .read_to_string(&mut text)
        .unwrap();
    text
}

/// The format of a cell of the copy: a code of the file, or a built-in number.
fn shown(xlsx: &[u8], sheet: usize, cell: &str) -> String {
    let sheet = read(xlsx, &format!("xl/worksheets/sheet{sheet}.xml"));
    let sheet = roxmltree::Document::parse(&sheet).unwrap();
    let style: usize = sheet
        .descendants()
        .find(|node| node.attribute("r") == Some(cell) && node.has_tag_name("c"))
        .unwrap()
        .attribute("s")
        .map_or(0, |style| style.parse().unwrap());
    let styles = read(xlsx, "xl/styles.xml");
    let styles = roxmltree::Document::parse(&styles).unwrap();
    let all = |name: &'static str| styles.descendants().filter(move |n| n.has_tag_name(name));
    for table in ["numFmts", "cellXfs"] {
        if let Some(table) = all(table).next() {
            let children = table.children().count().to_string();
            assert_eq!(table.attribute("count"), Some(children.as_str()));
        }
    }
    let xf = all("cellXfs")
        .next()
        .unwrap()
        .children()
        .nth(style)
        .unwrap();
    let id = xf.attribute("numFmtId").unwrap();
    all("numFmt")
        .find(|node| node.attribute("numFmtId") == Some(id))
        .map_or(id, |node| node.attribute("formatCode").unwrap())
        .to_owned()
}

#[test]
fn an_xlsb_keeps_the_number_formats_of_its_cells() {
    let euro = r#"#,##0.00\ "€";[Red]\-#,##0.00\ "€""#;
    let styles = styles(
        &[
            format(164, euro),
            format(165, r"dd\.mm\.yyyy"),
            format(166, "0.0%"),
        ],
        &[0, 10, 164, 165, 14, 164],
    );
    let text_cell = [&2_u32.to_le_bytes()[..], &2_u32.to_le_bytes(), &text("n/a")].concat();
    let first = sheet(&[
        [number(0, 0, 1.5), number(1, 1, 0.125), number(3, 2, 1234.5)].concat(),
        // blank cells and a flag above the index's 24 bits
        [
            record(0x0001, &[0, 0, 0, 0, 1, 0, 0, 0]),
            number(1, 3 | 0x0100_0000, 45351.0),
            record(0x0006, &text_cell),
            number(3, 4, 45351.0),
        ]
        .concat(),
    ]);
    let second = sheet(&[number(0, 5, -3.0)]);
    let xlsx = converted(Some(styles), &[first, second]);

    assert_eq!(shown(&xlsx, 1, "A1"), "0");
    assert_eq!(shown(&xlsx, 1, "B1"), "10");
    assert_eq!(shown(&xlsx, 1, "D1"), euro);
    assert_eq!(shown(&xlsx, 1, "B2"), r"dd\.mm\.yyyy");
    assert_eq!(shown(&xlsx, 1, "C2"), euro);
    assert_eq!(shown(&xlsx, 1, "D2"), "14");
    assert_eq!(shown(&xlsx, 2, "A1"), euro);
    assert!(read(&xlsx, "xl/worksheets/sheet1.xml").contains("<v>45351</v>"));
    // what no cell format uses is left out
    assert!(!read(&xlsx, "xl/styles.xml").contains("0.0%"));
}

#[test]
fn an_xlsb_format_that_cannot_be_read_leaves_the_cell_plain() {
    let ids = [0, 164, 165, 200, 9, 44, 71];
    let formats = [
        format(164, "0\u{1}"),
        format(165, &"0".repeat(2000)),
        format(44, "\u{1}"),
    ];
    let cells = |styles: std::ops::Range<u32>| {
        sheet(&[styles
            .map(|style| number(style, style, 2.5))
            .collect::<Vec<_>>()
            .concat()])
    };
    let xlsx = converted(Some(styles(&formats, &ids)), &[cells(0..8)]);
    for cell in ["A1", "B1", "C1", "D1", "F1", "H1"] {
        assert_eq!(shown(&xlsx, 1, cell), "0", "{cell}");
    }
    assert_eq!(shown(&xlsx, 1, "E1"), "9");
    assert_eq!(shown(&xlsx, 1, "G1"), "71");

    let without_styles = converted(None, &[cells(0..2)]);
    assert_eq!(shown(&without_styles, 1, "B1"), "0");
}

#[test]
fn an_xlsb_with_a_chart_sheet_opens() {
    let xlsx = converted(None, &[Vec::new(), sheet(&[number(0, 0, 7.0)])]);
    assert!(!read(&xlsx, "xl/worksheets/sheet1.xml").contains("<c "));
    assert!(read(&xlsx, "xl/worksheets/sheet2.xml").contains("<v>7</v>"));
}
