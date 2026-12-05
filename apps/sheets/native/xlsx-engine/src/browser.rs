// SPDX-License-Identifier: Apache-2.0
//! Byte-only archive operations for the browser's dedicated worker.
//!
//! `open_archive` runs the full decompression-bomb check once, when a
//! workbook is opened for parsing. The archive commands that follow
//! (manifest, entry reads, scans, save) get the workbook bytes from the
//! caller again; they parse only the central directory and inflate only the
//! entries they were asked for, each bounded by its declared size.
use crate::{SidecarError, archive, source_file::SourceFile};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::io::{Cursor, Read, Seek, Write};
use std::sync::Arc;
use zip::{CompressionMethod, ZipArchive, ZipWriter, write::SimpleFileOptions};

#[path = "part_stream.rs"]
pub(crate) mod part_stream;
pub use part_stream::{BytePatch, PartPatch, SheetRows};

/// Workbooks live in worker memory, so inputs are bounded.
pub const MAX_WORKBOOK_BYTES: usize = 128 * 1024 * 1024;
/// Largest materialized part or XML fragment; streams may exceed this size.
pub const MAX_ENTRY_BYTES: u64 = 64 * 1024 * 1024;
pub const MAX_TOTAL_UNCOMPRESSED_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BytesEntry {
    pub name: String,
    pub bytes: Vec<u8>,
}

/// Opens a workbook for the shared parsers: the central-directory checks plus
/// the actual decoded length of every entry, because declared ZIP sizes alone
/// cannot stop an under-declared DEFLATE bomb. Large worksheet metadata is kept
/// for the opening readers, then released with the returned map.
pub fn open_archive(
    bytes: Arc<[u8]>,
    generated: bool,
) -> Result<
    (
        ZipArchive<SourceFile>,
        std::collections::HashMap<String, SheetRows>,
    ),
    SidecarError,
> {
    if !generated {
        check_input_size(bytes.len())?;
    }
    let mut zip = ZipArchive::new(SourceFile::new(bytes))?;
    check_central_directory(&mut zip, generated)?;
    let mut metadata = std::collections::HashMap::new();
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i)?;
        let declared = entry.size();
        if declared > MAX_ENTRY_BYTES
            && entry.name().rsplit('.').next().is_some_and(|extension| {
                extension.eq_ignore_ascii_case("xml") || extension.eq_ignore_ascii_case("rels")
            })
        {
            let name = entry.name().to_owned();
            let worksheet = crate::archive::canonical_entry_name(&name).is_some_and(|path| {
                let path = path.to_ascii_lowercase();
                path.starts_with("xl/worksheets/") && path.ends_with(".xml")
            });
            let input = Bounded {
                inner: entry,
                left: declared,
            };
            if worksheet {
                metadata.insert(name, part_stream::select_rows(input, &[])?);
            } else {
                part_stream::validate_xml_stream(input)?;
            }
        } else {
            crate::xml_util::copy_entry_bounded(
                &mut entry,
                declared,
                MAX_TOTAL_UNCOMPRESSED_BYTES,
                &mut std::io::sink(),
            )?;
        }
    }
    Ok((zip, metadata))
}

/// The archive behind an archive command, borrowed rather than copied.
fn archive_of(bytes: &[u8], generated: bool) -> Result<ZipArchive<Cursor<&[u8]>>, SidecarError> {
    if !generated {
        check_input_size(bytes.len())?;
    }
    let mut zip = ZipArchive::new(Cursor::new(bytes))?;
    check_central_directory(&mut zip, generated)?;
    Ok(zip)
}

/// An original Office ZIP: the input checks of a fresh open, then every part decoded once to
/// its declared size (an under-declared DEFLATE part is refused before a converter reads it).
pub(crate) fn check_office_zip(bytes: &[u8]) -> Result<(), SidecarError> {
    let mut zip = archive_of(bytes, false)?;
    for i in 0..zip.len() {
        let mut entry = zip.by_index(i)?;
        let declared = entry.size();
        crate::xml_util::copy_entry_bounded(
            &mut entry,
            declared,
            MAX_TOTAL_UNCOMPRESSED_BYTES,
            &mut std::io::sink(),
        )?;
    }
    Ok(())
}

fn check_input_size(length: usize) -> Result<(), SidecarError> {
    if length > MAX_WORKBOOK_BYTES {
        return Err(SidecarError::Workbook(
            "Workbook exceeds the browser's 128 MiB input limit.".into(),
        ));
    }
    Ok(())
}

/// Safe entry names and declared sizes; reads no entry data.
fn check_central_directory<R: Read + Seek>(
    zip: &mut ZipArchive<R>,
    generated: bool,
) -> Result<(), SidecarError> {
    archive::validate_entries(zip)?;
    if generated {
        return Ok(());
    }
    let mut total = 0u64;
    for i in 0..zip.len() {
        let entry = zip.by_index_raw(i)?;
        total = total
            .checked_add(entry.size())
            .ok_or_else(|| SidecarError::Workbook("Invalid archive size".into()))?;
    }
    if total > MAX_TOTAL_UNCOMPRESSED_BYTES {
        return Err(SidecarError::Workbook(
            "Workbook exceeds the browser's 256 MiB expanded limit.".into(),
        ));
    }
    Ok(())
}

fn missing(name: &str) -> SidecarError {
    SidecarError::Workbook(format!("Workbook is missing {name}."))
}

pub fn manifest(bytes: &[u8], generated: bool) -> Result<Vec<archive::ArchiveEntry>, SidecarError> {
    archive::manifest_of(&mut archive_of(bytes, generated)?)
}

pub fn read_entries(
    bytes: &[u8],
    names: &[String],
    generated: bool,
) -> Result<Vec<BytesEntry>, SidecarError> {
    let mut zip = archive_of(bytes, generated)?;
    let mut entries = Vec::with_capacity(names.len());
    let mut total = 0u64;
    for name in names {
        let mut entry = crate::zip_entry(&mut zip, name).map_err(|_| missing(name))?;
        let declared = entry.size();
        total = total.saturating_add(declared);
        if total > MAX_TOTAL_UNCOMPRESSED_BYTES {
            return Err(SidecarError::Workbook(
                "Requested entries exceed the browser memory limit".into(),
            ));
        }
        if declared > MAX_ENTRY_BYTES {
            return Err(SidecarError::Workbook("An archive entry exceeds the browser's 64 MiB allocation limit. Read selected rows instead.".into()));
        }
        let mut bytes = Vec::with_capacity(declared as usize);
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
    generated: bool,
) -> Result<Vec<String>, SidecarError> {
    if needle.is_empty() {
        return Err(SidecarError::InvalidRequest(
            "Scan needle must not be empty".into(),
        ));
    }
    let mut zip = archive_of(bytes, generated)?;
    let mut found = Vec::new();
    for name in names {
        let entry = crate::zip_entry(&mut zip, name).map_err(|_| missing(name))?;
        let left = entry.size();
        if archive::entry_text_contains(Bounded { inner: entry, left }, needle)? {
            found.push(name.clone());
        }
    }
    Ok(found)
}

/// The array formula ranges of one worksheet entry, read as a stream (any size).
pub fn array_ranges(
    bytes: &[u8],
    name: &str,
    generated: bool,
) -> Result<Vec<String>, SidecarError> {
    let mut zip = archive_of(bytes, generated)?;
    let entry = crate::zip_entry(&mut zip, name).map_err(|_| missing(name))?;
    let left = entry.size();
    archive::entry_array_ranges(Bounded { inner: entry, left })
}

/// Fails a read that inflates past the entry's declared size, so a scan
/// costs what the entry claims.
struct Bounded<R> {
    inner: R,
    left: u64,
}

impl<R: Read> Read for Bounded<R> {
    fn read(&mut self, out: &mut [u8]) -> std::io::Result<usize> {
        let allowed = out.len().min(self.left.saturating_add(1) as usize);
        let read = self.inner.read(&mut out[..allowed])?;
        self.left = self.left.checked_sub(read as u64).ok_or_else(|| {
            std::io::Error::new(
                std::io::ErrorKind::InvalidData,
                "ZIP entry inflates past the size it declares.",
            )
        })?;
        Ok(read)
    }
}

pub fn read_sheet_rows(
    bytes: &[u8],
    name: &str,
    rows: &[u32],
    generated: bool,
) -> Result<SheetRows, SidecarError> {
    let mut zip = archive_of(bytes, generated)?;
    let entry = crate::zip_entry(&mut zip, name).map_err(|_| missing(name))?;
    let left = entry.size();
    part_stream::select_rows(Bounded { inner: entry, left }, rows)
}

pub fn save_archive(
    bytes: &[u8],
    replacements: &[BytesEntry],
    removals: &[String],
    additions: &[BytesEntry],
) -> Result<Vec<u8>, SidecarError> {
    save_archive_patched(bytes, replacements, removals, additions, &[], false)
}

pub fn save_archive_patched(
    bytes: &[u8],
    replacements: &[BytesEntry],
    removals: &[String],
    additions: &[BytesEntry],
    patches: &[PartPatch],
    generated: bool,
) -> Result<Vec<u8>, SidecarError> {
    let mut zip = archive_of(bytes, generated)?;
    if replacements.is_empty() && removals.is_empty() && additions.is_empty() && patches.is_empty()
    {
        check_reopens(bytes)?;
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
        &names_of(replacements)
            .into_iter()
            .chain(patches.iter().map(|p| p.name.as_str()))
            .collect::<Vec<_>>(),
        &removals.iter().map(String::as_str).collect::<Vec<_>>(),
        &names_of(additions),
    )?;
    if replacements
        .iter()
        .chain(additions)
        .any(|entry| entry.bytes.len() as u64 > MAX_ENTRY_BYTES)
    {
        return Err(SidecarError::InvalidRequest(
            "An edited part exceeds the browser entry limit".into(),
        ));
    }
    let replacements = replacements
        .iter()
        .map(|e| (e.name.as_str(), e))
        .collect::<HashMap<_, _>>();
    let removals = removals.iter().map(String::as_str).collect::<HashSet<_>>();
    let patches = patches
        .iter()
        .map(|patch| (patch.name.as_str(), &patch.patches))
        .collect::<HashMap<_, _>>();
    let mut total = additions
        .iter()
        .map(|entry| entry.bytes.len() as u64)
        .sum::<u64>();
    for entry in &before {
        if removals.contains(entry.name.as_str()) {
            continue;
        }
        let size = if let Some(replacement) = replacements.get(entry.name.as_str()) {
            replacement.bytes.len() as u64
        } else if let Some(patches) = patches.get(entry.name.as_str()) {
            part_stream::patched_size(entry.uncompressed_size, patches)?
        } else {
            entry.uncompressed_size
        };
        total = total
            .checked_add(size)
            .ok_or_else(|| SidecarError::Workbook("Invalid archive size".into()))?;
    }
    // the output must pass a fresh open, a generated session's included (a recovery copy
    // the app could not reopen would hide the edits it holds)
    if total > MAX_TOTAL_UNCOMPRESSED_BYTES {
        return Err(refused_save("256 MiB expanded limit"));
    }
    let names = archive::canonical_names(&zip);
    let mut writer = ZipWriter::new(Cursor::new(Vec::with_capacity(bytes.len())));
    let options = SimpleFileOptions::default().compression_method(CompressionMethod::Deflated);
    for (index, name) in names.into_iter().enumerate() {
        let Some(name) = name else { continue };
        if removals.contains(name.as_str()) {
            continue;
        }
        if let Some(entry) = replacements.get(name.as_str()) {
            writer.start_file(&name, options)?;
            writer.write_all(&entry.bytes)?;
        } else if let Some(patches) = patches.get(name.as_str()) {
            writer.start_file(&name, options.compression_level(Some(1)))?;
            let entry = zip.by_index(index)?;
            let declared = entry.size();
            part_stream::copy_patched(entry, declared, patches, &mut writer)?;
        } else {
            writer.raw_copy_file_rename(zip.by_index_raw(index)?, &name)?;
        }
    }
    for entry in additions {
        writer.start_file(&entry.name, options)?;
        writer.write_all(&entry.bytes)?;
    }
    let output = writer.finish()?.into_inner();
    // Untouched entries are raw copies and edited ones are size-checked above,
    // so the output needs only the central-directory checks, not inflating.
    check_reopens(&output)?;
    Ok(output)
}

/// A written workbook passes the checks a fresh open applies, whatever its session was.
fn check_reopens(output: &[u8]) -> Result<(), SidecarError> {
    if output.len() > MAX_WORKBOOK_BYTES {
        return Err(refused_save("128 MiB input limit"));
    }
    let mut zip = ZipArchive::new(Cursor::new(output))?;
    check_central_directory(&mut zip, false).map_err(|error| match error {
        SidecarError::Workbook(message) if message.contains("expanded limit") => {
            refused_save("256 MiB expanded limit")
        }
        other => other,
    })
}

fn refused_save(limit: &str) -> SidecarError {
    SidecarError::Workbook(format!(
        "The saved workbook would exceed the browser's {limit}, so it could not be opened again."
    ))
}
