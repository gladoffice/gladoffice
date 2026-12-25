// SPDX-License-Identifier: Apache-2.0
//! Upstream's cache of indexed cells, kept as records instead of JSON files: the files here are
//! in memory, and the records share their texts with the string table. Same calls as upstream's
//! `chunks.rs`, which is left out (UPSTREAM.md).
use super::*;
use std::ops::RangeInclusive;

/// About what one record takes, for upstream's budget of sheets read ahead.
const CELL_BYTES: usize = 100;

pub(crate) fn write_chunk(
    path: &Path,
    chunk: &mut ChunkData,
    reserve_bytes: impl FnOnce(usize) -> Result<(), SidecarError>,
) -> Result<(), SidecarError> {
    reserve_bytes(chunk.cells.len() * CELL_BYTES)?;
    let mut chunk = std::mem::take(chunk);
    chunk.cells.shrink_to_fit();
    chunk.rows.shrink_to_fit();
    fs::store_chunk(path, chunk);
    Ok(())
}

pub(crate) fn read_chunk(
    path: &Path,
    columns: RangeInclusive<usize>,
    with_rows: bool,
) -> Result<ChunkData, SidecarError> {
    let stored = fs::chunk(path)?;
    Ok(ChunkData {
        cells: stored
            .cells
            .iter()
            .filter(|cell| columns.contains(&cell.column))
            .cloned()
            .collect(),
        rows: if with_rows {
            stored.rows.clone()
        } else {
            Vec::new()
        },
    })
}
