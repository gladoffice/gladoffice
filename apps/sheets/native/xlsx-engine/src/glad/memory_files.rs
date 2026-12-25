// SPDX-License-Identifier: Apache-2.0
//! The file system upstream's reader works on. A browser worker has none, and the desktop app
//! and the CLI hand over bytes: a path under `ROOT` is a file in memory, every other path is on
//! the disk (upstream's own tests). Named like `std::fs`, so the reader differs from upstream in
//! its `use` lines only.
use std::collections::HashMap;
use std::io::{self, Cursor, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Arc, LazyLock, Mutex, MutexGuard};

use crate::ChunkData;

/// No path of a disk starts with this name.
const ROOT: &str = "gladoffice-memory:";

enum Stored {
    Directory,
    Bytes(Arc<[u8]>),
    /// A block of a sheet's cells, never written out as JSON (`chunks.rs`).
    Chunk(Arc<ChunkData>),
}

static STORED: LazyLock<Mutex<HashMap<PathBuf, Stored>>> = LazyLock::new(Default::default);

fn stored() -> MutexGuard<'static, HashMap<PathBuf, Stored>> {
    STORED
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

fn not_found() -> io::Error {
    io::ErrorKind::NotFound.into()
}

pub(crate) fn root() -> PathBuf {
    PathBuf::from(ROOT)
}

pub(crate) fn in_memory(path: &Path) -> bool {
    path.starts_with(ROOT)
}

/// A new file in memory that holds `bytes`, called `name` as far as a path can say it.
pub(crate) fn store(name: &str, bytes: Arc<[u8]>) -> PathBuf {
    let path = root()
        .join(uuid::Uuid::new_v4().to_string())
        .join(name.replace(['/', '\\', ':'], "_"));
    replace(&path, bytes);
    path
}

pub(crate) fn replace(path: &Path, bytes: Arc<[u8]>) {
    stored().insert(path.to_owned(), Stored::Bytes(bytes));
}

/// The bytes of a file in memory.
pub(crate) fn bytes(path: &Path) -> io::Result<Arc<[u8]>> {
    match stored().get(path) {
        Some(Stored::Bytes(bytes)) => Ok(Arc::clone(bytes)),
        _ => Err(not_found()),
    }
}

/// Drops a file in memory; a file on the disk stays.
pub(crate) fn forget(path: &Path) {
    stored().remove(path);
}

pub(crate) fn store_chunk(path: &Path, chunk: ChunkData) {
    stored().insert(path.to_owned(), Stored::Chunk(Arc::new(chunk)));
}

pub(crate) fn chunk(path: &Path) -> io::Result<Arc<ChunkData>> {
    match stored().get(path) {
        Some(Stored::Chunk(chunk)) => Ok(Arc::clone(chunk)),
        _ => Err(not_found()),
    }
}

pub(crate) fn exists(path: &Path) -> bool {
    if in_memory(path) {
        stored().contains_key(path)
    } else {
        path.exists()
    }
}

pub(crate) fn canonicalize(path: &Path) -> io::Result<PathBuf> {
    if !in_memory(path) {
        return path.canonicalize();
    }
    if exists(path) {
        Ok(path.to_owned())
    } else {
        Err(not_found())
    }
}

pub(crate) fn create_dir(path: &Path) {
    stored().insert(path.to_owned(), Stored::Directory);
}

/// Only what lies in memory: the engine makes no directory on a disk.
pub(crate) fn remove_dir_all(path: &Path) -> io::Result<()> {
    stored().retain(|stored, _| !stored.starts_with(path));
    Ok(())
}

pub(crate) fn read(path: &Path) -> io::Result<Vec<u8>> {
    if in_memory(path) {
        bytes(path).map(|bytes| bytes.to_vec())
    } else {
        std::fs::read(path)
    }
}

/// `std::fs::File` for the paths above. A file written in memory is there once it is dropped.
#[derive(Debug)]
pub enum File {
    Disk(std::fs::File),
    Memory(Cursor<Arc<[u8]>>),
    /// `path`: where the bytes are stored; none: `into_bytes` takes them.
    Written {
        path: Option<PathBuf>,
        out: Cursor<Vec<u8>>,
    },
}

impl File {
    pub(crate) fn open(path: impl AsRef<Path>) -> io::Result<Self> {
        let path = path.as_ref();
        if in_memory(path) {
            bytes(path).map(Self::from)
        } else {
            std::fs::File::open(path).map(Self::Disk)
        }
    }

    pub(crate) fn create(path: impl AsRef<Path>) -> io::Result<Self> {
        let path = path.as_ref();
        if in_memory(path) {
            Ok(Self::Written {
                path: Some(path.to_owned()),
                out: Cursor::default(),
            })
        } else {
            std::fs::File::create(path).map(Self::Disk)
        }
    }

    /// Bytes to write that no path names. Our own packages go through it because the ZIP
    /// writer is compiled once per type it writes to, 13 KB of the browser's download.
    pub(crate) fn buffer(capacity: usize) -> Self {
        Self::Written {
            path: None,
            out: Cursor::new(Vec::with_capacity(capacity)),
        }
    }

    /// What was written to a `buffer`.
    pub(crate) fn into_bytes(mut self) -> Vec<u8> {
        match &mut self {
            Self::Written { out, .. } => std::mem::take(out).into_inner(),
            _ => Vec::new(),
        }
    }

    pub(crate) fn create_new(path: impl AsRef<Path>) -> io::Result<Self> {
        if exists(path.as_ref()) {
            return Err(io::ErrorKind::AlreadyExists.into());
        }
        Self::create(path)
    }

    pub(crate) fn sync_all(&self) -> io::Result<()> {
        match self {
            Self::Disk(file) => file.sync_all(),
            _ => Ok(()),
        }
    }
}

impl From<Arc<[u8]>> for File {
    fn from(bytes: Arc<[u8]>) -> Self {
        Self::Memory(Cursor::new(bytes))
    }
}

impl From<std::fs::File> for File {
    fn from(file: std::fs::File) -> Self {
        Self::Disk(file)
    }
}

impl Drop for File {
    fn drop(&mut self) {
        if let Self::Written {
            path: Some(path),
            out,
        } = self
        {
            let bytes = std::mem::take(out).into_inner().into();
            stored().insert(std::mem::take(path), Stored::Bytes(bytes));
        }
    }
}

impl Read for File {
    fn read(&mut self, buffer: &mut [u8]) -> io::Result<usize> {
        match self {
            Self::Disk(file) => file.read(buffer),
            Self::Memory(bytes) => bytes.read(buffer),
            Self::Written { out, .. } => out.read(buffer),
        }
    }
}

impl Write for File {
    fn write(&mut self, buffer: &[u8]) -> io::Result<usize> {
        match self {
            Self::Disk(file) => file.write(buffer),
            Self::Memory(_) => Err(io::ErrorKind::PermissionDenied.into()),
            Self::Written { out, .. } => out.write(buffer),
        }
    }

    fn flush(&mut self) -> io::Result<()> {
        match self {
            Self::Disk(file) => file.flush(),
            _ => Ok(()),
        }
    }
}

impl Seek for File {
    fn seek(&mut self, position: SeekFrom) -> io::Result<u64> {
        match self {
            Self::Disk(file) => file.seek(position),
            Self::Memory(bytes) => bytes.seek(position),
            Self::Written { out, .. } => out.seek(position),
        }
    }
}
