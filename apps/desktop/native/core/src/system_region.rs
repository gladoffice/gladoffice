// SPDX-License-Identifier: Apache-2.0
//! The operating system's regional format, for Settings › Region's default
//! (docs/spec/shell.md). The webview's languages follow the display language, which
//! may differ (English Windows with German formats).

#[tauri::command]
pub fn system_region() -> Option<String> {
    os_locale().filter(|locale| !locale.is_empty())
}

#[cfg(windows)]
fn os_locale() -> Option<String> {
    // LOCALE_NAME_MAX_LENGTH
    let mut name = [0u16; 85];
    let len = unsafe { windows::Win32::Globalization::GetUserDefaultLocaleName(&mut name) };
    (len > 1).then(|| String::from_utf16_lossy(&name[..len as usize - 1]))
}

#[cfg(any(target_os = "macos", target_os = "ios"))]
fn os_locale() -> Option<String> {
    use std::ffi::{c_char, c_void, CStr};
    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFLocaleCopyCurrent() -> *const c_void;
        fn CFLocaleGetIdentifier(locale: *const c_void) -> *const c_void;
        fn CFStringGetCString(text: *const c_void, buf: *mut c_char, size: isize, encoding: u32) -> u8;
        fn CFRelease(object: *const c_void);
    }
    const UTF8: u32 = 0x0800_0100;
    let mut buf = [0 as c_char; 64];
    unsafe {
        let locale = CFLocaleCopyCurrent();
        if locale.is_null() {
            return None;
        }
        // the identifier belongs to the locale (the Get rule), read before it is released
        let read = CFStringGetCString(CFLocaleGetIdentifier(locale), buf.as_mut_ptr(), buf.len() as isize, UTF8);
        CFRelease(locale);
        (read != 0).then(|| CStr::from_ptr(buf.as_ptr()).to_string_lossy().into_owned())
    }
}

// POSIX order: LC_ALL overrides the formats' own variable, LANG is the fallback; the page
// reads `de_DE.UTF-8` and finds no region in `C` or `POSIX`
#[cfg(not(any(windows, target_os = "macos", target_os = "ios")))]
fn os_locale() -> Option<String> {
    ["LC_ALL", "LC_TIME", "LANG"]
        .iter()
        .filter_map(|name| std::env::var(name).ok())
        .find(|value| !value.is_empty())
}
