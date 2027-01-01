// SPDX-License-Identifier: Apache-2.0
//! What the renderer shows of a drawing or chart beyond upstream's reader.
use std::collections::{HashMap, HashSet};
use std::sync::atomic::AtomicBool;

use roxmltree::{Document, Node};
use serde::Serialize;
use zip::ZipArchive;

use super::memory_files::File;

use crate::archive::resolve_relationship_target;
use crate::visuals::{
    ColorContext, Relationship, cached_points, drawing_fill_color, formula_ref, group_xfrm,
    hidden_attribute, media_type_for_path, parse_anchor, parse_document, read_relationships,
    read_worksheet_envelope, relationship_id, shape_visual,
};
use crate::{
    SidecarError, WorkbookMetadata, normalize_worksheet_path, read_sheet_declarations,
    read_workbook_relationships, read_zip_string,
};

/// `c:dTable` flags; an absent flag is off.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartDataTable {
    pub horz_border: bool,
    pub vert_border: bool,
    pub outline: bool,
    pub keys: bool,
}

/// The data table Excel draws under the plot (`c:plotArea/c:dTable`).
pub(crate) fn data_table(chart: Option<Node<'_, '_>>) -> Option<ChartDataTable> {
    let table = chart?
        .children()
        .find(|node| node.has_tag_name("plotArea"))?
        .children()
        .find(|node| node.has_tag_name("dTable"))?;
    // CT_Boolean: a flag without @val is on
    let flag = |name| {
        table.children().any(|node| {
            node.has_tag_name(name) && !matches!(node.attribute("val"), Some("0") | Some("false"))
        })
    };
    Some(ChartDataTable {
        horz_border: flag("showHorzBorder"),
        vert_border: flag("showVertBorder"),
        outline: flag("showOutline"),
        keys: flag("showKeys"),
    })
}

/// What a line or stock plot draws across its own series at each category.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartRangeMarks {
    pub high_low: bool,
    pub up_down: bool,
    /// The same number for the series of one plot: two line plots have two axes.
    pub plot: usize,
}

pub(crate) fn range_marks(series: Node<'_, '_>) -> Option<ChartRangeMarks> {
    let plot = series.parent()?;
    let has = |name| plot.children().any(|node| node.has_tag_name(name));
    let (high_low, up_down) = (has("hiLowLines"), has("upDownBars"));
    (high_low || up_down).then(|| ChartRangeMarks {
        high_low,
        up_down,
        plot: plot.prev_siblings().count(),
    })
}

/// Whether the series' plot is measured by the axis `axis_infos` gives as the secondary one.
pub(crate) fn on_secondary_axis(series: Node<'_, '_>) -> bool {
    let Some(plot) = series.parent() else {
        return false;
    };
    let value = |node: Node<'_, '_>, name| {
        let child = node.children().find(|child| child.has_tag_name(name));
        child.and_then(|child| child.attribute("val").map(str::to_owned))
    };
    let (left, right): (Vec<_>, Vec<_>) = plot
        .next_siblings()
        .filter(|node| ["valAx", "catAx", "dateAx"].contains(&node.tag_name().name()))
        .map(|axis| (axis, value(axis, "axPos").unwrap_or_default()))
        .filter(|(axis, side)| side == "l" || (side == "r" && axis.has_tag_name("valAx")))
        .partition(|(_, side)| side == "l");
    let secondary = right.get(usize::from(left.is_empty()));
    secondary
        .and_then(|(axis, _)| value(*axis, "axId"))
        .is_some_and(|id| {
            plot.children()
                .any(|node| node.has_tag_name("axId") && node.attribute("val") == Some(&id))
        })
}

/// A series' `c:errBars`, its kinds named as the file names them.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartErrorBars {
    pub axis: String,
    pub side: String,
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plus: Option<Vec<f64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plus_ref: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minus: Option<Vec<f64>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub minus_ref: Option<String>,
    pub end_cap: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
}

pub(crate) fn child<'a, 'i>(node: Node<'a, 'i>, name: &str) -> Option<Node<'a, 'i>> {
    node.children().find(|child| child.has_tag_name(name))
}

fn child_value<'a>(node: Node<'a, '_>, name: &str) -> Option<&'a str> {
    child(node, name)?.attribute("val")
}

fn stroke_color(node: Node<'_, '_>, colors: &ColorContext) -> Option<String> {
    drawing_fill_color(child(child(node, "spPr")?, "ln")?, colors)
}

/// The numbers a part keeps of its cells, a blank one as 0.
fn cached_numbers(node: Node<'_, '_>) -> Vec<f64> {
    let number = |value: Option<String>| {
        let value = value.and_then(|value| value.trim().parse::<f64>().ok());
        value.filter(|value| value.is_finite()).unwrap_or(0.0)
    };
    cached_points(node).into_iter().map(number).collect()
}

/// The sizes of a bubble series, with what its plot says of them.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartBubbles {
    pub sizes: Vec<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sizes_ref: Option<String>,
    /// Percent of the usual size.
    pub scale: f64,
    /// A size is the bubble's width, not its area.
    pub by_width: bool,
}

pub(crate) fn bubbles(series: Node<'_, '_>) -> Option<ChartBubbles> {
    let plot = series
        .parent()
        .filter(|plot| plot.has_tag_name("bubbleChart"))?;
    let sizes = child(series, "bubbleSize");
    Some(ChartBubbles {
        sizes: sizes.map(cached_numbers).unwrap_or_default(),
        sizes_ref: sizes.and_then(formula_ref),
        scale: child_value(plot, "bubbleScale")
            .and_then(|scale| scale.trim_end_matches('%').parse::<f64>().ok())
            .map_or(100.0, |scale| scale.clamp(0.0, 300.0)),
        by_width: child_value(plot, "sizeRepresents") == Some("w"),
    })
}

pub(crate) fn error_bars(
    series: Node<'_, '_>,
    colors: &ColorContext,
) -> Option<Vec<ChartErrorBars>> {
    let bars = series
        .children()
        .filter(|node| node.has_tag_name("errBars"))
        .map(|bars| {
            let amounts = |name| {
                let node = child(bars, name);
                let numbers = node.map(cached_numbers).unwrap_or_default();
                (
                    (!numbers.is_empty()).then_some(numbers),
                    node.and_then(formula_ref),
                )
            };
            let (plus, plus_ref) = amounts("plus");
            let (minus, minus_ref) = amounts("minus");
            let text = |name, missing: &str| child_value(bars, name).unwrap_or(missing).to_owned();
            ChartErrorBars {
                axis: text("errDir", "y"),
                side: text("errBarType", "both"),
                kind: text("errValType", "fixedVal"),
                value: child_value(bars, "val")
                    .and_then(|value| value.parse().ok())
                    .filter(|value: &f64| value.is_finite()),
                plus,
                plus_ref,
                minus,
                minus_ref,
                end_cap: !matches!(child_value(bars, "noEndCap"), Some("1" | "true")),
                color: stroke_color(bars, colors),
            }
        })
        .collect::<Vec<_>>();
    (!bars.is_empty()).then_some(bars)
}

/// A series' `c:trendline`, its kind and dash named as the file names them.
#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartTrendline {
    pub kind: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub order: Option<u8>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub period: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub forward: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub backward: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub intercept: Option<f64>,
    pub r_squared: bool,
    pub equation: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    /// In points.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub dash: Option<String>,
}

pub(crate) fn trendlines(
    series: Node<'_, '_>,
    colors: &ColorContext,
) -> Option<Vec<ChartTrendline>> {
    let lines = series
        .children()
        .filter(|node| node.has_tag_name("trendline"))
        .map(|line| {
            let number = |name| {
                child_value(line, name)
                    .and_then(|value| value.parse::<f64>().ok())
                    .filter(|value| value.is_finite())
            };
            // a CT_Boolean without its value is true
            let flag = |name| {
                let node = child(line, name);
                node.is_some_and(|node| !matches!(node.attribute("val"), Some("0" | "false")))
            };
            let stroke = child(line, "spPr").and_then(|properties| child(properties, "ln"));
            let kind = child_value(line, "trendlineType").unwrap_or("linear");
            ChartTrendline {
                kind: kind.to_owned(),
                name: child(line, "name").and_then(|name| name.text().map(str::to_owned)),
                // what the kind does not use says nothing
                order: number("order")
                    .filter(|order| kind == "poly" && (2.0..=6.0).contains(order))
                    .map(|order| order as u8),
                period: number("period")
                    .filter(|period| kind == "movingAvg" && *period >= 2.0)
                    .map(|period| period as u32),
                forward: number("forward"),
                backward: number("backward"),
                intercept: number("intercept"),
                r_squared: flag("dispRSqr"),
                equation: flag("dispEq"),
                color: stroke_color(line, colors),
                width: stroke
                    .and_then(|stroke| stroke.attribute("w")?.parse::<f64>().ok())
                    .map(|width| width / 12700.0),
                dash: stroke
                    .and_then(|stroke| child_value(stroke, "prstDash"))
                    .map(str::to_owned),
            }
        })
        .collect::<Vec<_>>();
    (!lines.is_empty()).then_some(lines)
}

/// A picture's part and media type; none for a picture kept outside the package, whose target
/// is an address and never a part's path.
pub(crate) fn picture_part(
    drawing_path: &str,
    relationship: &Relationship,
) -> Result<(Option<String>, Option<String>), SidecarError> {
    if relationship.external {
        return Ok((None, None));
    }
    let path = resolve_relationship_target(drawing_path, &relationship.target)?;
    let media_type = media_type_for_path(&path).map(str::to_owned);
    Ok((Some(path), media_type))
}

/// A header picture uses the same relationship type. Only then do we need to scan
/// past the sheet's cells for the id of the notes drawing.
pub(crate) fn notes_drawing<'a>(
    archive: &mut ZipArchive<File>,
    path: &str,
    relationships: &'a HashMap<String, Relationship>,
) -> Option<&'a Relationship> {
    let mut drawings = relationships
        .values()
        .filter(|rel| rel.relationship_type.ends_with("/vmlDrawing"));
    let first = drawings.next()?;
    if drawings.next().is_none() {
        return Some(first);
    }
    let xml = read_worksheet_envelope(archive, path, &AtomicBool::new(false), &mut Default::default()).ok()?;
    let document = Document::parse(&xml).ok()?;
    let drawing = document
        .descendants()
        .find(|node| node.has_tag_name("legacyDrawing"))?;
    relationships.get(&relationship_id(drawing)?)
}

/// The alternative text on a `cNvPr`; empty is Office's "Mark as decorative".
pub(crate) fn alt_text(label: Node<'_, '_>) -> Option<String> {
    let marked = || {
        label.descendants().any(|node| {
            node.has_tag_name("decorative") && matches!(node.attribute("val"), Some("1" | "true"))
        })
    };
    match label.attribute("descr") {
        Some(text) if !text.is_empty() => Some(text.to_owned()),
        _ => marked().then(String::new),
    }
}

// Upstream flattens groups and leaves slicers without a drawing index.
pub(crate) fn keep_frames(
    book: &mut WorkbookMetadata,
    path: &std::path::Path,
) -> Result<(), SidecarError> {
    let sheets: HashSet<_> = book
        .visuals
        .iter()
        .filter(|v| v.anchor.edit_as.is_some() && v.drawing_index.is_none() && v.kind != "ole")
        .map(|v| v.sheet_id.clone())
        .collect();
    if sheets.is_empty() {
        return Ok(());
    }
    let mut archive = ZipArchive::new(File::open(path)?)?;
    let (entries, ..) = read_sheet_declarations(&mut archive)?;
    let targets = read_workbook_relationships(&mut archive)?;
    for (sheet, entry) in book.sheets.iter().zip(entries) {
        if !sheets.contains(&sheet.id) {
            continue;
        }
        let source = normalize_worksheet_path(&targets[&entry.relationship_id])?;
        let rels = read_relationships(&mut archive, &source)?;
        let drawing = rels.values().find(|r| r.relationship_type.ends_with("/drawing")).unwrap();
        let part = resolve_relationship_target(&source, &drawing.target)?;
        let xml = read_zip_string(&mut archive, &part)?;
        let doc = parse_document(&xml, &part)?;
        let anchors = doc.descendants().filter(|n| {
            matches!(n.tag_name().name(), "twoCellAnchor" | "oneCellAnchor" | "absoluteAnchor")
        });
        for (index, node) in anchors.enumerate() {
            let Some(anchor) = parse_anchor(node).filter(|a| a.explicit_to && a.edit_as.is_some())
            else {
                continue;
            };
            let label = node.descendants().find(|n| n.has_tag_name("cNvPr"));
            if label.is_some_and(hidden_attribute) {
                continue;
            }
            if let Some(frame) =
                node.children().find(|n| n.has_tag_name("grpSp")).and_then(group_xfrm)
            {
                let mut group = shape_visual(
                    frame,
                    anchor,
                    format!("group-{}-{index}", sheet.id),
                    &sheet.id,
                    None,
                    &ColorContext::default(),
                    &part,
                    &HashMap::new(),
                    Some(index),
                );
                group.kind = "group".into();
                group.alt_text = label.and_then(alt_text);
                book.visuals.push(group);
            } else if let Some(name) = node
                .descendants()
                .find(|n| n.has_tag_name("slicer") || n.has_tag_name("timeslicer"))
                .and_then(|n| n.attribute("name"))
                && let Some(slicer) = book.visuals.iter_mut().find(|v| {
                    v.kind == "slicer" && v.sheet_id == sheet.id && v.name.as_deref() == Some(name)
                })
            {
                slicer.drawing_path = Some(part.clone());
                slicer.drawing_index = Some(index);
            }
        }
    }
    Ok(())
}
