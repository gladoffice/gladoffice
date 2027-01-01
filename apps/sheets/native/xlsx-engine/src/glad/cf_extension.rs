// SPDX-License-Identifier: Apache-2.0
//! The conditional formats a sheet has in its extension list alone (spreadsheet.md, Rules of the
//! file): Excel puts a rule there that reads another sheet, and an icon set newer than 2007's.
use std::collections::HashMap;

use quick_xml::events::Event;
use roxmltree::{Document, Node};
use serde::Serialize;

use super::visuals::child;
use crate::visuals::{ColorContext, parse_color, parse_dxf};
use crate::{Cfvo, ConditionalRule, SidecarError, parse_area_reference};

/// One icon of a set somebody put together.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CfIcon {
    pub set: String,
    pub id: u32,
}

/// Keeps the list as the reader passes over it.
pub(crate) struct ExtensionRules {
    list: quick_xml::Writer<Vec<u8>>,
    inside: bool,
}

impl ExtensionRules {
    pub(crate) fn new() -> Self {
        Self {
            list: quick_xml::Writer::new(Vec::new()),
            inside: false,
        }
    }

    pub(crate) fn pass(&mut self, event: &Event<'_>) -> Result<(), SidecarError> {
        match event {
            Event::Start(tag) if tag.local_name().as_ref() == "conditionalFormattings" => {
                self.inside = true;
            }
            Event::End(tag) if tag.local_name().as_ref() == "conditionalFormattings" => {
                self.inside = false;
            }
            _ if self.inside => self.list.write_event(event.borrow())?,
            _ => {}
        }
        Ok(())
    }

    /// The rules no rule of the sheet names by its id, in the order of the file: the save counts
    /// them in the same way (file-formats.ts).
    pub(crate) fn rules(
        self,
        named: &HashMap<String, usize>,
        colors: &ColorContext,
    ) -> Vec<ConditionalRule> {
        let list = String::from_utf8(self.list.into_inner()).unwrap_or_default();
        if list.is_empty() {
            return Vec::new();
        }
        // the prefixes are declared around what was kept
        let list = format!(
            r#"<list xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:x14="http://schemas.microsoft.com/office/spreadsheetml/2009/9/main" xmlns:xm="http://schemas.microsoft.com/office/excel/2006/main">{list}</list>"#
        );
        let Ok(document) = Document::parse(&list) else {
            return Vec::new();
        };
        document
            .root_element()
            .children()
            .filter(|node| node.has_tag_name("conditionalFormatting"))
            .flat_map(|block| {
                let ranges = text(block, "sqref")
                    .unwrap_or_default()
                    .split_whitespace()
                    .filter_map(parse_area_reference)
                    .collect::<Vec<_>>();
                block
                    .children()
                    .filter(|node| !ranges.is_empty() && node.has_tag_name("cfRule"))
                    .filter(|rule| {
                        rule.attribute("id")
                            .is_some_and(|id| !named.contains_key(id.trim()))
                    })
                    .filter_map(|rule| {
                        Some(ConditionalRule {
                            ranges: ranges.clone(),
                            ..extension_rule(rule, colors)?
                        })
                    })
                    .collect::<Vec<_>>()
            })
            .collect()
    }
}

fn text<'a>(node: Node<'a, '_>, name: &str) -> Option<&'a str> {
    child(node, name)?.text()
}

fn flag(node: Node<'_, '_>, name: &str) -> Option<bool> {
    node.attribute(name)
        .map(|value| matches!(value, "1" | "true"))
}

fn extension_rule(rule: Node<'_, '_>, colors: &ColorContext) -> Option<ConditionalRule> {
    let scale = ["iconSet", "colorScale"]
        .iter()
        .find_map(|name| child(rule, name));
    let parts = |name: &'static str| {
        scale
            .into_iter()
            .flat_map(|node| node.children())
            .filter(move |node| node.has_tag_name(name))
    };
    let set = child(rule, "iconSet");
    Some(ConditionalRule {
        rule_type: rule.attribute("type").unwrap_or("unknown").into(),
        operator: rule
            .attribute("operator")
            .or(rule.attribute("timePeriod"))
            .map(Into::into),
        formulas: rule
            .children()
            .filter(|node| node.has_tag_name("f"))
            .map(|node| node.text().unwrap_or_default().to_owned())
            .collect(),
        text: rule.attribute("text").map(Into::into),
        priority: rule.attribute("priority")?.parse().ok()?,
        stop_if_true: flag(rule, "stopIfTrue").unwrap_or(false),
        above_average: flag(rule, "aboveAverage").unwrap_or(true),
        equal_average: flag(rule, "equalAverage").unwrap_or(false),
        cfvos: parts("cfvo")
            .map(|stop| Cfvo {
                kind: stop.attribute("type").unwrap_or("num").into(),
                value: text(stop, "f").map(Into::into),
                gte: flag(stop, "gte").filter(|gte| !gte),
            })
            .collect(),
        colors: parts("color")
            .filter_map(|node| parse_color(node, colors))
            .collect(),
        icon_set_name: set.map(|set| set.attribute("iconSet").unwrap_or("3TrafficLights1").into()),
        icon_reverse: set.and_then(|set| flag(set, "reverse")).unwrap_or(false),
        show_value: set.and_then(|set| flag(set, "showValue")).unwrap_or(true),
        icons: parts("cfIcon")
            .filter_map(|icon| {
                Some(CfIcon {
                    set: icon.attribute("iconSet")?.into(),
                    id: icon.attribute("iconId")?.parse().ok()?,
                })
            })
            .collect(),
        dxf: child(rule, "dxf").map(|dxf| parse_dxf(dxf, colors)),
        ..ConditionalRule::default()
    })
}
