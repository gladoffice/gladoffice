// SPDX-License-Identifier: Apache-2.0
//! Unpacking Cisco's `.bz2` with the system's libbz2, loaded at run time like the codec
//! (docs/spec/desktop.md, OpenH264 from Cisco): every Linux desktop has it (Debian and
//! Ubuntu name it `libbz2.so.1.0`, Fedora and Arch `libbz2.so.1`). Only bytes whose hash
//! matched the pin reach it.

/// `packed` unpacked; it must come out exactly `size` bytes long.
#[cfg(unix)]
pub fn unpack(packed: &[u8], size: usize) -> Result<Vec<u8>, String> {
    use super::ffi::Library;
    use std::ffi::{c_char, c_int, c_uint};
    type BuffToBuffDecompress =
        unsafe extern "C" fn(*mut c_char, *mut c_uint, *mut c_char, c_uint, c_int, c_int) -> c_int;
    const BZ_OK: c_int = 0;
    let library = Library::open_name(c"libbz2.so.1.0")
        .or_else(|_| Library::open_name(c"libbz2.so.1"))
        .map_err(|_| "The system's bzip2 library (libbz2) is missing.".to_string())?;
    // SAFETY: libbz2's exported function with this signature
    let decompress: BuffToBuffDecompress =
        unsafe { std::mem::transmute(library.symbol(c"BZ2_bzBuffToBuffDecompress")?) };
    // one byte of room tells a longer result from an exact one
    let mut out = vec![0u8; size + 1];
    let mut written = out.len() as c_uint;
    let input_len = c_uint::try_from(packed.len()).map_err(|_| "The download is too large.")?;
    // SAFETY: both buffers are as long as the lengths given; libbz2 only reads `packed`
    let result = unsafe {
        decompress(out.as_mut_ptr() as *mut c_char, &mut written, packed.as_ptr() as *mut c_char, input_len, 0, 0)
    };
    if result != BZ_OK || written as usize != size {
        return Err("The download could not be unpacked.".into());
    }
    out.truncate(size);
    Ok(out)
}

#[cfg(not(unix))]
pub fn unpack(_: &[u8], _: usize) -> Result<Vec<u8>, String> {
    Err("OpenH264 is not offered on this system.".into())
}

/// `printf 'hello openh264\n' | bzip2`: SHA-256 `b19aa9dc…`, unpacked 15 bytes, SHA-256 `47d177fd…`
#[cfg(all(test, target_os = "linux"))]
pub const HELLO_BZ2: [u8; 56] = [
    0x42, 0x5a, 0x68, 0x39, 0x31, 0x41, 0x59, 0x26, 0x53, 0x59, 0x61, 0xa8, 0x18, 0xe8, 0x00, 0x00, 0x04, 0x59, 0x80, 0x00,
    0x10, 0x40, 0x00, 0x15, 0x00, 0x02, 0x45, 0xc0, 0x00, 0x20, 0x00, 0x22, 0x00, 0x69, 0x90, 0x80, 0x69, 0xa6, 0x8a, 0x23,
    0x76, 0x52, 0x05, 0x44, 0x23, 0xe2, 0xee, 0x48, 0xa7, 0x0a, 0x12, 0x0c, 0x35, 0x03, 0x1d, 0x00,
];

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::{unpack, HELLO_BZ2};

    #[test]
    fn unpacks_with_the_system_libbz2_to_exactly_the_pinned_size() {
        let packed = &HELLO_BZ2[..];
        assert_eq!(unpack(packed, 15).unwrap(), b"hello openh264\n");
        assert!(unpack(packed, 14).is_err(), "longer than pinned");
        assert!(unpack(packed, 16).is_err(), "shorter than pinned");
        assert!(unpack(&packed[..30], 15).is_err(), "cut short");
    }
}
