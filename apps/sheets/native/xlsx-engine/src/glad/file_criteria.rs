// SPDX-License-Identifier: Apache-2.0
//! The criteria of a sheet's filter that the grid has no form for (date groups, top 10, dynamic,
//! colour and icon ones), as the file writes them: the grid keeps them with their column and the
//! save writes them back.
use quick_xml::events::Event;
use quick_xml::{Reader, Writer};
use serde::Serialize;

use crate::SidecarError;

#[derive(Clone, Debug, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FileCriterion {
    pub col_id: usize,
    /// What stands inside the column's `<filterColumn>`.
    pub file: String,
}

#[derive(Default)]
pub(crate) struct FileCriteria {
    column: Option<usize>,
    inside: Vec<u8>,
    unshown: bool,
    pub(crate) found: Vec<FileCriterion>,
}

impl FileCriteria {
    /// Takes the next event of the `<autoFilter>`.
    pub(crate) fn read<R: std::io::BufRead>(
        &mut self,
        reader: &Reader<R>,
        event: &Event<'_>,
    ) -> Result<(), SidecarError> {
        match event {
            Event::Start(element) if element.local_name().as_ref() == "filterColumn" => {
                let id = crate::xml_util::attribute_value(reader, element, "colId")?;
                self.column = id.and_then(|id| id.parse().ok()).filter(|id| *id <= 16_383);
                self.inside.clear();
                self.unshown = false;
                return Ok(());
            }
            Event::End(element) if element.local_name().as_ref() == "filterColumn" => {
                let file = String::from_utf8(std::mem::take(&mut self.inside)).ok();
                if let (Some(col_id), Some(file)) = (self.column.take(), file)
                    && self.unshown
                    && self.found.len() < 1_000
                {
                    self.found.push(FileCriterion { col_id, file });
                }
                return Ok(());
            }
            Event::Start(element) | Event::Empty(element) => {
                self.unshown |= !matches!(
                    element.local_name().as_ref(),
                    "filters" | "filter" | "customFilters" | "customFilter"
                );
            }
            _ => {}
        }
        if self.column.is_some() {
            Writer::new(&mut self.inside).write_event(event.borrow())?;
        }
        Ok(())
    }
}
