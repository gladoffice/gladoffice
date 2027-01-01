// SPDX-License-Identifier: Apache-2.0
//! A cell's gradient fill, which upstream's reader mixes into one color (spreadsheet.md, Gradient
//! fills), in the form the save takes one.
use roxmltree::Node;
use serde::Serialize;

use super::visuals::child;
use crate::visuals::{ColorContext, parse_color};

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CellGradient {
    #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
    pub kind: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub angle: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub left: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub right: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub top: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bottom: Option<f64>,
    pub stops: Vec<CellGradientStop>,
}

#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CellGradientStop {
    pub position: f64,
    pub color: String,
}

pub(crate) fn cell_gradient(fill: Node<'_, '_>, colors: &ColorContext) -> Option<CellGradient> {
    let gradient = child(fill, "gradientFill")?;
    let number = |node: Node<'_, '_>, name| {
        let value = node.attribute(name)?.parse::<f64>().ok()?;
        value.is_finite().then_some(value)
    };
    let stops = gradient
        .children()
        .filter(|node| node.has_tag_name("stop"))
        .filter_map(|stop| {
            Some(CellGradientStop {
                position: number(stop, "position")?.clamp(0.0, 1.0),
                color: parse_color(child(stop, "color")?, colors)?,
            })
        })
        .collect::<Vec<_>>();
    // what the save's schema holds
    if !(2..=10).contains(&stops.len()) {
        return None;
    }
    let path = gradient.attribute("type") == Some("path");
    let edge = |name| number(gradient, name).filter(|value| path && (0.0..=1.0).contains(value));
    Some(CellGradient {
        kind: path.then_some("path"),
        angle: number(gradient, "degree")
            .filter(|_| !path)
            .map(|angle| angle.rem_euclid(360.0)),
        left: edge("left"),
        right: edge("right"),
        top: edge("top"),
        bottom: edge("bottom"),
        stops,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use roxmltree::Document;

    fn read(gradient: &str) -> serde_json::Value {
        let xml = format!("<fill>{gradient}</fill>");
        let document = Document::parse(&xml).unwrap();
        let colors = ColorContext::default();
        serde_json::to_value(cell_gradient(document.root_element(), &colors)).unwrap()
    }

    #[test]
    fn a_gradient_fill_keeps_its_stops_and_direction() {
        let stops = r#"<stop position="0"><color rgb="FF92C4FC"/></stop><stop position="1"><color rgb="FF4B8FD9"/></stop>"#;
        let wire = serde_json::json!([
            {"position": 0.0, "color": "#92C4FC"},
            {"position": 1.0, "color": "#4B8FD9"}
        ]);
        assert_eq!(
            read(&format!(
                r#"<gradientFill degree="-90">{stops}</gradientFill>"#
            )),
            serde_json::json!({"angle": 270.0, "stops": wire})
        );
        assert_eq!(
            read(&format!(
                r#"<gradientFill type="path" left="0.5" top="2">{stops}</gradientFill>"#
            )),
            serde_json::json!({"type": "path", "left": 0.5, "stops": wire})
        );
        assert!(read(r#"<gradientFill><stop position="0"/></gradientFill>"#).is_null());
    }
}
