// SPDX-License-Identifier: Apache-2.0
//! What the renderer shows of a drawing or chart beyond upstream's reader.
use std::collections::HashMap;
use std::sync::atomic::AtomicBool;

use roxmltree::{Document, Node};
use serde::Serialize;
use zip::ZipArchive;

use super::memory_files::File;

use crate::SidecarError;
use crate::archive::resolve_relationship_target;
use crate::visuals::{Relationship, media_type_for_path, read_worksheet_envelope, relationship_id};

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

/// A flag of a series' trendline (`dispEq`, `dispRSqr`).
pub(crate) fn trendline_flag(series: Node<'_, '_>, name: &str) -> Option<bool> {
    series
        .children()
        .find(|node| node.has_tag_name("trendline"))?
        .children()
        .find(|node| node.has_tag_name(name))?
        .attribute("val")
        .map(|value| value == "1" || value == "true")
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
    let xml = read_worksheet_envelope(archive, path, &AtomicBool::new(false)).ok()?;
    let document = Document::parse(&xml).ok()?;
    let drawing = document
        .descendants()
        .find(|node| node.has_tag_name("legacyDrawing"))?;
    relationships.get(&relationship_id(drawing)?)
}
