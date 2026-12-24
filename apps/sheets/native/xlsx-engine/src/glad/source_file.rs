// SPDX-License-Identifier: Apache-2.0
//! The seekable source every reader takes: one shared copy of the workbook bytes.
use std::io::Cursor;
use std::sync::Arc;

pub type SourceFile = Cursor<Arc<[u8]>>;
