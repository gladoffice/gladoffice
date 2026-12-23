// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
//! Package-level helpers shared by the readers and the byte-only archive
//! operations in `browser.rs` (manifest, entry reads, text scans, save):
//! entry-name canonicalization, relationship resolution, edit-set checks.

use std::collections::HashSet;
use std::io::{Read, Seek};

use serde::Serialize;
use zip::ZipArchive;

use crate::SidecarError;

const MAX_ENTRY_COUNT: usize = 10_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ArchiveEntry {
    pub name: String,
    pub crc32: u32,
    pub compressed_size: u64,
    pub uncompressed_size: u64,
}

/// Streams an entry through the XML parser and reports whether `needle`
/// occurs, in any letter case, in its decoded text nodes, CDATA or attribute values (a
/// hyperlink keeps its target in `location`). Constant memory: entity references are
/// decoded (openpyxl writes CJK as `&#NNNN;`), consecutive text events
/// accumulate until the enclosing element closes, and oversized runs keep a
/// sliding tail. Lets the gateway skip rewriting entries too large to patch
/// when they cannot reference the edited sheet.
pub(crate) fn entry_text_contains(
    entry: impl std::io::Read,
    needle: &str,
) -> Result<bool, SidecarError> {
    use quick_xml::events::Event;
    // Text runs are searched when the element closes; the tail keeps needle
    // matches alive across the accumulation cap.
    const RUN_CAP: usize = 1 << 20;
    let mut reader = quick_xml::Reader::from_reader(std::io::BufReader::new(entry));
    let mut buf = Vec::new();
    let needle = needle.to_lowercase();
    let needle = needle.as_str();
    let mut run = String::new();
    loop {
        let event = reader
            .read_event_into(&mut buf)
            .map_err(|error| SidecarError::Workbook(error.to_string()))?;
        match event {
            Event::Text(text) => {
                let decoded = text
                    .decode()
                    .map_err(|error| SidecarError::Workbook(error.to_string()))?;
                run.push_str(&decoded.to_lowercase());
            }
            Event::GeneralRef(reference) => {
                run.push_str(&crate::general_ref_text(&reference)?.to_lowercase());
            }
            // a sparkline source may be written as CDATA
            Event::CData(data) => {
                run.push_str(&String::from_utf8_lossy(&data).to_lowercase());
            }
            Event::Start(ref element) | Event::Empty(ref element)
                if attributes_contain(element, reader.decoder(), needle)? =>
            {
                return Ok(true);
            }
            Event::Eof => return Ok(run.contains(needle)),
            _ => {
                if run.contains(needle) {
                    return Ok(true);
                }
                run.clear();
            }
        }
        if run.len() > RUN_CAP {
            if run.contains(needle) {
                return Ok(true);
            }
            let keep = needle.len().saturating_mul(4).min(run.len());
            let mut cut = run.len() - keep;
            while !run.is_char_boundary(cut) {
                cut += 1;
            }
            run.drain(..cut);
        }
        buf.clear();
    }
}

fn attributes_contain(
    element: &quick_xml::events::BytesStart<'_>,
    decoder: quick_xml::encoding::Decoder,
    needle: &str,
) -> Result<bool, SidecarError> {
    for attribute in element.attributes() {
        let attribute = attribute.map_err(|error| SidecarError::Workbook(error.to_string()))?;
        let value = attribute
            .decoded_and_normalized_value(quick_xml::XmlVersion::Implicit1_0, decoder)
            .map_err(|error| SidecarError::Workbook(error.to_string()))?;
        if value.to_lowercase().contains(needle) {
            return Ok(true);
        }
    }
    Ok(false)
}

/// The `ref` of every array formula (`<f t="array" ref="…">`, attribute values decoded)
/// in a worksheet entry, streamed in constant memory beyond the refs themselves: the
/// browser's save of a worksheet too large to read whole refuses a value edit inside one
/// (docs/spec/editors/spreadsheet.md, Large worksheets; Codex review 13). Only a
/// SpreadsheetML `<f>` inside `<sheetData>` counts, with its own unprefixed `t` and `ref`
/// (an extension's `vendor:f` or `vendor:t` is no array), and every XML token stays under
/// the 64 MiB allocation limit (`EventBudget`, as the row reader; Codex review 14). A
/// namespace declaration spelled with a character or entity reference is refused, never
/// guessed at: the reader would not see the element it binds (Codex review 15). So are
/// a worksheet with no SpreadsheetML `<sheetData>` and an element on an unbound prefix
/// inside it: what the scan would skip, it refuses.
pub(crate) fn entry_array_ranges(entry: impl std::io::Read) -> Result<Vec<String>, SidecarError> {
    use quick_xml::events::Event;
    use quick_xml::name::{Namespace, ResolveResult};
    const MAIN: [&[u8]; 2] = [
        b"http://schemas.openxmlformats.org/spreadsheetml/2006/main",
        b"http://purl.oclc.org/ooxml/spreadsheetml/main",
    ];
    let ours = |resolved: &ResolveResult| matches!(resolved, ResolveResult::Bound(Namespace(uri)) if MAIN.contains(uri));
    let mut reader =
        quick_xml::NsReader::from_reader(crate::browser::part_stream::EventBudget::new(
            std::io::BufReader::with_capacity(64 * 1024, entry),
        ));
    let mut buf = Vec::new();
    let mut found = Vec::new();
    let mut in_data = false;
    let mut seen_data = false;
    let refuse = |what: &str| {
        Err(SidecarError::Workbook(format!(
            "This worksheet {what}; save it again from Excel before changing a value in it."
        )))
    };
    loop {
        reader.get_mut().reset();
        let (resolved, event) = reader.read_resolved_event_into(&mut buf)?;
        if let Event::Start(tag) | Event::Empty(tag) = &event {
            for attribute in tag.attributes().with_checks(false) {
                let attribute =
                    attribute.map_err(|error| SidecarError::Workbook(error.to_string()))?;
                let key = attribute.key.as_ref();
                if (key == b"xmlns" || key.starts_with(b"xmlns:"))
                    && attribute.value.contains(&b'&')
                {
                    return refuse("spells a namespace with a character reference");
                }
            }
            if in_data && matches!(resolved, ResolveResult::Unknown(_)) {
                return refuse("has an element on an undeclared prefix");
            }
        }
        match event {
            Event::Start(tag) if ours(&resolved) && tag.local_name().as_ref() == b"sheetData" => {
                in_data = true;
                seen_data = true;
            }
            Event::Empty(tag) if ours(&resolved) && tag.local_name().as_ref() == b"sheetData" => {
                seen_data = true
            }
            Event::End(tag) if ours(&resolved) && tag.local_name().as_ref() == b"sheetData" => {
                in_data = false
            }
            Event::Start(tag) | Event::Empty(tag)
                if in_data && ours(&resolved) && tag.local_name().as_ref() == b"f" =>
            {
                let mut array = false;
                let mut range = None;
                for attribute in tag.attributes().with_checks(false) {
                    let attribute =
                        attribute.map_err(|error| SidecarError::Workbook(error.to_string()))?;
                    if attribute.key.prefix().is_some() {
                        continue;
                    }
                    let value = attribute.decoded_and_normalized_value(
                        quick_xml::XmlVersion::Implicit1_0,
                        reader.decoder(),
                    )?;
                    match attribute.key.local_name().as_ref() {
                        b"t" => array = value == "array",
                        b"ref" => range = Some(value.into_owned()),
                        _ => {}
                    }
                }
                if let (true, Some(range)) = (array, range) {
                    found.push(range);
                }
            }
            Event::Eof if !seen_data => return refuse("has no SpreadsheetML sheetData"),
            Event::Eof => return Ok(found),
            _ => {}
        }
        buf.clear();
    }
}

pub(crate) fn validate_edit_sets(
    source_names: &HashSet<&str>,
    replacements: &[&str],
    removals: &[&str],
    additions: &[&str],
) -> Result<(), SidecarError> {
    let mut seen: HashSet<&str> = HashSet::new();
    let edited = replacements
        .iter()
        .chain(removals)
        .chain(additions)
        .copied();
    for name in edited {
        if !seen.insert(name) {
            return Err(SidecarError::InvalidRequest(format!(
                "Entry {name} appears in more than one edit set."
            )));
        }
        if !is_safe_entry_name(name) {
            return Err(SidecarError::InvalidRequest(format!(
                "Entry {name} has an unsafe archive path."
            )));
        }
    }
    for replacement in replacements {
        if !source_names.contains(replacement) {
            return Err(SidecarError::InvalidRequest(format!(
                "Cannot replace missing entry {replacement}."
            )));
        }
    }
    for removal in removals {
        if !source_names.contains(removal) {
            return Err(SidecarError::InvalidRequest(format!(
                "Cannot remove missing entry {removal}."
            )));
        }
    }
    for addition in additions {
        if source_names.contains(addition) {
            return Err(SidecarError::InvalidRequest(format!(
                "Cannot add entry {addition} — it already exists."
            )));
        }
    }
    if source_names.len() + additions.len() > MAX_ENTRY_COUNT {
        return Err(SidecarError::InvalidRequest(
            "Saving would exceed the archive entry limit.".into(),
        ));
    }
    Ok(())
}

fn is_safe_entry_name(name: &str) -> bool {
    !name.is_empty() && canonical_entry_name(name).as_deref() == Some(name)
}

pub(crate) fn resolve_relationship_target(
    source_path: &str,
    target: &str,
) -> Result<String, SidecarError> {
    let target = target.trim();
    let target = target
        .split_once('#')
        .map(|(path, _)| path)
        .unwrap_or(target);
    let decoded = crate::xml_util::decode_uri_path(target)?;
    if decoded.is_empty()
        || decoded.contains('\0')
        || decoded.starts_with("//")
        || decoded.starts_with('\\')
        || has_uri_scheme(&decoded)
    {
        return Err(SidecarError::Workbook(
            "OOXML relationship target is malformed or unsafe.".into(),
        ));
    }
    let source = source_path.replace('\\', "/");
    let mut parts: Vec<String> = if decoded.starts_with('/') {
        Vec::new()
    } else {
        let mut source_parts: Vec<&str> = source
            .split('/')
            .filter(|segment| !segment.is_empty() && *segment != ".")
            .collect();
        source_parts.pop();
        source_parts.into_iter().map(str::to_owned).collect()
    };
    for segment in decoded.replace('\\', "/").split('/') {
        match segment {
            "" | "." => {}
            ".." => {
                if parts.pop().is_none() {
                    return Err(SidecarError::Workbook(
                        "OOXML relationship escapes the package.".into(),
                    ));
                }
            }
            value => parts.push(value.to_owned()),
        }
    }
    if parts.is_empty() {
        return Err(SidecarError::Workbook(
            "OOXML relationship target is malformed or unsafe.".into(),
        ));
    }
    Ok(parts.join("/"))
}

fn has_uri_scheme(value: &str) -> bool {
    let mut characters = value.chars();
    let Some(first) = characters.next() else {
        return false;
    };
    if !first.is_ascii_alphabetic() {
        return false;
    }
    for character in characters {
        if character == ':' {
            return true;
        }
        if !(character.is_ascii_alphanumeric() || matches!(character, '+' | '-' | '.')) {
            return false;
        }
    }
    false
}

/// The package-relative form of a ZIP entry name: '\' separators, a leading
/// '/', `./` and empty segments are producer quirks Excel tolerates
/// (gladoffice#196 shipped `/xl/workbook.xml`). None only when the name
/// escapes the package root, which is the one case worth rejecting since
/// entries are never extracted onto the filesystem.
pub(crate) fn canonical_entry_name(raw: &str) -> Option<String> {
    if raw.contains('\0') {
        return None;
    }
    let mut segments: Vec<&str> = Vec::new();
    for segment in raw.split(['/', '\\']) {
        match segment {
            "" | "." => {}
            ".." => {
                segments.pop()?;
            }
            segment => segments.push(segment),
        }
    }
    let mut name = segments.join("/");
    if raw.ends_with(['/', '\\']) && !name.is_empty() {
        name.push('/');
    }
    Some(name)
}

pub(crate) fn validate_entries<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
) -> Result<(), SidecarError> {
    if archive.len() > MAX_ENTRY_COUNT {
        return Err(SidecarError::Workbook(
            "Workbook contains too many ZIP entries.".into(),
        ));
    }
    for index in 0..archive.len() {
        if canonical_entry_name(&archive.by_index_raw(index)?.name()?).is_none() {
            return Err(SidecarError::Workbook(
                "Workbook contains an unsafe ZIP path.".into(),
            ));
        }
    }
    Ok(())
}

/// Canonical name of every entry, first occurrence winning when two raw
/// names collapse to the same canonical one (matches `zip_entry` lookup).
pub(crate) fn canonical_names<R: Read + Seek>(archive: &ZipArchive<R>) -> Vec<Option<String>> {
    let mut seen = HashSet::new();
    (0..archive.len())
        .map(|index| {
            let name = canonical_entry_name(&archive.name_for_index(index)?.ok()?)?;
            (!name.is_empty() && seen.insert(name.clone())).then_some(name)
        })
        .collect()
}

pub(crate) fn manifest_of<R: Read + Seek>(
    archive: &mut ZipArchive<R>,
) -> Result<Vec<ArchiveEntry>, SidecarError> {
    let names = canonical_names(archive);
    let mut entries = Vec::with_capacity(archive.len());
    for (index, name) in names.into_iter().enumerate() {
        let Some(name) = name.filter(|name| !name.ends_with('/')) else {
            continue;
        };
        let entry = archive.by_index_raw(index)?;
        entries.push(ArchiveEntry {
            name,
            crc32: entry.crc32(),
            compressed_size: entry.compressed_size(),
            uncompressed_size: entry.size(),
        });
    }
    entries.sort_by(|left, right| left.name.cmp(&right.name));
    Ok(entries)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::browser::{self, BytesEntry};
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

    #[test]
    fn canonical_entry_name_folds_producer_quirks_and_rejects_escapes() {
        assert_eq!(
            canonical_entry_name("xl/workbook.xml").as_deref(),
            Some("xl/workbook.xml")
        );
        assert_eq!(
            canonical_entry_name("/xl/workbook.xml").as_deref(),
            Some("xl/workbook.xml")
        );
        assert_eq!(
            canonical_entry_name(r"xl\workbook.xml").as_deref(),
            Some("xl/workbook.xml")
        );
        assert_eq!(
            canonical_entry_name("./xl//a/../workbook.xml").as_deref(),
            Some("xl/workbook.xml")
        );
        assert_eq!(canonical_entry_name("xl/").as_deref(), Some("xl/"));
        assert_eq!(canonical_entry_name("/").as_deref(), Some(""));
        assert_eq!(canonical_entry_name("../evil.xml"), None);
        assert_eq!(canonical_entry_name("xl/../../evil.xml"), None);
        assert_eq!(canonical_entry_name("xl/a\0.xml"), None);
    }

    /// gladoffice#196: `/xl/...` entry names must open, and a save writes the
    /// package back with conformant names.
    #[test]
    fn saves_leading_slash_source_with_canonical_names() {
        let source = zip_of(&[("/keep/a.xml", "<a/>"), (r"replace\b.xml", "<b>old</b>")]);
        assert_eq!(names(&source), ["keep/a.xml", "replace/b.xml"]);

        let saved =
            browser::save_archive(&source, &[entry("replace/b.xml", "<b>new</b>")], &[], &[])
                .unwrap();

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
        let error = browser::save_archive(&source, &[entry("missing/x.xml", "<x/>")], &[], &[])
            .unwrap_err();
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
}
