// SPDX-License-Identifier: Apache-2.0
//! What the renderer shows of a drawing or chart beyond upstream's reader.
use roxmltree::Node;
use serde::Serialize;

use crate::SidecarError;
use crate::archive::resolve_relationship_target;
use crate::visuals::{Relationship, media_type_for_path};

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
