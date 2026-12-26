// SPDX-License-Identifier: Apache-2.0
//! Workbooks opened from bytes: a browser worker, the desktop app and the CLI have no path to
//! give. The bytes become a file in memory (`memory_files.rs`), which upstream's open reads.
use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::sync::atomic::AtomicBool;

use super::{browser, memory_files};
use crate::{
    CellRecord, ChunkData, FormulaCellsResult, MAX_FORMULA_CELLS, SidecarError, WorkbookMetadata,
    WorkbookSession, WorkbookSessions, preload_ranges,
};

fn unknown_session() -> SidecarError {
    SidecarError::InvalidRequest("Unknown workbook session.".into())
}

impl WorkbookSessions {
    /// Opens a workbook from its bytes. The session keeps this one copy of them
    /// (recalculation imports the same copy) and indexes each worksheet on its first read.
    pub fn open_bytes(
        &mut self,
        bytes: impl Into<Arc<[u8]>>,
        name: &str,
        locale: &str,
        short_date_format: Option<&str>,
    ) -> Result<WorkbookMetadata, SidecarError> {
        self.open_package(bytes.into(), name, locale, short_date_format, false)
    }

    /// The intermediate workbook of a split save (`generated`) has already passed the
    /// session's input checks.
    pub fn open_package(
        &mut self,
        bytes: Arc<[u8]>,
        name: &str,
        locale: &str,
        short_date_format: Option<&str>,
        generated: bool,
    ) -> Result<WorkbookMetadata, SidecarError> {
        browser::check_package(&bytes, generated)?;
        let path = memory_files::store(name, bytes);
        let opened =
            self.open_with_locale(&path, locale, short_date_format, &AtomicBool::new(false));
        match opened {
            Ok(mut metadata) => {
                if let Err(error) = super::visuals::keep_frames(&mut metadata, &path) {
                    self.close(&metadata.session_id)?;
                    return Err(error);
                }
                metadata.name = name.to_owned();
                Ok(metadata)
            }
            Err(error) => {
                memory_files::forget(&path);
                Err(error)
            }
        }
    }

    /// The workbook bytes and file name behind a session.
    pub fn source(&self, session_id: &str) -> Result<(Arc<[u8]>, String), SidecarError> {
        let path = self.session_path(session_id).ok_or_else(unknown_session)?;
        let name = path.file_name().unwrap_or_default().to_string_lossy();
        Ok((memory_files::bytes(&path)?, name.into_owned()))
    }

    /// Every formula cell of a sheet as its records hold it, a shared formula's followers
    /// included (upstream's reply only names their cells).
    pub fn read_all_formula_cells(
        &mut self,
        session_id: &str,
        sheet_id: &str,
    ) -> Result<FormulaCellsResult, SidecarError> {
        let known = self.read_formula_cells(session_id, sheet_id, false)?;
        let session = self.sessions.get(session_id).ok_or_else(unknown_session)?;
        let mut cells: Vec<CellRecord> = Vec::new();
        let mut truncated = known.truncated;
        for path in session.chunk_paths(sheet_id)? {
            let chunk = memory_files::chunk(&path)?;
            let mut formulas = chunk.cells.iter().filter(|cell| cell.formula.is_some());
            cells.extend(
                formulas
                    .by_ref()
                    .take(MAX_FORMULA_CELLS - cells.len())
                    .cloned(),
            );
            if formulas.next().is_some() {
                truncated = true;
                break;
            }
        }
        Ok(FormulaCellsResult {
            cells,
            shared_groups: Vec::new(),
            truncated,
            ..known
        })
    }
}

impl WorkbookSession {
    /// A sheet's cell records in row order.
    fn chunk_paths(&self, sheet_id: &str) -> Result<Vec<PathBuf>, SidecarError> {
        let sheet = self
            .sheets
            .iter()
            .position(|sheet| sheet.id == sheet_id)
            .ok_or_else(|| SidecarError::InvalidRequest("Unknown worksheet.".into()))?;
        let index = self.runtimes[sheet]
            .0
            .lock()
            .map_err(|_| SidecarError::Io("Worksheet index lock was poisoned.".into()))?;
        Ok(index
            .chunk_bounds
            .keys()
            .filter_map(|chunk| index.chunk_files.get(chunk).cloned())
            .collect())
    }

    /// Makes `bytes` the workbook of a one-sheet session and `chunks` the records of its
    /// sheet, which is then never read from its part.
    pub(crate) fn replace_sheet(
        &mut self,
        bytes: Arc<[u8]>,
        chunks: BTreeMap<usize, ChunkData>,
        last_row: usize,
    ) -> Result<(), SidecarError> {
        self.scheduler.demand(0)?;
        self.scheduler.close();
        memory_files::replace(&self.path, bytes);
        let mut index = self.runtimes[0]
            .0
            .lock()
            .map_err(|_| SidecarError::Io("Worksheet index lock was poisoned.".into()))?;
        index.indexed_through_row = Some(last_row);
        for (number, chunk) in chunks {
            let Some(bounds) = preload_ranges::chunk_bounds(&chunk) else {
                continue;
            };
            let path = self.cache_directory.join(format!("text-{number}"));
            memory_files::store_chunk(&path, chunk);
            index.chunk_bounds.insert(number, bounds);
            index.chunk_files.insert(number, path);
        }
        Ok(())
    }
}
