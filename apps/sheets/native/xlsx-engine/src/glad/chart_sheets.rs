// SPDX-License-Identifier: Apache-2.0
//! Which sheets of a workbook have no cells.
use std::collections::HashSet;

use zip::ZipArchive;

use super::memory_files::File;
use crate::SidecarError;
use crate::xml_util::read_zip_string;

/// The relationship ids of chart sheets and Excel 5 dialog sheets.
pub(crate) fn relationship_ids(
    archive: &mut ZipArchive<File>,
) -> Result<HashSet<String>, SidecarError> {
    const PATH: &str = "xl/_rels/workbook.xml.rels";
    let xml = read_zip_string(archive, PATH)?;
    let document = crate::visuals::parse_document(&xml, PATH)?;
    Ok(document
        .descendants()
        .filter(|node| {
            node.attribute("Type")
                .is_some_and(|kind| kind.ends_with("/chartsheet") || kind.ends_with("/dialogsheet"))
        })
        .filter_map(|node| node.attribute("Id").map(str::to_owned))
        .collect())
}
