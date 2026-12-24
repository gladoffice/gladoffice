// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
//! Streaming worksheet indexer: walks `sheetN.xml` once, emitting cell
//! chunks, row properties, merges, validations, conditional formats, page
//! setup and header/footer text into the session's `SheetIndex`.

use super::*;
use crate::convert_formula::iso_serial;

/// Days from the 1900 date system's serial 0 to the 1904 system's (1904-01-01).
const DATE_1904_OFFSET_DAYS: f64 = 1462.0;

#[allow(clippy::too_many_arguments)]
pub(crate) fn index_worksheet(
    mut archive: &mut ZipArchive<File>,
    worksheet_path: &str,
    sheet_index: usize,
    shared_strings: &[SharedString],
    styled_xfs: &[bool],
    colors: &ColorContext,
    rich_image_cells: &HashSet<(usize, usize)>,
    date_1904: bool,
    index: &mut SheetIndex,
) -> Result<(), SidecarError> {
    let link_targets = visuals::hyperlink_targets(&mut archive, worksheet_path)?;
    let entry = zip_entry(&mut archive, worksheet_path)?;
    let mut reader = Reader::from_reader(BufReader::with_capacity(64 * 1024, entry));
    let mut buffer = Vec::new();
    let mut cell_builder: Option<CellBuilder> = None;
    let mut value_buffer = String::new();
    // <row r=> and <c r=> are both optional: a missing row is one below its
    // predecessor, a missing cell one right of its predecessor (54288.xlsx
    // omits r on all but each row's first cell).
    let mut current_row = 0usize;
    let mut first_row = true;
    let mut next_column = 0usize;
    let mut in_formula = false;
    let mut in_value = false;
    let mut in_text = false;
    let mut text_preserve = false;
    let mut text_node = String::new();
    let mut in_phonetic = false;
    // Shared-formula groups: the master's text expands into every follower (#165).
    let mut shared_formulas = shared_formulas::SharedFormulas::default();
    let mut cell_shared_si: Option<u32> = None;
    let mut chunk_index = 0;
    let mut chunk = ChunkData::default();
    let mut pending_formulas: Vec<CellRecord> = Vec::new();
    let mut latest_row = 0;
    let mut merges = Vec::new();
    let mut hyperlinks = Vec::new();
    let mut cf_ranges: Vec<MergedRange> = Vec::new();
    let mut cf_rule: Option<ConditionalRule> = None;
    let mut in_cf_formula = false;
    let mut conditional_rules: Vec<ConditionalRule> = Vec::new();
    let mut in_cf_ext_id = false;
    let mut cf_rule_ext_id: Option<String> = None;
    let mut x14_rule_slots: HashMap<String, usize> = HashMap::new();
    let mut x14_current_id: Option<String> = None;
    let mut x14_negative_colors: HashMap<String, String> = HashMap::new();
    let mut x14_axis_colors: HashMap<String, String> = HashMap::new();
    let mut x14_databars: HashMap<String, X14DataBar> = HashMap::new();
    let mut x14_cfvo_kinds: HashMap<String, Vec<String>> = HashMap::new();
    let mut auto_filter: Option<MergedRange> = None;
    let mut auto_filter_columns: Vec<FilterColumnCriteria> = Vec::new();
    // Only the first sheet-level <autoFilter> is the live filter; later ones
    // (customSheetViews copies) must not overwrite or extend it.
    let mut auto_filter_captured = false;
    let mut in_auto_filter = false;
    let mut filter_column: Option<FilterColumnCriteria> = None;
    let mut sheet_protection: Option<SheetProtectionInfo> = None;
    let mut row_breaks: Vec<usize> = Vec::new();
    let mut col_breaks: Vec<usize> = Vec::new();
    let mut in_row_breaks = false;
    let mut in_col_breaks = false;
    let mut protected_ranges: Vec<ProtectedRangeInfo> = Vec::new();
    let mut dv_rule: Option<DataValidationRule> = None;
    let mut in_dv_formula = false;
    let mut data_validations: Vec<DataValidationRule> = Vec::new();
    let mut page_print = PagePrintInfo::default();
    // customSheetView carries its own print elements; only sheet-level ones
    // are what Excel prints.
    let mut in_custom_sheet_views = false;
    // Which <headerFooter> child the reader is inside (odd/even/first ×
    // header/footer), or None.
    let mut header_footer_section: Option<HeaderFooterSection> = None;
    let mut legacy_drawing_hf_id: Option<String> = None;

    loop {
        let event = reader.read_event_into(&mut buffer)?;
        let local_name = match &event {
            Event::Start(element) | Event::Empty(element) => Some(element.local_name()),
            Event::End(element) => Some(element.local_name()),
            _ => None,
        };
        let name = local_name.as_ref().map(|name| name.as_ref()).unwrap_or(b"");
        match &event {
            Event::Start(element) | Event::Empty(element) if name == b"row" => {
                current_row = attribute_value(&reader, &element, b"r")?
                    .and_then(|value| value.parse::<usize>().ok())
                    .filter(|value| *value > 0)
                    .map(|value| value - 1)
                    .unwrap_or(if first_row { 0 } else { current_row + 1 });
                first_row = false;
                next_column = 0;
                if let Some(property) = row_property(&reader, &element, current_row)? {
                    let row_chunk = property.row / CHUNK_ROW_COUNT;
                    if row_chunk != chunk_index {
                        flush_chunk(
                            chunk_index,
                            &mut chunk,
                            &mut pending_formulas,
                            index,
                            row_chunk.saturating_mul(CHUNK_ROW_COUNT).saturating_sub(1),
                        )?;
                        chunk_index = row_chunk;
                    }
                    chunk.rows.push(property);
                }
            }
            Event::Start(element) if name == b"c" => {
                let builder = CellBuilder::from_element(
                    &reader,
                    &element,
                    current_row,
                    next_column,
                    &mut value_buffer,
                )?;
                next_column = builder.column + 1;
                cell_builder = Some(builder);
            }
            Event::Empty(element) if name == b"c" => {
                // Self-closing cells carry no value but may carry a style
                // (borders, fills); keep them like any other cell.
                {
                    let builder = CellBuilder::from_element(
                        &reader,
                        &element,
                        current_row,
                        next_column,
                        &mut value_buffer,
                    )?;
                    next_column = builder.column + 1;
                    latest_row = latest_row.max(builder.row);
                    let cell_chunk = builder.row / CHUNK_ROW_COUNT;
                    if cell_chunk != chunk_index {
                        flush_chunk(
                            chunk_index,
                            &mut chunk,
                            &mut pending_formulas,
                            index,
                            cell_chunk.saturating_mul(CHUNK_ROW_COUNT).saturating_sub(1),
                        )?;
                        chunk_index = cell_chunk;
                    }
                    if let Some(cell) = builder.finish(
                        shared_strings,
                        styled_xfs,
                        rich_image_cells,
                        date_1904,
                        &mut value_buffer,
                    )? {
                        chunk.cells.push(cell);
                    }
                }
            }
            Event::Start(element) if name == b"f" => {
                in_formula = true;
                cell_shared_si = shared_formula_si(&reader, &element)?;
                if let Some(builder) = cell_builder.as_mut() {
                    builder.array_ref = array_formula_ref(&reader, &element)?;
                }
            }
            Event::Empty(element) if name == b"f" => {
                // Self-closing shared-formula follower (<f t="shared" si="N"/>):
                // inherit the master's formula shifted by the cell offset (#165).
                if let (Some(si), Some(builder)) =
                    (shared_formula_si(&reader, &element)?, cell_builder.as_mut())
                {
                    if let Some(formula) = shared_formulas.expand(si, builder.row, builder.column) {
                        builder.formula = formula;
                    }
                }
            }
            Event::Start(element) if name == b"v" => in_value = true,
            // Inline strings can carry <rPh> ruby annotations too.
            Event::Start(element) if name == b"rPh" => {
                in_phonetic = true;
            }
            Event::End(element) if name == b"rPh" => {
                in_phonetic = false;
            }
            Event::Start(element) if name == b"t" => {
                in_text = !in_phonetic;
                text_preserve = preserves_space(&reader, &element)?;
                text_node.clear();
            }
            Event::Start(element) if name == b"r" && cell_builder.is_some() => {
                if let Some(builder) = &mut cell_builder {
                    builder.current_run = Some(RichRun::default());
                }
            }
            Event::End(element) if name == b"r" && cell_builder.is_some() => {
                if let Some(builder) = &mut cell_builder {
                    if let Some(run) = builder.current_run.take() {
                        builder.inline_runs.push(run);
                    }
                }
            }
            Event::Start(element) | Event::Empty(element)
                if cell_builder
                    .as_ref()
                    .is_some_and(|builder| builder.current_run.is_some()) =>
            {
                if let Some(run) = cell_builder
                    .as_mut()
                    .and_then(|builder| builder.current_run.as_mut())
                {
                    apply_run_property(run, &reader, &element, colors)?;
                }
            }
            event @ (Event::Text(_) | Event::CData(_)) => {
                let decoded = match &event {
                    // Entity references arrive in their own GeneralRef events.
                    Event::Text(text) => text.decode(),
                    Event::CData(text) => text.decode(),
                    _ => unreachable!(),
                }
                .map_err(|error| SidecarError::Workbook(error.to_string()))?;
                if let Some(builder) = &mut cell_builder {
                    if in_formula {
                        builder.formula.push_str(&decoded);
                    } else if in_value {
                        builder.raw_value.push_str(&decoded);
                    } else if in_text {
                        text_node.push_str(&decoded);
                    }
                } else if let Some(section) = header_footer_section {
                    section
                        .slot(&mut page_print)
                        .get_or_insert_with(String::new)
                        .push_str(&decoded);
                } else if in_cf_formula {
                    if let Some(formula) =
                        cf_rule.as_mut().and_then(|rule| rule.formulas.last_mut())
                    {
                        formula.push_str(&decoded);
                    }
                } else if in_cf_ext_id {
                    cf_rule_ext_id
                        .get_or_insert_with(String::new)
                        .push_str(&decoded);
                } else if in_dv_formula {
                    if let Some(formula) =
                        dv_rule.as_mut().and_then(|rule| rule.formulas.last_mut())
                    {
                        formula.push_str(&decoded);
                    }
                }
            }
            Event::GeneralRef(reference) => {
                let decoded = general_ref_text(&reference)?;
                if let Some(builder) = &mut cell_builder {
                    if in_formula {
                        builder.formula.push_str(&decoded);
                    } else if in_value {
                        builder.raw_value.push_str(&decoded);
                    } else if in_text {
                        text_node.push_str(&decoded);
                    }
                } else if let Some(section) = header_footer_section {
                    section
                        .slot(&mut page_print)
                        .get_or_insert_with(String::new)
                        .push_str(&decoded);
                } else if in_cf_formula {
                    if let Some(formula) =
                        cf_rule.as_mut().and_then(|rule| rule.formulas.last_mut())
                    {
                        formula.push_str(&decoded);
                    }
                } else if in_dv_formula {
                    if let Some(formula) =
                        dv_rule.as_mut().and_then(|rule| rule.formulas.last_mut())
                    {
                        formula.push_str(&decoded);
                    }
                }
            }
            Event::End(element) if name == b"f" => {
                in_formula = false;
                // formula text is an ST_Xstring with the cell text's escapes
                // (spreadsheet.md, Escapes in formula text)
                if let Some(builder) = cell_builder.as_mut() {
                    if let std::borrow::Cow::Owned(decoded) = decode_xlsx_escapes(&builder.formula)
                    {
                        builder.formula = decoded;
                    }
                }
                if let (Some(si), Some(builder)) = (cell_shared_si.take(), cell_builder.as_mut()) {
                    if builder.formula.is_empty() {
                        // open-empty follower (<f t="shared" si="N"></f>)
                        if let Some(formula) =
                            shared_formulas.expand(si, builder.row, builder.column)
                        {
                            builder.formula = formula;
                        }
                    } else {
                        shared_formulas.register(si, builder.row, builder.column, &builder.formula);
                    }
                }
            }
            Event::End(element) if name == b"v" => in_value = false,
            Event::End(element) if name == b"t" => {
                if in_text {
                    let text = text_node_content(std::mem::take(&mut text_node), text_preserve);
                    if let Some(builder) = &mut cell_builder {
                        builder.inline_text.push_str(&text);
                        if let Some(run) = &mut builder.current_run {
                            run.text.push_str(&text);
                        }
                    }
                }
                in_text = false;
            }
            Event::End(element) if name == b"c" => {
                if let Some(builder) = cell_builder.take() {
                    latest_row = latest_row.max(builder.row);
                    let cell_chunk = builder.row / CHUNK_ROW_COUNT;
                    if cell_chunk != chunk_index {
                        flush_chunk(
                            chunk_index,
                            &mut chunk,
                            &mut pending_formulas,
                            index,
                            cell_chunk.saturating_mul(CHUNK_ROW_COUNT).saturating_sub(1),
                        )?;
                        chunk_index = cell_chunk;
                    }
                    if let Some(cell) = builder.finish(
                        shared_strings,
                        styled_xfs,
                        rich_image_cells,
                        date_1904,
                        &mut value_buffer,
                    )? {
                        if cell.formula.is_some() {
                            pending_formulas.push(cell.clone());
                        }
                        chunk.cells.push(cell);
                    }
                }
            }
            Event::Start(element) | Event::Empty(element) if name == b"mergeCell" => {
                if let Some(reference) = attribute_value(&reader, &element, b"ref")? {
                    if let Some(merge) = parse_merge_reference(&reference) {
                        merges.push(merge);
                    }
                }
            }
            Event::Start(element) | Event::Empty(element) if name == b"hyperlink" => {
                if let Some(reference) = attribute_value(&reader, &element, b"ref")? {
                    let anchor = reference.split(':').next().unwrap_or(&reference);
                    if let Ok((row, column)) = parse_address(&anchor.replace('$', "")) {
                        let target = match attribute_value(&reader, &element, b"id")? {
                            Some(id) => link_targets.get(&id).cloned(),
                            None => attribute_value(&reader, &element, b"location")?
                                .map(|location| format!("#{location}")),
                        };
                        if let Some(target) = target {
                            hyperlinks.push(HyperlinkRecord {
                                row,
                                column,
                                target,
                            });
                        }
                    }
                }
            }
            Event::Start(element)
                if name == b"autoFilter" && !in_custom_sheet_views && !auto_filter_captured =>
            {
                auto_filter_captured = true;
                auto_filter = attribute_value(&reader, &element, b"ref")?
                    .and_then(|reference| parse_area_reference(&reference));
                in_auto_filter = true;
            }
            Event::Empty(element)
                if name == b"autoFilter" && !in_custom_sheet_views && !auto_filter_captured =>
            {
                auto_filter_captured = true;
                auto_filter = attribute_value(&reader, &element, b"ref")?
                    .and_then(|reference| parse_area_reference(&reference));
            }
            Event::End(element) if name == b"autoFilter" && in_auto_filter => {
                in_auto_filter = false;
                filter_column = None;
            }
            Event::Start(element) | Event::Empty(element)
                if in_auto_filter && name == b"filterColumn" =>
            {
                filter_column = attribute_value(&reader, &element, b"colId")?
                    .and_then(|value| value.parse::<usize>().ok())
                    .map(|col_id| FilterColumnCriteria {
                        col_id,
                        values: None,
                        blank: false,
                        customs: None,
                    });
            }
            Event::End(element) if in_auto_filter && name == b"filterColumn" => {
                if let Some(column) = filter_column.take() {
                    // Color/icon/dynamic/top10-only columns stay criteria-less.
                    if column.values.is_some() || column.blank || column.customs.is_some() {
                        auto_filter_columns.push(column);
                    }
                }
            }
            Event::Start(element) | Event::Empty(element)
                if in_auto_filter && name == b"filters" =>
            {
                if let Some(column) = filter_column.as_mut() {
                    column.blank = attribute_value(&reader, &element, b"blank")?
                        .is_some_and(|value| value == "1" || value == "true");
                    column.values.get_or_insert_with(Vec::new);
                }
            }
            Event::Start(element) | Event::Empty(element)
                if in_auto_filter && name == b"filter" =>
            {
                if let Some(values) = filter_column
                    .as_mut()
                    .and_then(|column| column.values.as_mut())
                {
                    if let Some(value) = attribute_value(&reader, &element, b"val")? {
                        values.push(value);
                    }
                }
            }
            Event::Start(element) | Event::Empty(element)
                if in_auto_filter && name == b"customFilters" =>
            {
                if let Some(column) = filter_column.as_mut() {
                    column.customs = Some(CustomFilterCriteria {
                        and: attribute_value(&reader, &element, b"and")?
                            .is_some_and(|value| value == "1" || value == "true"),
                        filters: Vec::new(),
                    });
                }
            }
            Event::Start(element) | Event::Empty(element)
                if in_auto_filter && name == b"customFilter" =>
            {
                if let Some(customs) = filter_column
                    .as_mut()
                    .and_then(|column| column.customs.as_mut())
                {
                    if let Some(val) = attribute_value(&reader, &element, b"val")? {
                        customs.filters.push(CustomFilterItem {
                            val,
                            operator: attribute_value(&reader, &element, b"operator")?
                                .filter(|operator| operator != "equal"),
                        });
                    }
                }
            }
            Event::Start(element) | Event::Empty(element) if name == b"sheetProtection" => {
                let protected = attribute_value(&reader, &element, b"sheet")?
                    .is_some_and(|value| value == "1" || value == "true");
                let has_password = attribute_value(&reader, &element, b"password")?.is_some()
                    || attribute_value(&reader, &element, b"hashValue")?.is_some();
                sheet_protection = Some(SheetProtectionInfo {
                    protected,
                    has_password,
                });
            }
            Event::Start(element) if name == b"customSheetViews" => {
                in_custom_sheet_views = true;
            }
            Event::End(element) if name == b"customSheetViews" => {
                in_custom_sheet_views = false;
            }
            Event::Start(element) | Event::Empty(element)
                if name == b"pageSetUpPr" && !in_custom_sheet_views =>
            {
                page_print.fit_to_page = attribute_value(&reader, &element, b"fitToPage")?
                    .is_some_and(|value| value == "1" || value == "true");
            }
            Event::Start(element) | Event::Empty(element)
                if name == b"printOptions" && !in_custom_sheet_views =>
            {
                page_print.print_gridlines = attribute_value(&reader, &element, b"gridLines")?
                    .is_some_and(|value| value == "1" || value == "true");
                page_print.print_headings = attribute_value(&reader, &element, b"headings")?
                    .is_some_and(|value| value == "1" || value == "true");
            }
            Event::Start(element) | Event::Empty(element)
                if name == b"pageMargins" && !in_custom_sheet_views =>
            {
                if let (
                    Some(left),
                    Some(right),
                    Some(top),
                    Some(bottom),
                    Some(header),
                    Some(footer),
                ) = (
                    margin_attribute(&reader, &element, b"left")?,
                    margin_attribute(&reader, &element, b"right")?,
                    margin_attribute(&reader, &element, b"top")?,
                    margin_attribute(&reader, &element, b"bottom")?,
                    margin_attribute(&reader, &element, b"header")?,
                    margin_attribute(&reader, &element, b"footer")?,
                ) {
                    page_print.margins = Some(PageMarginsInfo {
                        left,
                        right,
                        top,
                        bottom,
                        header,
                        footer,
                    });
                }
            }
            Event::Start(element) | Event::Empty(element)
                if name == b"pageSetup" && !in_custom_sheet_views =>
            {
                page_print.orientation = attribute_value(&reader, &element, b"orientation")?
                    .filter(|value| value == "portrait" || value == "landscape");
                page_print.paper_size = attribute_value(&reader, &element, b"paperSize")?
                    .and_then(|value| value.parse::<u32>().ok())
                    .filter(|value| (1..=256).contains(value));
                // Excel's valid scale range; anything else means "as saved by
                // a broken writer" and prints at 100.
                page_print.scale = attribute_value(&reader, &element, b"scale")?
                    .and_then(|value| value.parse::<u32>().ok())
                    .filter(|value| (10..=400).contains(value));
                page_print.fit_to_width = attribute_value(&reader, &element, b"fitToWidth")?
                    .and_then(|value| value.parse::<u32>().ok())
                    .filter(|value| *value <= 32_767);
                page_print.fit_to_height = attribute_value(&reader, &element, b"fitToHeight")?
                    .and_then(|value| value.parse::<u32>().ok())
                    .filter(|value| *value <= 32_767);
            }
            Event::Start(element) | Event::Empty(element)
                if name == b"headerFooter" && !in_custom_sheet_views =>
            {
                let flag = |name: &[u8]| -> Result<bool, SidecarError> {
                    Ok(attribute_value(&reader, &element, name)?
                        .is_some_and(|value| value == "1" || value == "true"))
                };
                page_print.different_odd_even = flag(b"differentOddEven")?;
                page_print.different_first = flag(b"differentFirst")?;
                page_print.header_footer_fixed_size =
                    attribute_value(&reader, &element, b"scaleWithDoc")?
                        .is_some_and(|value| value == "0" || value == "false");
            }
            Event::Start(element)
                if HeaderFooterSection::from_tag(name).is_some() && !in_custom_sheet_views =>
            {
                header_footer_section = HeaderFooterSection::from_tag(name);
            }
            Event::End(element) if HeaderFooterSection::from_tag(name).is_some() => {
                header_footer_section = None;
            }
            Event::Start(element) | Event::Empty(element) if name == b"legacyDrawingHF" => {
                legacy_drawing_hf_id = attribute_value(&reader, &element, b"id")?;
            }
            Event::Start(element) if name == b"rowBreaks" => {
                in_row_breaks = true;
            }
            Event::End(element) if name == b"rowBreaks" => {
                in_row_breaks = false;
            }
            Event::Start(element) if name == b"colBreaks" => {
                in_col_breaks = true;
            }
            Event::End(element) if name == b"colBreaks" => {
                in_col_breaks = false;
            }
            Event::Start(element) | Event::Empty(element)
                if name == b"brk" && (in_row_breaks || in_col_breaks) =>
            {
                // Only manual breaks: Excel also caches automatic ones when
                // printer metrics are embedded, which we recompute instead.
                let manual = attribute_value(&reader, &element, b"man")?
                    .is_some_and(|value| value == "1" || value == "true");
                if manual {
                    if let Some(id) = attribute_value(&reader, &element, b"id")?
                        .and_then(|value| value.parse::<usize>().ok())
                    {
                        if in_row_breaks {
                            row_breaks.push(id);
                        } else {
                            col_breaks.push(id);
                        }
                    }
                }
            }
            Event::Start(element) | Event::Empty(element) if name == b"protectedRange" => {
                if let (Some(name), Some(sqref)) = (
                    attribute_value(&reader, &element, b"name")?,
                    attribute_value(&reader, &element, b"sqref")?,
                ) {
                    // securityDescriptor carries per-user permissions the
                    // rewrite cannot preserve — treat like a password.
                    let has_password = attribute_value(&reader, &element, b"password")?.is_some()
                        || attribute_value(&reader, &element, b"hashValue")?.is_some()
                        || attribute_value(&reader, &element, b"securityDescriptor")?.is_some();
                    protected_ranges.push(ProtectedRangeInfo {
                        name,
                        sqref,
                        has_password,
                    });
                }
            }
            Event::Start(element) | Event::Empty(element) if name == b"securityDescriptor" => {
                // The child-element form of the ACL, nested in the
                // protectedRange just pushed.
                if let Some(range) = protected_ranges.last_mut() {
                    range.has_password = true;
                }
            }
            Event::Start(element) if name == b"dataValidation" => {
                dv_rule = parse_dv_rule(&reader, &element)?;
            }
            Event::Empty(element) if name == b"dataValidation" => {
                if let Some(rule) = parse_dv_rule(&reader, &element)? {
                    data_validations.push(rule);
                }
            }
            Event::Start(element) if name.starts_with(b"formula") && dv_rule.is_some() => {
                in_dv_formula = true;
                if let Some(rule) = &mut dv_rule {
                    rule.formulas.push(String::new());
                }
            }
            Event::End(element) if name.starts_with(b"formula") && dv_rule.is_some() => {
                in_dv_formula = false;
            }
            Event::End(element) if name == b"dataValidation" => {
                if let Some(rule) = dv_rule.take() {
                    data_validations.push(rule);
                }
            }
            Event::Start(element) | Event::Empty(element) if name == b"conditionalFormatting" => {
                cf_ranges = attribute_value(&reader, &element, b"sqref")?
                    .map(|sqref| {
                        sqref
                            .split_whitespace()
                            .filter_map(parse_area_reference)
                            .collect()
                    })
                    .unwrap_or_default();
            }
            Event::Start(element) if name == b"cfRule" && !cf_ranges.is_empty() => {
                cf_rule = Some(parse_cf_rule(&reader, &element, &cf_ranges)?);
            }
            Event::Empty(element) if name == b"cfRule" && !cf_ranges.is_empty() => {
                conditional_rules.push(parse_cf_rule(&reader, &element, &cf_ranges)?);
            }
            Event::Start(element) | Event::Empty(element)
                if name == b"iconSet" && cf_rule.is_some() =>
            {
                if let Some(rule) = &mut cf_rule {
                    rule.icon_set_name = Some(
                        attribute_value(&reader, &element, b"iconSet")?
                            .unwrap_or_else(|| "3TrafficLights1".into()),
                    );
                    rule.icon_reverse = attribute_value(&reader, &element, b"reverse")?
                        .is_some_and(|value| value == "1" || value == "true");
                    rule.show_value = attribute_value(&reader, &element, b"showValue")?
                        .map(|value| value != "0" && value != "false")
                        .unwrap_or(true);
                }
            }
            Event::Start(element) | Event::Empty(element)
                if name == b"dataBar" && cf_rule.is_some() =>
            {
                if let Some(rule) = &mut cf_rule {
                    rule.show_value = attribute_value(&reader, &element, b"showValue")?
                        .map(|value| value != "0" && value != "false")
                        .unwrap_or(true);
                    // ECMA-376 defaults: the shortest bar spans 10% of the
                    // cell, the longest 90% (Excel 2007 look). An x14 twin
                    // overrides both below.
                    rule.min_length =
                        Some(bar_length_attribute(&reader, &element, b"minLength", 10)?);
                    rule.max_length =
                        Some(bar_length_attribute(&reader, &element, b"maxLength", 90)?);
                }
            }
            // x14:dataBar carries the attributes the 2006 element lacks.
            Event::Start(element) | Event::Empty(element)
                if name == b"dataBar" && cf_rule.is_none() =>
            {
                if let Some(id) = &x14_current_id {
                    let gradient = attribute_value(&reader, &element, b"gradient")?
                        .map(|value| value != "0" && value != "false");
                    let same_as_positive =
                        attribute_value(&reader, &element, b"negativeBarColorSameAsPositive")?
                            .map(|value| value != "0" && value != "false")
                            .unwrap_or(true);
                    // Only the three spec values travel; anything else reads
                    // as the default (automatic).
                    let axis_position = attribute_value(&reader, &element, b"axisPosition")?
                        .filter(|value| matches!(value.as_str(), "automatic" | "middle" | "none"));
                    x14_databars.insert(
                        id.clone(),
                        X14DataBar {
                            gradient,
                            same_as_positive,
                            axis_position,
                            // x14 defaults: 0/100 (the shortest bar is empty).
                            min_length: bar_length_attribute(&reader, &element, b"minLength", 0)?,
                            max_length: bar_length_attribute(&reader, &element, b"maxLength", 100)?,
                        },
                    );
                }
            }
            // <x14:id> inside a main cfRule's extLst links the rule to its
            // x14 twin in the worksheet extLst.
            Event::Start(element) if name == b"id" && cf_rule.is_some() => {
                in_cf_ext_id = true;
            }
            Event::End(element) if name == b"id" => {
                in_cf_ext_id = false;
            }
            // x14:cfRule (its parent x14:conditionalFormatting has no sqref
            // attribute, so cf_ranges is empty and the main arms skip it).
            Event::Start(element) if name == b"cfRule" && cf_ranges.is_empty() => {
                x14_current_id = attribute_value(&reader, &element, b"id")?;
            }
            Event::Start(element) | Event::Empty(element) if name == b"negativeFillColor" => {
                if let Some(id) = &x14_current_id {
                    if let Some(color) = visuals::resolve_color(
                        attribute_value(&reader, &element, b"rgb")?.as_deref(),
                        attribute_value(&reader, &element, b"indexed")?.as_deref(),
                        attribute_value(&reader, &element, b"theme")?.as_deref(),
                        attribute_value(&reader, &element, b"tint")?.as_deref(),
                        colors,
                    ) {
                        x14_negative_colors.insert(id.clone(), color);
                    }
                }
            }
            Event::Start(element) | Event::Empty(element) if name == b"axisColor" => {
                if let Some(id) = &x14_current_id {
                    if let Some(color) = visuals::resolve_color(
                        attribute_value(&reader, &element, b"rgb")?.as_deref(),
                        attribute_value(&reader, &element, b"indexed")?.as_deref(),
                        attribute_value(&reader, &element, b"theme")?.as_deref(),
                        attribute_value(&reader, &element, b"tint")?.as_deref(),
                        colors,
                    ) {
                        x14_axis_colors.insert(id.clone(), color);
                    }
                }
            }
            // x14:cfvo inside an x14 twin: autoMin/autoMax refine the 2006
            // twin's plain min/max (Excel anchors auto bounds at zero).
            Event::Start(element) | Event::Empty(element)
                if name == b"cfvo" && cf_rule.is_none() =>
            {
                if let Some(id) = &x14_current_id {
                    if let Some(kind) = attribute_value(&reader, &element, b"type")? {
                        x14_cfvo_kinds.entry(id.clone()).or_default().push(kind);
                    }
                }
            }
            Event::Start(element) | Event::Empty(element)
                if name == b"cfvo" && cf_rule.is_some() =>
            {
                if let Some(rule) = &mut cf_rule {
                    rule.cfvos.push(Cfvo {
                        kind: attribute_value(&reader, &element, b"type")?
                            .unwrap_or_else(|| "num".into()),
                        value: attribute_value(&reader, &element, b"val")?,
                        gte: attribute_value(&reader, &element, b"gte")?
                            .and_then(|value| (value == "0" || value == "false").then_some(false)),
                    });
                }
            }
            Event::Start(element) | Event::Empty(element)
                if name == b"color" && cf_rule.is_some() =>
            {
                if let Some(rule) = &mut cf_rule {
                    if let Some(color) = visuals::resolve_color(
                        attribute_value(&reader, &element, b"rgb")?.as_deref(),
                        attribute_value(&reader, &element, b"indexed")?.as_deref(),
                        attribute_value(&reader, &element, b"theme")?.as_deref(),
                        attribute_value(&reader, &element, b"tint")?.as_deref(),
                        colors,
                    ) {
                        rule.colors.push(color);
                    }
                }
            }
            Event::Start(element) if name == b"formula" && cf_rule.is_some() => {
                in_cf_formula = true;
                if let Some(rule) = &mut cf_rule {
                    rule.formulas.push(String::new());
                }
            }
            Event::End(element) if name == b"formula" => {
                in_cf_formula = false;
            }
            Event::End(element) if name == b"cfRule" => {
                if let Some(rule) = cf_rule.take() {
                    conditional_rules.push(rule);
                    if let Some(id) = cf_rule_ext_id.take() {
                        x14_rule_slots.insert(id, conditional_rules.len() - 1);
                    }
                } else {
                    x14_current_id = None;
                }
            }
            Event::Eof => {
                flush_chunk(
                    chunk_index,
                    &mut chunk,
                    &mut pending_formulas,
                    index,
                    latest_row,
                )?;
                break;
            }
            _ => {}
        }
        buffer.clear();
    }
    // The reader holds the worksheet entry (and with it the archive) until
    // dropped; the picture lookup needs the archive again.
    drop(reader);
    if let Some(relationship_id) = legacy_drawing_hf_id {
        page_print.header_footer_pictures = visuals::read_header_footer_pictures(
            &mut archive,
            worksheet_path,
            &relationship_id,
            sheet_index,
        )?;
    }
    index.merges = merges;
    index.hyperlinks = hyperlinks;
    for (id, color) in x14_negative_colors {
        if let Some(rule) = x14_rule_slots
            .get(&id)
            .and_then(|slot| conditional_rules.get_mut(*slot))
        {
            rule.negative_color = Some(color);
        }
    }
    for (id, color) in x14_axis_colors {
        if let Some(rule) = x14_rule_slots
            .get(&id)
            .and_then(|slot| conditional_rules.get_mut(*slot))
        {
            rule.axis_color = Some(color);
        }
    }
    for (id, twin) in x14_databars {
        if let Some(rule) = x14_rule_slots
            .get(&id)
            .and_then(|slot| conditional_rules.get_mut(*slot))
        {
            rule.gradient = twin.gradient;
            rule.negative_same_as_positive = Some(twin.same_as_positive);
            rule.axis_position = twin.axis_position;
            rule.min_length = Some(twin.min_length);
            rule.max_length = Some(twin.max_length);
        }
    }
    for (id, kinds) in x14_cfvo_kinds {
        if let Some(rule) = x14_rule_slots
            .get(&id)
            .and_then(|slot| conditional_rules.get_mut(*slot))
        {
            for (cfvo, kind) in rule.cfvos.iter_mut().zip(kinds) {
                if kind == "autoMin" || kind == "autoMax" {
                    cfvo.kind = kind;
                }
            }
        }
    }
    index.conditional_rules = conditional_rules;
    index.auto_filter = auto_filter;
    // Same wire caps as the save side's schema (1,000 columns, 10,000 values
    // of ≤32,767 units, 1-2 custom criteria) — an out-of-spec file loses the
    // offending entries, not the whole sheet.
    auto_filter_columns.truncate(1_000);
    for column in &mut auto_filter_columns {
        if let Some(values) = column.values.as_mut() {
            values.truncate(10_000);
            for value in values {
                truncate_utf16_units(value, 32_767);
            }
        }
        if let Some(customs) = column.customs.as_mut() {
            customs.filters.truncate(2);
        }
        // The wire schema (main-process validation) accepts only the OOXML
        // comparison enum; a foreign writer's token would fail the whole
        // range read, so drop the unrepresentable comparison block instead.
        let has_unknown_operator = column.customs.as_ref().is_some_and(|customs| {
            customs.filters.iter().any(|item| {
                item.operator.as_deref().is_some_and(|operator| {
                    !matches!(
                        operator,
                        "equal"
                            | "notEqual"
                            | "greaterThan"
                            | "greaterThanOrEqual"
                            | "lessThan"
                            | "lessThanOrEqual"
                    )
                })
            })
        });
        if has_unknown_operator
            || column
                .customs
                .as_ref()
                .is_some_and(|customs| customs.filters.is_empty())
        {
            column.customs = None;
        }
    }
    auto_filter_columns
        .retain(|column| column.values.is_some() || column.blank || column.customs.is_some());
    index.auto_filter_columns = auto_filter_columns;
    index.sheet_protection = sheet_protection;
    // Wire caps (schema and preload reject larger sets; the save side caps
    // at the same sizes) — a pathological file loses tail entries, not the
    // whole sheet.
    row_breaks.truncate(1_023);
    col_breaks.truncate(1_023);
    protected_ranges.truncate(1_000);
    index.row_breaks = row_breaks;
    index.col_breaks = col_breaks;
    index.protected_ranges = protected_ranges;
    for text in [
        &mut page_print.odd_header,
        &mut page_print.odd_footer,
        &mut page_print.even_header,
        &mut page_print.even_footer,
        &mut page_print.first_header,
        &mut page_print.first_footer,
    ] {
        if let Some(value) = text {
            truncate_utf16_units(value, 500);
        }
    }
    index.page_setup = (page_print != PagePrintInfo::default()).then_some(page_print);
    index.data_validations = data_validations;
    Ok(())
}

pub(crate) fn parse_dv_rule<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
) -> Result<Option<DataValidationRule>, SidecarError> {
    let Some(sqref) = attribute_value(reader, element, b"sqref")? else {
        return Ok(None);
    };
    let ranges = sqref
        .split_whitespace()
        .filter_map(parse_area_reference)
        .collect::<Vec<_>>();
    if ranges.is_empty() {
        return Ok(None);
    }
    let flag = |name: &[u8]| -> Result<bool, SidecarError> {
        Ok(attribute_value(reader, element, name)?
            .is_some_and(|value| value == "1" || value == "true"))
    };
    Ok(Some(DataValidationRule {
        ranges,
        rule_type: attribute_value(reader, element, b"type")?.unwrap_or_else(|| "none".into()),
        operator: attribute_value(reader, element, b"operator")?,
        formulas: Vec::new(),
        allow_blank: flag(b"allowBlank")?,
        suppress_dropdown: flag(b"showDropDown")?,
        show_input_message: flag(b"showInputMessage")?,
        show_error_message: flag(b"showErrorMessage")?,
        error_style: attribute_value(reader, element, b"errorStyle")?,
        error_title: attribute_value(reader, element, b"errorTitle")?,
        error: attribute_value(reader, element, b"error")?,
        prompt_title: attribute_value(reader, element, b"promptTitle")?,
        prompt: attribute_value(reader, element, b"prompt")?,
    }))
}

pub(crate) fn parse_cf_rule<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
    ranges: &[MergedRange],
) -> Result<ConditionalRule, SidecarError> {
    Ok(ConditionalRule {
        ranges: ranges.to_vec(),
        rule_type: attribute_value(reader, element, b"type")?.unwrap_or_else(|| "unknown".into()),
        operator: attribute_value(reader, element, b"operator")?,
        formulas: Vec::new(),
        text: attribute_value(reader, element, b"text")?,
        dxf_index: attribute_value(reader, element, b"dxfId")?
            .and_then(|value| value.parse::<usize>().ok()),
        priority: attribute_value(reader, element, b"priority")?
            .and_then(|value| value.parse::<i64>().ok())
            .unwrap_or(0),
        stop_if_true: attribute_value(reader, element, b"stopIfTrue")?
            .is_some_and(|value| value == "1" || value == "true"),
        rank: attribute_value(reader, element, b"rank")?
            .and_then(|value| value.parse::<u32>().ok()),
        percent: attribute_value(reader, element, b"percent")?
            .is_some_and(|value| value == "1" || value == "true"),
        bottom: attribute_value(reader, element, b"bottom")?
            .is_some_and(|value| value == "1" || value == "true"),
        above_average: attribute_value(reader, element, b"aboveAverage")?
            .is_none_or(|value| value == "1" || value == "true"),
        equal_average: attribute_value(reader, element, b"equalAverage")?
            .is_some_and(|value| value == "1" || value == "true"),
        std_dev: attribute_value(reader, element, b"stdDev")?
            .and_then(|value| value.parse::<u32>().ok())
            .unwrap_or(0),
        cfvos: Vec::new(),
        colors: Vec::new(),
        icon_set_name: None,
        icon_reverse: false,
        show_value: true,
        negative_color: None,
        negative_same_as_positive: None,
        gradient: None,
        axis_position: None,
        axis_color: None,
        min_length: None,
        max_length: None,
    })
}

/// Attributes of an x14:dataBar twin, keyed by the x14:id that links it to
/// its 2006 base rule; merged once the sheet has been read.
pub(crate) struct X14DataBar {
    gradient: Option<bool>,
    same_as_positive: bool,
    axis_position: Option<String>,
    min_length: u32,
    max_length: u32,
}

/// dataBar/@minLength or @maxLength as a 0..=100 percentage; malformed or
/// absent values read as the element's schema default.
pub(crate) fn bar_length_attribute<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
    name: &[u8],
    default: u32,
) -> Result<u32, SidecarError> {
    Ok(attribute_value(reader, element, name)?
        .and_then(|value| value.trim().parse::<u32>().ok())
        .map(|value| value.min(100))
        .unwrap_or(default))
}

/// The six text children of `<headerFooter>`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum HeaderFooterSection {
    OddHeader,
    OddFooter,
    EvenHeader,
    EvenFooter,
    FirstHeader,
    FirstFooter,
}

impl HeaderFooterSection {
    fn from_tag(local_name: &[u8]) -> Option<Self> {
        match local_name {
            b"oddHeader" => Some(Self::OddHeader),
            b"oddFooter" => Some(Self::OddFooter),
            b"evenHeader" => Some(Self::EvenHeader),
            b"evenFooter" => Some(Self::EvenFooter),
            b"firstHeader" => Some(Self::FirstHeader),
            b"firstFooter" => Some(Self::FirstFooter),
            _ => None,
        }
    }

    fn slot(self, page_print: &mut PagePrintInfo) -> &mut Option<String> {
        match self {
            Self::OddHeader => &mut page_print.odd_header,
            Self::OddFooter => &mut page_print.odd_footer,
            Self::EvenHeader => &mut page_print.even_header,
            Self::EvenFooter => &mut page_print.even_footer,
            Self::FirstHeader => &mut page_print.first_header,
            Self::FirstFooter => &mut page_print.first_footer,
        }
    }
}

/// Truncates in place to at most `max_units` UTF-16 code units — the wire
/// caps (zod / preload) measure JavaScript string length, where non-BMP
/// characters count as two. Never cuts inside a surrogate pair; returns the units
/// of a value it left whole, None when it cut.
pub(crate) fn truncate_utf16_units(value: &mut String, max_units: usize) -> Option<usize> {
    let mut units = 0usize;
    for (byte_index, character) in value.char_indices() {
        if units + character.len_utf16() > max_units {
            value.truncate(byte_index);
            return None;
        }
        units += character.len_utf16();
    }
    Some(units)
}

pub(crate) fn margin_attribute<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
    name: &[u8],
) -> Result<Option<f64>, SidecarError> {
    Ok(attribute_value(reader, element, name)?
        .and_then(|value| value.parse::<f64>().ok())
        .filter(|value| value.is_finite() && (0.0..=10.0).contains(value)))
}

pub(crate) fn row_property<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
    row: usize,
) -> Result<Option<RowProperty>, SidecarError> {
    // ht is reported with or without customHeight="1", so the renderer can
    // use Excel's laid-out height as a floor (re-measuring with substitute
    // fonts clipped wrapped CJK rows on Windows). customHeight distinguishes
    // a user-fixed height (clip like Excel) from an auto-fit result the
    // renderer may still grow past.
    let mut height = None;
    let mut custom_height = false;
    let mut hidden = false;
    let mut outline_level = None;
    let mut collapsed = false;
    let mut style_index = None;
    let mut custom_format = false;
    for attribute in element.attributes().with_checks(false) {
        let attribute = attribute.map_err(|error| SidecarError::Workbook(error.to_string()))?;
        let name = attribute.key.local_name();
        if !matches!(
            name.as_ref(),
            b"ht"
                | b"customHeight"
                | b"hidden"
                | b"outlineLevel"
                | b"collapsed"
                | b"s"
                | b"customFormat"
        ) {
            continue;
        }
        let value = attribute
            .decoded_and_normalized_value(quick_xml::XmlVersion::Implicit1_0, reader.decoder())?;
        match name.as_ref() {
            b"ht" => height = value.parse::<f64>().ok().filter(|value| *value >= 0.0),
            b"customHeight" => custom_height = matches!(value.as_ref(), "1" | "true"),
            b"hidden" => hidden = matches!(value.as_ref(), "1" | "true"),
            b"outlineLevel" => {
                outline_level = value
                    .parse::<u8>()
                    .ok()
                    .map(|value| value.min(7))
                    .filter(|value| *value > 0)
            }
            b"collapsed" => collapsed = matches!(value.as_ref(), "1" | "true"),
            b"s" => style_index = value.parse::<usize>().ok().filter(|value| *value > 0),
            b"customFormat" => custom_format = matches!(value.as_ref(), "1" | "true"),
            _ => unreachable!(),
        }
    }
    // A row style applies only when customFormat is set; xf 0 is the default.
    style_index = style_index.filter(|_| custom_format);
    if height.is_none() && !hidden && outline_level.is_none() && !collapsed && style_index.is_none()
    {
        return Ok(None);
    }
    Ok(Some(RowProperty {
        row,
        height,
        custom_height: custom_height && height.is_some(),
        hidden,
        outline_level,
        collapsed,
        style_index,
    }))
}

pub(crate) fn flush_chunk(
    chunk_index: usize,
    chunk: &mut ChunkData,
    pending_formulas: &mut Vec<CellRecord>,
    index: &mut SheetIndex,
    indexed_through_row: usize,
) -> Result<(), SidecarError> {
    if !chunk.cells.is_empty() || !chunk.rows.is_empty() {
        index.chunks.insert(chunk_index, std::mem::take(chunk));
    }
    if !pending_formulas.is_empty() {
        let room = MAX_FORMULA_CELLS.saturating_sub(index.formula_cells.len());
        if pending_formulas.len() > room {
            index.formula_truncated = true;
        }
        index
            .formula_cells
            .extend(pending_formulas.drain(..).take(room));
    }
    index.indexed_through_row = Some(indexed_through_row);
    Ok(())
}

pub(crate) struct CellBuilder {
    row: usize,
    column: usize,
    style_index: Option<usize>,
    cell_type: Option<&'static str>,
    raw_value: String,
    formula: String,
    array_ref: Option<String>,
    inline_text: String,
    inline_runs: Vec<RichRun>,
    current_run: Option<RichRun>,
}

impl CellBuilder {
    fn from_element<R: std::io::BufRead>(
        reader: &Reader<R>,
        element: &BytesStart<'_>,
        fallback_row: usize,
        fallback_column: usize,
        value_buffer: &mut String,
    ) -> Result<Self, SidecarError> {
        // <c r=> is optional: an unaddressed cell sits one right of its
        // predecessor. A malformed one is the same case in worse clothes — a
        // corrupt address used to propagate and fail the whole workbook, while
        // every other bad field here degrades to a valueless cell because
        // erroring out here once blanked the entire sheet — so it takes the
        // same position rather than costing the user their workbook.
        let (mut row, mut column) = (fallback_row, fallback_column);
        let mut style_index = None;
        let mut cell_type = None;
        for attribute in element.attributes().with_checks(false) {
            let attribute = attribute.map_err(|error| SidecarError::Workbook(error.to_string()))?;
            let name = attribute.key.local_name();
            if !matches!(name.as_ref(), b"r" | b"s" | b"t") {
                continue;
            }
            let value = attribute.decoded_and_normalized_value(
                quick_xml::XmlVersion::Implicit1_0,
                reader.decoder(),
            )?;
            match name.as_ref() {
                b"r" => {
                    (row, column) = parse_address(&value).unwrap_or((fallback_row, fallback_column))
                }
                b"s" => style_index = value.parse::<usize>().ok(),
                b"t" => {
                    cell_type = match value.as_ref() {
                        "s" => Some("s"),
                        "inlineStr" => Some("inlineStr"),
                        "str" => Some("str"),
                        "e" => Some("e"),
                        "b" => Some("b"),
                        "d" => Some("d"),
                        _ => None,
                    }
                }
                _ => unreachable!(),
            }
        }
        Ok(Self {
            row,
            column,
            style_index,
            cell_type,
            raw_value: std::mem::take(value_buffer),
            formula: String::new(),
            array_ref: None,
            inline_text: String::new(),
            inline_runs: Vec::new(),
            current_run: None,
        })
    }

    fn finish(
        mut self,
        shared_strings: &[SharedString],
        styled_xfs: &[bool],
        rich_image_cells: &HashSet<(usize, usize)>,
        date_1904: bool,
        value_buffer: &mut String,
    ) -> Result<Option<CellRecord>, SidecarError> {
        let picture = rich_image_cells.contains(&(self.row, self.column));
        let formula = if picture || self.formula.is_empty() {
            None
        } else {
            Some(format!("={}", strip_future_function_markers(&self.formula)))
        };
        let mut rich = None;
        let value = match self.cell_type.as_deref() {
            // Resolved pictures replace cached text/errors and the renderer's
            // unsupported DISPIMG formula; the source XML remains untouched.
            _ if picture => None,
            // Empty <v/> or a stale index degrades to a valueless styled cell;
            // erroring here used to blank the whole sheet.
            Some("s") => match self
                .raw_value
                .parse::<usize>()
                .ok()
                .and_then(|index| shared_strings.get(index))
            {
                // Arc clones: every cell naming the string shares its one copy
                Some(shared) => {
                    rich = shared.runs.clone();
                    Some(CellValue::String(Arc::clone(&shared.text)))
                }
                None => None,
            },
            Some("inlineStr") => {
                let mut inline_runs = self.inline_runs;
                for run in &mut inline_runs {
                    normalize_cell_text(&mut run.text);
                }
                rich = qualify_runs(inline_runs);
                let mut inline_text = self.inline_text;
                normalize_cell_text(&mut inline_text);
                Some(CellValue::String(inline_text.into()))
            }
            // an empty logical or error (`<v/>`) is no stored result, not FALSE or "" (an empty
            // text, `t="str"`, is a formula's real "" result)
            Some("b") | Some("e") if self.raw_value.trim().is_empty() => None,
            Some("str") | Some("e") => {
                let mut raw_value = std::mem::take(&mut self.raw_value);
                normalize_cell_text(&mut raw_value);
                Some(CellValue::String(raw_value.into()))
            }
            Some("b") => Some(CellValue::Boolean(self.raw_value == "1")),
            _ if self.raw_value.trim().is_empty() => None,
            // An ISO 8601 date cell (t="d", ECMA-376 18.18.11): Excel reads it as the date's
            // serial in the workbook's date system and shows it under the cell's format.
            Some("d") => match iso_serial(self.raw_value.trim()) {
                Some((serial, _)) => Some(CellValue::Number(if date_1904 {
                    serial - DATE_1904_OFFSET_DAYS
                } else {
                    serial
                })),
                None => {
                    let mut raw_value = std::mem::take(&mut self.raw_value);
                    normalize_cell_text(&mut raw_value);
                    Some(CellValue::String(raw_value.into()))
                }
            },
            // Real-world exporters write stray non-numeric values without a
            // type attribute (or pad them with whitespace — Excel still
            // reads those as numbers); degrade to text instead of failing
            // the sheet.
            _ => match self.raw_value.trim().parse::<f64>() {
                Ok(number) => Some(CellValue::Number(number)),
                Err(_) => {
                    let mut raw_value = std::mem::take(&mut self.raw_value);
                    normalize_cell_text(&mut raw_value);
                    Some(CellValue::String(raw_value.into()))
                }
            },
        };
        self.raw_value.clear();
        *value_buffer = self.raw_value;
        // Unknown indices keep the cell so a bad styles part can't drop data.
        let styled = self
            .style_index
            .is_some_and(|index| styled_xfs.get(index).copied().unwrap_or(true));
        if value.is_none() && formula.is_none() && !styled {
            return Ok(None);
        }
        // A <c> without s= uses cellXfs[0] (the Normal xf), which may differ
        // from the renderer's built-in default font.
        let style_index = Some(self.style_index.unwrap_or(0));
        Ok(Some(CellRecord {
            row: self.row,
            column: self.column,
            value,
            array_ref: if formula.is_some() {
                self.array_ref
            } else {
                None
            },
            formula,
            style_index,
            rich,
        }))
    }
}

/// Excel stores post-2007 functions as `_xlfn.NAME` (worksheet-scope ones as
/// `_xlfn._xlws.NAME`); its UI never shows the markers. Strip them outside
/// string literals so the formula bar and engine see the plain names — the
/// save side restores the markers on edited cells. The spill reference,
/// implicit intersection and LET/LAMBDA parameters read as Excel shows them
/// (`excel_display_forms`).
pub(crate) fn strip_future_function_markers(formula: &str) -> String {
    if !formula.contains("_xlfn.") && !formula.contains("_xlws.") {
        return formula.to_owned();
    }
    let display = excel_display_forms(formula);
    let formula = display.as_str();
    let bytes = formula.as_bytes();
    let mut out = String::with_capacity(formula.len());
    let mut copied_from = 0;
    let mut index = 0;
    while index < bytes.len() {
        if bytes[index] == b'"' || bytes[index] == b'\'' {
            let quote = bytes[index];
            index += 1;
            while index < bytes.len() {
                if bytes[index] == quote {
                    if bytes.get(index + 1) == Some(&quote) {
                        index += 2;
                    } else {
                        index += 1;
                        break;
                    }
                } else {
                    index += 1;
                }
            }
            continue;
        }
        let start = index;
        let end = formula_name_end(formula, start);
        if end > start {
            let token = &formula[start..end];
            let marker_len = if token
                .get(..6)
                .is_some_and(|prefix| prefix.eq_ignore_ascii_case("_xlfn."))
            {
                6
            } else if token
                .get(..6)
                .is_some_and(|prefix| prefix.eq_ignore_ascii_case("_xlws."))
            {
                6
            } else {
                0
            };
            let marker_len = if token
                .get(..12)
                .is_some_and(|prefix| prefix.eq_ignore_ascii_case("_xlfn._xlws."))
            {
                12
            } else {
                marker_len
            };
            let valid_name = marker_len > 0
                && !token[marker_len..].is_empty()
                && token[marker_len..].chars().all(|character| {
                    character.is_alphanumeric() || matches!(character, '_' | '.' | '\\' | '$')
                });
            let after = formula[end..].trim_start();
            if valid_name && after.starts_with('(') {
                out.push_str(&formula[copied_from..start]);
                out.push_str(&token[marker_len..]);
                copied_from = end;
                index = end;
                continue;
            }
            index = end;
            continue;
        }
        let Some(character) = formula[index..].chars().next() else {
            break;
        };
        index += character.len_utf8();
    }
    out.push_str(&formula[copied_from..]);
    out
}

/// GladOffice: `_xlfn.ANCHORARRAY(F2)` → `F2#`, `_xlfn.SINGLE(x)` → `@x`
/// (`@(x)` when `x` is more than one operand) and `_xlpm.name` → `name`,
/// outside string literals, quoted sheet names and bracketed references
/// (docs/spec/editors.md, Formula storage forms). The save side writes the
/// file forms back (`packages/ooxml-repair`).
fn excel_display_forms(formula: &str) -> String {
    let bytes = formula.as_bytes();
    let mut out = String::with_capacity(formula.len());
    let mut index = 0;
    while index < bytes.len() {
        let byte = bytes[index];
        if byte == b'"' || byte == b'\'' {
            let end = quoted_end(bytes, index);
            out.push_str(&formula[index..end]);
            index = end;
            continue;
        }
        if byte == b'[' {
            let end = bracket_end(bytes, index);
            out.push_str(&formula[index..end]);
            index = end;
            continue;
        }
        if is_formula_name_byte(byte) {
            let end = name_end(bytes, index);
            let token = &formula[index..end];
            if token.len() > 6 && token[..6].eq_ignore_ascii_case("_xlpm.") {
                out.push_str(&token[6..]);
                index = end;
                continue;
            }
            let anchor = token.eq_ignore_ascii_case("_xlfn.ANCHORARRAY");
            let single = token.eq_ignore_ascii_case("_xlfn.SINGLE");
            if (anchor || single) && bytes.get(end) == Some(&b'(') {
                let close = group_end(bytes, end);
                if close > end + 1 && bytes[close - 1] == b')' {
                    let inner = excel_display_forms(formula[end + 1..close - 1].trim());
                    if anchor {
                        out.push_str(&inner);
                        out.push('#');
                    } else if operand_end(inner.as_bytes(), 0) == inner.len() {
                        out.push('@');
                        out.push_str(&inner);
                    } else {
                        out.push_str("@(");
                        out.push_str(&inner);
                        out.push(')');
                    }
                    index = close;
                    continue;
                }
            }
            out.push_str(token);
            index = end;
            continue;
        }
        out.push(byte as char);
        index += 1;
    }
    out
}

/// Name bytes of a formula token; any non-ASCII byte belongs to a name.
fn is_formula_name_byte(byte: u8) -> bool {
    byte >= 0x80
        || byte.is_ascii_alphanumeric()
        || matches!(byte, b'_' | b'.' | b'\\' | b'$' | b'?')
}

fn name_end(bytes: &[u8], mut index: usize) -> usize {
    while index < bytes.len() && is_formula_name_byte(bytes[index]) {
        index += 1;
    }
    index
}

fn quoted_end(bytes: &[u8], start: usize) -> usize {
    let quote = bytes[start];
    let mut index = start + 1;
    while index < bytes.len() {
        if bytes[index] == quote {
            if bytes.get(index + 1) == Some(&quote) {
                index += 2;
                continue;
            }
            return index + 1;
        }
        index += 1;
    }
    bytes.len()
}

fn bracket_end(bytes: &[u8], start: usize) -> usize {
    let mut depth = 0usize;
    for (index, byte) in bytes.iter().enumerate().skip(start) {
        if *byte == b'[' {
            depth += 1;
        } else if *byte == b']' {
            depth -= 1;
            if depth == 0 {
                return index + 1;
            }
        }
    }
    bytes.len()
}

/// End of the parenthesised group that opens at `start`.
fn group_end(bytes: &[u8], start: usize) -> usize {
    let mut depth = 0usize;
    let mut index = start;
    while index < bytes.len() {
        match bytes[index] {
            b'"' | b'\'' => {
                index = quoted_end(bytes, index);
                continue;
            }
            b'[' => {
                index = bracket_end(bytes, index);
                continue;
            }
            b'(' | b'{' => depth += 1,
            b')' | b'}' => {
                depth -= 1;
                if depth == 0 {
                    return index + 1;
                }
            }
            _ => {}
        }
        index += 1;
    }
    bytes.len()
}

/// End of a sheet prefix (`Sheet1!`, `'My sheet'!`) at `start`; `start` when none.
fn prefix_end(bytes: &[u8], start: usize) -> usize {
    let end = if bytes.get(start) == Some(&b'\'') {
        quoted_end(bytes, start)
    } else {
        name_end(bytes, start)
    };
    if end > start && bytes.get(end) == Some(&b'!') {
        end + 1
    } else {
        start
    }
}

/// End of the single operand `@` can stand before: a reference, range, name,
/// call or group (the same rule as the save side's).
fn operand_end(bytes: &[u8], start: usize) -> usize {
    if bytes.get(start) == Some(&b'(') {
        return group_end(bytes, start);
    }
    let mut index = prefix_end(bytes, start);
    let end = name_end(bytes, index);
    if end == index {
        return start;
    }
    index = end;
    match bytes.get(index) {
        Some(b'(') => return group_end(bytes, index),
        Some(b'[') => index = bracket_end(bytes, index),
        _ => {}
    }
    if bytes.get(index) == Some(&b':') {
        let from = prefix_end(bytes, index + 1);
        let to = name_end(bytes, from);
        if to > from {
            index = to;
        }
    }
    if bytes.get(index) == Some(&b'#') {
        index += 1;
    }
    index
}

fn formula_name_end(formula: &str, start: usize) -> usize {
    let mut end = start;
    for (offset, character) in formula[start..].char_indices() {
        if !character.is_alphanumeric() && !matches!(character, '_' | '.' | '\\' | '$') {
            break;
        }
        end = start + offset + character.len_utf8();
    }
    end
}

/// `ref` of a `<f t="array">` element; None for ordinary formulas.
pub(crate) fn array_formula_ref<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
) -> Result<Option<String>, SidecarError> {
    if attribute_value(reader, element, b"t")?.as_deref() != Some("array") {
        return Ok(None);
    }
    attribute_value(reader, element, b"ref")
}

/// `si` of a `<f t="shared">` element; None for ordinary formulas.
pub(crate) fn shared_formula_si<R: std::io::BufRead>(
    reader: &Reader<R>,
    element: &BytesStart<'_>,
) -> Result<Option<u32>, SidecarError> {
    if attribute_value(reader, element, b"t")?.as_deref() != Some("shared") {
        return Ok(None);
    }
    Ok(attribute_value(reader, element, b"si")?.and_then(|value| value.parse::<u32>().ok()))
}
