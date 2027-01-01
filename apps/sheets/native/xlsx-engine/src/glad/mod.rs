// SPDX-License-Identifier: Apache-2.0
//! GladOffice's part of the engine. Upstream has no such folder, so an update cannot
//! conflict with it (UPSTREAM.md, Where a change of ours goes).
pub mod browser;
pub mod cf_extension;
pub(crate) mod chart_sheets;
pub mod convert;
pub(crate) mod convert_formula;
pub(crate) mod converted_names;
pub mod csv_import;
pub(crate) mod display_forms;
pub(crate) mod entry_scan;
pub(crate) mod gradients;
pub(crate) mod hidden_rows;
pub(crate) mod import_guard;
pub mod memory_files;
pub(crate) mod part_stream;
pub mod recalc;
pub(crate) mod saved_view;
mod session;
pub(crate) mod shared_text;
pub(crate) mod visuals;
pub(crate) mod xls_arrays;
pub(crate) mod xls_names;
pub(crate) mod xlsb_formats;

#[cfg(test)]
mod browser_tests;
#[cfg(test)]
mod csv_import_tests;
#[cfg(test)]
mod package_tests;
