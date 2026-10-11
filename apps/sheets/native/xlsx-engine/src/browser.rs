// SPDX-License-Identifier: Apache-2.0
//! Byte-only archive operations for the browser's dedicated worker.
use crate::{SidecarError, archive, source_file::SourceFile};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::{Cursor, Write};
use std::sync::Arc;
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

/// Workbooks live in worker memory, so inputs are bounded.
pub const MAX_WORKBOOK_BYTES: usize = 128 * 1024 * 1024;
pub const MAX_ENTRY_BYTES: u64 = 64 * 1024 * 1024;
pub const MAX_TOTAL_UNCOMPRESSED_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BytesEntry {
    pub name: String,
    pub bytes: Vec<u8>,
}

pub fn open_archive(bytes: &[u8]) -> Result<ZipArchive<SourceFile>, SidecarError> {
    if bytes.len() > MAX_WORKBOOK_BYTES {
        return Err(SidecarError::Workbook(
            "Workbook exceeds the browser's 128 MiB input limit.".into(),
        ));
    }
    let mut zip = ZipArchive::new(SourceFile::new(Arc::from(bytes)))?;
    archive::validate_entries(&mut zip)?;
    let mut total = 0u64;
    for i in 0..zip.len() {
        let entry = zip.by_index_raw(i)?;
        if entry.size() > MAX_ENTRY_BYTES {
            return Err(SidecarError::Workbook(
                "An archive entry exceeds the browser's 64 MiB limit.".into(),
            ));
        }
        total = total
            .checked_add(entry.size())
            .ok_or_else(|| SidecarError::Workbook("Invalid archive size".into()))?;
    }
    if total > MAX_TOTAL_UNCOMPRESSED_BYTES {
        return Err(SidecarError::Workbook(
            "Workbook exceeds the browser's 256 MiB expanded limit.".into(),
        ));
    }
    // Declared ZIP sizes alone cannot stop an under-declared DEFLATE bomb.
    // Validate actual decoded lengths once before the shared upstream readers.
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i)?;
        let declared = entry.size();
        crate::xml_util::copy_entry_bounded(
            &mut entry,
            declared,
            MAX_ENTRY_BYTES,
            &mut std::io::sink(),
        )?;
    }
    Ok(zip)
}

pub fn manifest(bytes: &[u8]) -> Result<Vec<archive::ArchiveEntry>, SidecarError> {
    archive::manifest_of(&mut open_archive(bytes)?)
}

pub fn read_entries(bytes: &[u8], names: &[String]) -> Result<Vec<BytesEntry>, SidecarError> {
    let mut zip = open_archive(bytes)?;
    let mut total = 0u64;
    let mut entries = Vec::new();
    for name in names {
        let mut entry = crate::zip_entry(&mut zip, name)
            .map_err(|_| SidecarError::Workbook(format!("Workbook is missing {name}.")))?;
        let declared = entry.size();
        total = total.saturating_add(declared);
        if total > MAX_TOTAL_UNCOMPRESSED_BYTES {
            return Err(SidecarError::Workbook(
                "Requested entries exceed the browser memory limit".into(),
            ));
        }
        let mut bytes = Vec::new();
        crate::xml_util::copy_entry_bounded(&mut entry, declared, MAX_ENTRY_BYTES, &mut bytes)?;
        entries.push(BytesEntry {
            name: name.clone(),
            bytes,
        });
    }
    Ok(entries)
}

pub fn scan_entries(
    bytes: &[u8],
    names: &[String],
    needle: &str,
) -> Result<Vec<String>, SidecarError> {
    if needle.is_empty() {
        return Err(SidecarError::InvalidRequest(
            "Scan needle must not be empty".into(),
        ));
    }
    let mut zip = open_archive(bytes)?;
    let mut found = Vec::new();
    for name in names {
        let entry = crate::zip_entry(&mut zip, name)
            .map_err(|_| SidecarError::Workbook(format!("Workbook is missing {name}.")))?;
        if archive::entry_text_contains(entry, needle)? {
            found.push(name.clone());
        }
    }
    Ok(found)
}

pub fn save_archive(
    bytes: &[u8],
    replacements: &[BytesEntry],
    removals: &[String],
    additions: &[BytesEntry],
) -> Result<Vec<u8>, SidecarError> {
    let mut zip = open_archive(bytes)?;
    if replacements.is_empty() && removals.is_empty() && additions.is_empty() {
        return Ok(bytes.to_vec());
    }
    let before = archive::manifest_of(&mut zip)?;
    let source_names = before
        .iter()
        .map(|e| e.name.as_str())
        .collect::<HashSet<_>>();
    fn names_of(entries: &[BytesEntry]) -> Vec<&str> {
        entries.iter().map(|e| e.name.as_str()).collect()
    }
    archive::validate_edit_sets(
        &source_names,
        &names_of(replacements),
        &removals.iter().map(String::as_str).collect::<Vec<_>>(),
        &names_of(additions),
    )?;
    let replacements = replacements
        .iter()
        .map(|e| (e.name.as_str(), e))
        .collect::<HashMap<_, _>>();
    let removals = removals.iter().map(String::as_str).collect::<HashSet<_>>();
    let names = archive::canonical_names(&zip);
    let mut writer = ZipWriter::new(Cursor::new(Vec::new()));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    for (index, name) in names.into_iter().enumerate() {
        let Some(name) = name else { continue };
        if removals.contains(name.as_str()) {
            continue;
        }
        if let Some(entry) = replacements.get(name.as_str()) {
            if entry.bytes.len() as u64 > MAX_ENTRY_BYTES {
                return Err(SidecarError::InvalidRequest(
                    "Replacement exceeds the browser entry limit".into(),
                ));
            }
            writer.start_file(&name, options)?;
            writer.write_all(&entry.bytes)?;
        } else {
            writer.raw_copy_file_rename(zip.by_index_raw(index)?, &name)?;
        }
    }
    for entry in additions {
        if entry.bytes.len() as u64 > MAX_ENTRY_BYTES {
            return Err(SidecarError::InvalidRequest(
                "Addition exceeds the browser entry limit".into(),
            ));
        }
        writer.start_file(&entry.name, options)?;
        writer.write_all(&entry.bytes)?;
    }
    let output = writer.finish()?.into_inner();
    open_archive(&output)?;
    Ok(output)
}
