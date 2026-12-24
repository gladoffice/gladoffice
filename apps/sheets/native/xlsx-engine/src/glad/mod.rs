// SPDX-License-Identifier: Apache-2.0
//! GladOffice's part of the engine. Upstream has no such folder, so an update cannot
//! conflict with it (UPSTREAM.md, Where a change of ours goes).
pub mod browser;
pub(crate) mod convert_formula;
pub mod csv_import;
pub(crate) mod import_guard;
pub(crate) mod part_stream;
pub(crate) mod source_file;
pub(crate) mod xls_arrays;

#[cfg(test)]
mod browser_tests;
#[cfg(test)]
mod csv_import_tests;
