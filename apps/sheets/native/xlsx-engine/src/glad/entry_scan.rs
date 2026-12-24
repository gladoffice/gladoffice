// SPDX-License-Identifier: Apache-2.0
//! Scans of one part of a package in constant memory, for sheets too large to read whole.
use crate::SidecarError;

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
    let mut reader = crate::xml_util::xml_reader(entry)?;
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
                run.push_str(&text.xml10_content().to_lowercase());
            }
            Event::GeneralRef(reference) => {
                run.push_str(&crate::general_ref_text(&reference)?.to_lowercase());
            }
            // a sparkline source may be written as CDATA
            Event::CData(data) => {
                run.push_str(&data.xml10_content().to_lowercase());
            }
            Event::Start(ref element) | Event::Empty(ref element)
                if attributes_contain(element, needle)? =>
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
    needle: &str,
) -> Result<bool, SidecarError> {
    for attribute in element.attributes() {
        let attribute = attribute.map_err(|error| SidecarError::Workbook(error.to_string()))?;
        let value = attribute
            .normalized_value(quick_xml::XmlVersion::Implicit1_0)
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
    const MAIN: [&str; 2] = [
        "http://schemas.openxmlformats.org/spreadsheetml/2006/main",
        "http://purl.oclc.org/ooxml/spreadsheetml/main",
    ];
    let ours = |resolved: &ResolveResult| matches!(resolved, ResolveResult::Bound(Namespace(uri)) if MAIN.contains(uri));
    let mut reader = quick_xml::NsReader::from_reader(crate::glad::part_stream::EventBudget::new(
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
                if (key == "xmlns" || key.starts_with("xmlns:")) && attribute.value.contains('&') {
                    return refuse("spells a namespace with a character reference");
                }
            }
            if in_data && matches!(resolved, ResolveResult::Unknown(_)) {
                return refuse("has an element on an undeclared prefix");
            }
        }
        match event {
            Event::Start(tag) if ours(&resolved) && tag.local_name().as_ref() == "sheetData" => {
                in_data = true;
                seen_data = true;
            }
            Event::Empty(tag) if ours(&resolved) && tag.local_name().as_ref() == "sheetData" => {
                seen_data = true
            }
            Event::End(tag) if ours(&resolved) && tag.local_name().as_ref() == "sheetData" => {
                in_data = false
            }
            Event::Start(tag) | Event::Empty(tag)
                if in_data && ours(&resolved) && tag.local_name().as_ref() == "f" =>
            {
                let mut array = false;
                let mut range = None;
                for attribute in tag.attributes().with_checks(false) {
                    let attribute =
                        attribute.map_err(|error| SidecarError::Workbook(error.to_string()))?;
                    if attribute.key.prefix().is_some() {
                        continue;
                    }
                    let value = attribute.normalized_value(quick_xml::XmlVersion::Implicit1_0)?;
                    match attribute.key.local_name().as_ref() {
                        "t" => array = value == "array",
                        "ref" => range = Some(value.into_owned()),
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
