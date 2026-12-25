// SPDX-License-Identifier: Apache-2.0
use crate::archive::ArchiveEntry;
use crate::browser::{self, BytesEntry};
use crate::glad::memory_files::File;
use std::io::{Cursor, Write};
use zip::write::SimpleFileOptions;
use zip::{CompressionMethod, ZipWriter};

fn zip_of(entries: &[(&str, &str)]) -> Vec<u8> {
    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    for (name, content) in entries {
        writer.start_file(*name, options).unwrap();
        writer.write_all(content.as_bytes()).unwrap();
    }
    writer.finish().unwrap().into_inner()
}

#[test]
fn a_package_written_to_a_buffer_is_the_same_as_one_written_to_a_cursor() {
    fn package<W: Write + std::io::Seek>(target: W) -> W {
        let mut writer = ZipWriter::new(target);
        for name in ["a.xml", "b.xml"] {
            writer
                .start_file(name, SimpleFileOptions::default())
                .unwrap();
            writer.write_all(name.repeat(500).as_bytes()).unwrap();
        }
        writer.finish().unwrap()
    }
    assert_eq!(
        package(File::buffer(0)).into_bytes(),
        package(Cursor::new(Vec::new())).into_inner()
    );
}

fn build_fixture() -> Vec<u8> {
    zip_of(&[
        ("keep/a.xml", "<a>untouched</a>"),
        ("replace/b.xml", "<b>old</b>"),
        ("remove/c.xml", "<c>drop me</c>"),
    ])
}

fn entry(name: &str, content: &str) -> BytesEntry {
    BytesEntry {
        name: name.into(),
        bytes: content.as_bytes().to_vec(),
    }
}

fn names(bytes: &[u8]) -> Vec<String> {
    browser::manifest(bytes, false)
        .unwrap()
        .into_iter()
        .map(|entry| entry.name)
        .collect()
}

fn read_entry(bytes: &[u8], name: &str) -> String {
    let entries = browser::read_entries(bytes, &[name.into()], false).unwrap();
    String::from_utf8(entries[0].bytes.clone()).unwrap()
}

/// gladoffice#196: `/xl/...` entry names must open, and a save writes the
/// package back with conformant names.
#[test]
fn saves_leading_slash_source_with_canonical_names() {
    let source = zip_of(&[("/keep/a.xml", "<a/>"), (r"replace\b.xml", "<b>old</b>")]);
    assert_eq!(names(&source), ["keep/a.xml", "replace/b.xml"]);

    let saved =
        browser::save_archive(&source, &[entry("replace/b.xml", "<b>new</b>")], &[], &[]).unwrap();

    assert_eq!(names(&saved), ["keep/a.xml", "replace/b.xml"]);
    assert_eq!(read_entry(&saved, "replace/b.xml"), "<b>new</b>");
    assert_eq!(read_entry(&saved, "keep/a.xml"), "<a/>");
}

#[test]
fn saves_with_raw_copy_replacement_removal_and_addition() {
    let source = build_fixture();
    let saved = browser::save_archive(
        &source,
        &[entry("replace/b.xml", "<b>new</b>")],
        &["remove/c.xml".into()],
        &[entry("added/d.xml", "<d>added</d>")],
    )
    .unwrap();

    let before = browser::manifest(&source, false).unwrap();
    let after = browser::manifest(&saved, false).unwrap();
    assert_eq!(
        names(&source),
        ["keep/a.xml", "remove/c.xml", "replace/b.xml"]
    );
    assert_eq!(
        names(&saved),
        ["added/d.xml", "keep/a.xml", "replace/b.xml"]
    );
    let untouched = |manifest: &[ArchiveEntry]| {
        manifest
            .iter()
            .find(|e| e.name == "keep/a.xml")
            .unwrap()
            .clone()
    };
    assert_eq!(untouched(&before), untouched(&after));

    assert_eq!(read_entry(&saved, "replace/b.xml"), "<b>new</b>");
    assert_eq!(read_entry(&saved, "added/d.xml"), "<d>added</d>");
    assert_eq!(read_entry(&saved, "keep/a.xml"), "<a>untouched</a>");
    assert!(browser::read_entries(&saved, &["remove/c.xml".into()], false).is_err());
}

#[test]
fn rejects_edits_on_missing_or_conflicting_entries() {
    let source = build_fixture();
    let error =
        browser::save_archive(&source, &[entry("missing/x.xml", "<x/>")], &[], &[]).unwrap_err();
    assert!(error.to_string().contains("missing entry"));

    let error = browser::save_archive(
        &source,
        &[entry("replace/b.xml", "<b/>")],
        &["replace/b.xml".into()],
        &[],
    )
    .unwrap_err();
    assert!(error.to_string().contains("more than one edit set"));

    let error =
        browser::save_archive(&source, &[], &[], &[entry("keep/a.xml", "<a/>")]).unwrap_err();
    assert!(error.to_string().contains("already exists"));

    let error =
        browser::save_archive(&source, &[], &[], &[entry("../evil.xml", "<e/>")]).unwrap_err();
    assert!(error.to_string().contains("unsafe archive path"));
}

#[test]
fn scans_decoded_text_across_entity_references() {
    // openpyxl-style numeric entities: CJK chars encoded as &#37319;&#36141; etc.
    let source = zip_of(&[
        (
            "refs.xml",
            "<sheet><f>SUM('&#37319;&#36141;'!A1:A5)</f></sheet>",
        ),
        ("plain.xml", "<sheet><v>12</v></sheet>"),
    ]);
    let matches = browser::scan_entries(
        &source,
        &["refs.xml".into(), "plain.xml".into()],
        "\u{91c7}\u{8d2d}",
        false,
    )
    .unwrap();
    assert_eq!(matches, ["refs.xml"]);

    let ascii = browser::scan_entries(&source, &["plain.xml".into()], "12", false).unwrap();
    assert_eq!(ascii, ["plain.xml"]);
}

#[test]
fn scans_text_and_attributes_in_any_letter_case() {
    let source = zip_of(&[
        ("upper.xml", "<sheet><f>DATA!A1</f></sheet>"),
        (
            "link.xml",
            "<sheet><hyperlinks><hyperlink ref=\"A1\" location=\"Data!A1\"/></hyperlinks></sheet>",
        ),
        ("none.xml", "<sheet><f>Other!A1</f></sheet>"),
        (
            "cdata.xml",
            "<sheet><xm:f><![CDATA[Data!A2:C2]]></xm:f></sheet>",
        ),
        (
            "single.xml",
            "<sheet><cfvo type=\"formula\" val='&#68;ata!A1'/></sheet>",
        ),
    ]);
    let matches = browser::scan_entries(
        &source,
        &[
            "upper.xml".into(),
            "link.xml".into(),
            "none.xml".into(),
            "cdata.xml".into(),
            "single.xml".into(),
        ],
        "Data",
        false,
    )
    .unwrap();
    assert_eq!(
        matches,
        ["upper.xml", "link.xml", "cdata.xml", "single.xml"]
    );
}

#[test]
fn extracts_requested_entries_and_reports_manifest() {
    let source = build_fixture();
    let manifest = browser::manifest(&source, false).unwrap();
    assert_eq!(manifest.len(), 3);
    assert!(manifest.iter().all(|entry| entry.uncompressed_size > 0));

    assert_eq!(read_entry(&source, "replace/b.xml"), "<b>old</b>");
    let error = browser::read_entries(&source, &["missing.xml".into()], false).unwrap_err();
    assert!(error.to_string().contains("missing"));
}
