// SPDX-License-Identifier: Apache-2.0
//! File-shaped seekable source; browser sessions only construct Memory.
use std::io::{self, Cursor, Read, Seek, SeekFrom, Write};
use std::path::Path;
use std::sync::Arc;

pub enum SourceFile {
    Native(std::fs::File),
    Memory(Cursor<Arc<[u8]>>),
}
impl SourceFile {
    pub fn open(path: impl AsRef<Path>) -> io::Result<Self> {
        std::fs::File::open(path).map(Self::Native)
    }
    pub fn create(path: impl AsRef<Path>) -> io::Result<Self> {
        std::fs::File::create(path).map(Self::Native)
    }
    pub fn memory(bytes: Arc<[u8]>) -> Self {
        Self::Memory(Cursor::new(bytes))
    }
    pub fn sync_all(&self) -> io::Result<()> {
        match self {
            Self::Native(file) => file.sync_all(),
            Self::Memory(_) => Ok(()),
        }
    }
}
impl Read for SourceFile {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        match self {
            Self::Native(file) => file.read(out),
            Self::Memory(bytes) => bytes.read(out),
        }
    }
}
impl Seek for SourceFile {
    fn seek(&mut self, pos: SeekFrom) -> io::Result<u64> {
        match self {
            Self::Native(file) => file.seek(pos),
            Self::Memory(bytes) => bytes.seek(pos),
        }
    }
}
impl Write for SourceFile {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        match self {
            Self::Native(file) => file.write(bytes),
            Self::Memory(_) => Err(io::Error::new(
                io::ErrorKind::Unsupported,
                "Source bytes are immutable",
            )),
        }
    }
    fn flush(&mut self) -> io::Result<()> {
        match self {
            Self::Native(file) => file.flush(),
            Self::Memory(_) => Ok(()),
        }
    }
}
