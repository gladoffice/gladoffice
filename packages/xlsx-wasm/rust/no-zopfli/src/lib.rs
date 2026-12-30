// SPDX-License-Identifier: Apache-2.0
//! Stands in for the zopfli crate, which calamine's `zip` features bring in and no feature of
//! ours can turn off. `zip` hands it only DEFLATE levels above 9, and the engine writes at 1
//! and at the default 6. A write that did reach it fails; it never makes a wrong archive.
use std::io::{self, ErrorKind, Write};
use std::num::NonZeroU64;

pub struct Options {
    pub iteration_count: NonZeroU64,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            iteration_count: NonZeroU64::MIN,
        }
    }
}

#[derive(Default)]
pub struct BlockType;

pub struct DeflateEncoder<W: Write>(W);

impl<W: Write> DeflateEncoder<W> {
    pub fn new(_: Options, _: BlockType, sink: W) -> Self {
        Self(sink)
    }

    pub fn get_ref(&self) -> &W {
        &self.0
    }

    pub fn get_mut(&mut self) -> &mut W {
        &mut self.0
    }

    pub fn finish(self) -> io::Result<W> {
        Err(ErrorKind::Unsupported.into())
    }
}

impl<W: Write> Write for DeflateEncoder<W> {
    fn write(&mut self, _: &[u8]) -> io::Result<usize> {
        Err(ErrorKind::Unsupported.into())
    }

    fn flush(&mut self) -> io::Result<()> {
        Err(ErrorKind::Unsupported.into())
    }
}
