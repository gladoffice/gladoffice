// SPDX-License-Identifier: Apache-2.0
// `desktop` and `mobile`, as tauri-build sets them for the shell crate: the modules keep the
// cfgs they had there (docs/spec/mobile.md, what a phone lacks).
fn main() {
    println!("cargo::rustc-check-cfg=cfg(desktop)");
    println!("cargo::rustc-check-cfg=cfg(mobile)");
    let os = std::env::var("CARGO_CFG_TARGET_OS").unwrap_or_default();
    if os == "android" || os == "ios" {
        println!("cargo::rustc-cfg=mobile");
    } else {
        println!("cargo::rustc-cfg=desktop");
    }
}
