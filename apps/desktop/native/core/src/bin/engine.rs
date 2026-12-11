// SPDX-License-Identifier: Apache-2.0
// The spreadsheet engine's process (docs/spec/native-compute.md, Sheets): started by the
// addon for each page client, it speaks the engine's frames over stdin and stdout.
use gladoffice_desktop_core::native::sheets_process::{protocol_output, serve};

fn main() {
    let served = protocol_output().and_then(|output| serve(std::io::stdin().lock(), output));
    if let Err(error) = served {
        eprintln!("spreadsheet engine: {error}");
        std::process::exit(1);
    }
}
