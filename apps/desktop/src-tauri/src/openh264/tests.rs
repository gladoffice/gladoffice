// SPDX-License-Identifier: Apache-2.0
// the hash checks' helpers serve the Linux-only tests
#![cfg_attr(not(target_os = "linux"), allow(dead_code))]
use super::*;

/// `bz2::HELLO_BZ2`: "hello openh264\n"
const HELLO: Pin = Pin {
    arch: "test",
    file: "libopenh264-hello.so",
    packed_sha256: "b19aa9dca32c6615f32ed02b8a87ffdaad14cf293c69c9c8056839d403c9a174",
    sha256: "47d177fdbe75f848bb864158e58ac47ef0ee4edb90c9992d98e0e6dc69d5255e",
    size: 15,
};

fn temp(name: &str) -> Folder {
    let dir = std::env::temp_dir().join(format!("gladoffice-openh264-{name}-{}", std::process::id()));
    let _ = fs::remove_dir_all(&dir);
    Folder(dir)
}

fn unpacked(_: &[u8], _: usize) -> Result<Vec<u8>, String> {
    Ok(b"hello openh264\n".to_vec())
}

#[test]
fn only_linux_x86_64_and_aarch64_are_offered() {
    assert_eq!(pin_for("linux", "x86_64").unwrap().file, "libopenh264-2.7.0-linux64.8.so");
    assert_eq!(pin_for("linux", "aarch64").unwrap().file, "libopenh264-2.7.0-linux-arm64.8.so");
    for (os, arch) in [("windows", "x86_64"), ("macos", "aarch64"), ("android", "aarch64"), ("linux", "riscv64")] {
        assert_eq!(pin_for(os, arch), None, "{os} {arch}");
    }
}

#[test]
fn the_pinned_urls_are_cisco_https_and_name_the_pinned_version() {
    for pin in &PINS {
        let address = url(pin);
        assert!(address.starts_with("https://ciscobinary.openh264.org/libopenh264-2.7.0-"), "{address}");
        assert!(address.ends_with(".8.so.bz2"));
        for hash in [pin.packed_sha256, pin.sha256] {
            assert!(hash.len() == 64 && hash.bytes().all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()));
        }
    }
}

// the hash checks run where the codec is offered (Linux)
#[cfg(target_os = "linux")]
#[test]
fn a_download_is_installed_only_when_both_hashes_and_the_size_match() {
    let folder = temp("install");
    let packed = &bz2::HELLO_BZ2[..];
    assert!(folder.install(&HELLO, &packed[1..], unpacked).is_err(), "the .bz2 hash");
    assert!(folder.install(&HELLO, packed, |_, _| Ok(b"hello openh265\n".to_vec())).is_err(), "the library hash");
    assert!(folder.install(&HELLO, packed, |_, _| Ok(b"hello".to_vec())).is_err(), "the size");
    assert!(!folder.library(&HELLO).exists());
    fs::create_dir_all(&folder.0).unwrap();
    fs::write(folder.0.join("libopenh264-2.6.0-linux64.8.so"), b"old").unwrap();
    fs::write(folder.0.join("readme.txt"), b"mine").unwrap();
    let path = folder.install(&HELLO, packed, unpacked).unwrap();
    assert_eq!(fs::read(&path).unwrap(), b"hello openh264\n");
    assert_eq!(folder.verified(&HELLO).as_deref(), Some(&b"hello openh264\n"[..]));
    assert_eq!(path, folder.library(&HELLO));
    assert!(!folder.0.join("libopenh264-2.6.0-linux64.8.so").exists(), "an earlier version is deleted");
    assert!(folder.0.join("readme.txt").exists(), "only the codec's own files are deleted on install");
    assert!(folder.install(&HELLO, packed, bz2::unpack).is_ok(), "with the system's libbz2");
    folder.turn_off().unwrap();
}

#[cfg(target_os = "linux")]
#[test]
fn a_file_that_fails_a_check_is_deleted_and_never_loaded() {
    let folder = temp("tampered");
    folder.turn_on().unwrap();
    fs::write(folder.library(&HELLO), b"hello openh265\n").unwrap();
    let mut inner = Inner::default();
    let seen = status(&mut inner, &folder, Some(&HELLO), |_| panic!("loaded a file that failed its check"));
    assert_eq!((seen.on, seen.ready, seen.error), (true, false, None));
    assert!(!folder.library(&HELLO).exists());
    // a good file loads, and a library of another version is refused
    folder.install(&HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
    let seen = status(&mut inner, &folder, Some(&HELLO), |_| Ok(ffi::fake::plain()));
    assert!(seen.ready && seen.error.is_none());
    let mut other = Inner::default();
    let seen = status(&mut other, &folder, Some(&HELLO), |_| {
        let mut api = ffi::fake::plain();
        api.version = [2, 6, 0];
        Ok(api)
    });
    assert!(!seen.ready);
    assert_eq!(seen.error.as_deref(), Some("The library is not OpenH264 2.7.0."));
    folder.turn_off().unwrap();
}

#[cfg(target_os = "linux")]
#[test]
fn turning_it_off_deletes_the_folder_and_turning_it_on_again_downloads_again() {
    let folder = temp("toggle");
    let mut inner = Inner::default();
    let off = status(&mut inner, &folder, Some(&HELLO), |_| unreachable!());
    assert_eq!((off.available, off.on, off.ready), (true, false, false));
    folder.turn_on().unwrap();
    folder.install(&HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
    assert!(status(&mut inner, &folder, Some(&HELLO), |_| Ok(ffi::fake::plain())).ready);
    folder.turn_off().unwrap();
    assert!(!folder.0.exists());
    let mut fresh = Inner::default();
    assert!(!status(&mut fresh, &folder, Some(&HELLO), |_| unreachable!()).on);
    // on again: the mark is back, the library is not, so the app downloads it again
    folder.turn_on().unwrap();
    assert_eq!(folder.verified(&HELLO), None);
    let again = status(&mut fresh, &folder, Some(&HELLO), |_| unreachable!());
    assert_eq!((again.on, again.ready), (true, false));
    assert!(!status(&mut fresh, &folder, None, |_| unreachable!()).available);
    folder.turn_off().unwrap();
}

#[test]
fn the_licence_link_opens_only_the_sites_licences_page() {
    assert_eq!(licence_url("licenses").unwrap(), "https://gladoffice.com/licenses#openh264");
    assert_eq!(licence_url("zh/licenses").unwrap(), "https://gladoffice.com/zh/licenses#openh264");
    assert_eq!(licence_url("zh-TW/licenses").unwrap(), "https://gladoffice.com/zh-TW/licenses#openh264");
    for bad in ["privacy", "../licenses", "x/y/licenses", "https://evil.example/licenses", "ZH/licenses", "zh/licenses?a"] {
        assert!(licence_url(bad).is_err(), "{bad}");
    }
}

#[cfg(target_os = "linux")]
#[test]
fn the_library_is_loaded_from_the_bytes_that_passed_the_check() {
    let folder = temp("bytes");
    folder.turn_on().unwrap();
    folder.install(&HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
    let mut inner = Inner::default();
    let seen = status(&mut inner, &folder, Some(&HELLO), |bytes| {
        assert_eq!(bytes, b"hello openh264\n", "the checked bytes, not a path to reopen");
        Ok(ffi::fake::plain())
    });
    assert!(seen.ready);
    folder.turn_off().unwrap();
}

#[cfg(target_os = "linux")]
#[test]
fn a_file_far_larger_than_the_pin_is_refused_without_reading_it() {
    let folder = temp("large");
    folder.turn_on().unwrap();
    // sparse: 8 GiB on paper, nothing on disk
    fs::File::create(folder.library(&HELLO)).unwrap().set_len(8 << 30).unwrap();
    let started = std::time::Instant::now();
    assert_eq!(folder.verified(&HELLO), None);
    assert!(started.elapsed() < Duration::from_secs(2), "read before its size was checked");
    assert!(!folder.library(&HELLO).exists());
    folder.turn_off().unwrap();
}

#[cfg(target_os = "linux")]
#[test]
fn turning_it_off_during_a_download_wins() {
    let folder = temp("race");
    folder.turn_on().unwrap();
    let mut inner = Inner::default();
    // the download started, then the user turned it off
    let started = inner.generation;
    switch_off(&mut inner, &folder).unwrap();
    finish_download(&mut inner, started, &folder, &HELLO, Ok(Some(bz2::HELLO_BZ2.to_vec())), unpacked);
    assert!(!folder.0.exists(), "a late download does not bring it back");
    let seen = status(&mut inner, &folder, Some(&HELLO), |_| unreachable!());
    assert_eq!((seen.on, seen.ready), (false, false));
    // a download that is still current installs
    folder.turn_on().unwrap();
    let now = inner.generation;
    finish_download(&mut inner, now, &folder, &HELLO, Ok(Some(bz2::HELLO_BZ2.to_vec())), unpacked);
    assert!(folder.verified(&HELLO).is_some());
    folder.turn_off().unwrap();
}

#[cfg(target_os = "linux")]
#[test]
fn an_older_failure_never_overrides_a_newer_success() {
    let folder = temp("order");
    folder.turn_on().unwrap();
    let mut inner = Inner::default();
    let started = inner.generation;
    // two downloads at once (Settings and an export): the second one succeeds first
    finish_download(&mut inner, started, &folder, &HELLO, Ok(Some(bz2::HELLO_BZ2.to_vec())), unpacked);
    finish_download(&mut inner, started, &folder, &HELLO, Err("offline".into()), unpacked);
    let seen = status(&mut inner, &folder, Some(&HELLO), |_| Ok(ffi::fake::plain()));
    assert_eq!((seen.ready, seen.error), (true, None));
    assert_eq!(folder.failure(), None);
    // a failure, then a success: the success wins and forgets the failure
    let other = temp("order2");
    other.turn_on().unwrap();
    let mut fresh = Inner::default();
    finish_download(&mut fresh, 0, &other, &HELLO, Err("offline".into()), unpacked);
    assert_eq!(other.failure().as_deref(), Some("offline"));
    finish_download(&mut fresh, 0, &other, &HELLO, Ok(Some(bz2::HELLO_BZ2.to_vec())), unpacked);
    assert_eq!((fresh.error.clone(), other.failure()), (None, None));
    folder.turn_off().unwrap();
    other.turn_off().unwrap();
}

#[test]
fn an_empty_answer_from_cisco_is_a_failure() {
    assert!(answered(Vec::new()).is_err());
    assert_eq!(answered(vec![1, 2]).unwrap(), [1, 2]);
}

#[cfg(target_os = "linux")]
#[test]
fn the_exports_refresh_never_gives_consent() {
    let folder = temp("refresh");
    let inner = Inner::default();
    // off (or just cleared): nothing to refresh, and the mark is not made
    assert_eq!(refresh_from(&inner, &folder), None);
    assert!(!folder.0.exists());
    // on, the file missing (an update pinned a new one): it may download
    folder.turn_on().unwrap();
    assert_eq!(refresh_from(&inner, &folder), Some(inner.generation));
    // a failure stands until the user tries again
    folder.fail("offline");
    assert_eq!(refresh_from(&Inner::default(), &folder), None);
    folder.turn_off().unwrap();
}

#[cfg(target_os = "linux")]
#[test]
fn the_status_read_changes_nothing() {
    let folder = temp("peek");
    folder.turn_on().unwrap();
    fs::write(folder.library(&HELLO), b"hello openh265\n").unwrap();
    let mut inner = Inner::default();
    let seen = peek(&inner, &folder, Some(&HELLO));
    assert_eq!((seen.on, seen.ready, seen.error), (true, false, None));
    // nothing deleted, nothing loaded, no note written
    assert_eq!(fs::read(folder.library(&HELLO)).unwrap(), b"hello openh265\n");
    assert!(inner.api.is_none() && inner.error.is_none());
    assert_eq!(folder.failure(), None);
    // a failure on disk or in memory is shown as it is
    folder.fail("offline");
    assert_eq!(peek(&inner, &folder, Some(&HELLO)).error.as_deref(), Some("offline"));
    inner.error = Some("no memfd".into());
    assert_eq!(peek(&inner, &folder, Some(&HELLO)).error.as_deref(), Some("no memfd"));
    folder.turn_off().unwrap();
}

#[cfg(target_os = "linux")]
#[test]
fn an_install_writes_only_where_the_consent_is() {
    let folder = temp("noconsent");
    fs::create_dir_all(&folder.0).unwrap();
    // a folder without the mark (restored or replaced since the download started)
    let mut inner = Inner::default();
    finish_download(&mut inner, 0, &folder, &HELLO, Ok(Some(bz2::HELLO_BZ2.to_vec())), unpacked);
    assert!(fs::symlink_metadata(folder.library(&HELLO)).is_err());
    assert_eq!(inner.error, None);
    let _ = fs::remove_dir_all(&folder.0);
}

#[cfg(target_os = "linux")]
#[test]
fn a_failure_the_note_cannot_keep_still_stops_automatic_retries_in_this_run() {
    use std::os::unix::fs::PermissionsExt;
    if unsafe { libc::geteuid() } == 0 {
        return;
    }
    let folder = temp("nonote");
    folder.turn_on().unwrap();
    // a full disk, as far as the note goes: nothing can be written in the folder
    fs::set_permissions(&folder.0, fs::Permissions::from_mode(0o500)).unwrap();
    let mut inner = Inner::default();
    finish_download(&mut inner, 0, &folder, &HELLO, Err("offline".into()), unpacked);
    let note = folder.failure();
    let refresh = refresh_from(&inner, &folder);
    let seen = peek(&inner, &folder, Some(&HELLO));
    fs::set_permissions(&folder.0, fs::Permissions::from_mode(0o700)).unwrap();
    assert_eq!(note, None, "the note could not be written");
    assert_eq!(refresh, None, "so the failure in memory keeps the export's refresh away");
    assert_eq!(seen.error.as_deref(), Some("offline"));
    folder.turn_off().unwrap();
}

#[cfg(target_os = "linux")]
#[test]
fn clear_app_data_reports_files_it_could_not_delete() {
    use std::os::unix::fs::PermissionsExt;
    // root may delete in a read-only folder: nothing to show there
    if unsafe { libc::geteuid() } == 0 {
        return;
    }
    let folder = temp("stuck");
    folder.turn_on().unwrap();
    fs::set_permissions(&folder.0, fs::Permissions::from_mode(0o500)).unwrap();
    let mut inner = Inner::default();
    let result = switch_off(&mut inner, &folder);
    fs::set_permissions(&folder.0, fs::Permissions::from_mode(0o700)).unwrap();
    assert!(result.is_err(), "the consent could not be deleted, and that is said");
    folder.turn_off().unwrap();
}

#[cfg(target_os = "linux")]
#[test]
fn a_library_that_fails_to_load_is_remembered_across_a_restart() {
    let folder = temp("load");
    folder.turn_on().unwrap();
    folder.install(&HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
    let seen = status(&mut Inner::default(), &folder, Some(&HELLO), |_| Err("no memfd".into()));
    assert_eq!(seen.error.as_deref(), Some("no memfd"));
    // the app starts again: the reason stands and nothing is loaded by itself
    let again = status(&mut Inner::default(), &folder, Some(&HELLO), |_| unreachable!());
    assert_eq!((again.ready, again.error.as_deref()), (false, Some("no memfd")));
    folder.turn_off().unwrap();
}

#[cfg(target_os = "linux")]
#[test]
fn clear_app_data_turns_it_off_and_deletes_the_codec() {
    let folder = temp("clear");
    folder.turn_on().unwrap();
    folder.install(&HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
    let mut inner = Inner::default();
    assert!(status(&mut inner, &folder, Some(&HELLO), |_| Ok(ffi::fake::plain())).ready);
    start_session(&mut inner, &folder, &HELLO, settings(), |_| unreachable!(), Instant::now()).unwrap();
    // what Updates and storage › Clear app data runs (storage.rs)
    switch_off(&mut inner, &folder).unwrap();
    assert!(!folder.0.exists());
    assert!(inner.api.is_none() && inner.session.is_none());
    let seen = status(&mut inner, &folder, Some(&HELLO), |_| unreachable!());
    assert_eq!((seen.on, seen.ready), (false, false));
}

fn settings() -> Settings {
    Settings { width: 4, height: 2, fps: 30.0, bitrate: 2_000_000 }
}

#[cfg(target_os = "linux")]
#[test]
fn a_second_export_is_refused_while_the_first_one_encodes() {
    let folder = temp("sessions");
    folder.turn_on().unwrap();
    folder.install(&HELLO, &bz2::HELLO_BZ2, unpacked).unwrap();
    let mut inner = Inner::default();
    let load = |_: &[u8]| Ok::<_, String>(ffi::fake::plain());
    let now = Instant::now();
    let first = start_session(&mut inner, &folder, &HELLO, settings(), load, now).unwrap();
    let busy = start_session(&mut inner, &folder, &HELLO, settings(), load, now + Duration::from_secs(5));
    assert_eq!(busy.unwrap_err(), BUSY);
    assert_eq!(inner.session.as_ref().map(|s| s.0), Some(first), "the first export keeps its encoder");
    // a session nobody has used for a while (its page went away) gives way
    let later = start_session(&mut inner, &folder, &HELLO, settings(), load, now + IDLE + Duration::from_secs(1));
    assert!(later.is_ok_and(|id| id != first));
    folder.turn_off().unwrap();
}

#[cfg(target_os = "linux")]
#[test]
fn a_failed_download_is_remembered_and_not_retried_by_itself_after_a_restart() {
    let folder = temp("failed");
    folder.turn_on().unwrap();
    folder.fail("Cisco's download site could not be reached.");
    // the app starts again: nothing in memory, the reason on disk
    let mut inner = Inner::default();
    let seen = status(&mut inner, &folder, Some(&HELLO), |_| unreachable!());
    assert_eq!((seen.on, seen.ready), (true, false));
    assert_eq!(seen.error.as_deref(), Some("Cisco's download site could not be reached."));
    // Try again (the switch's own action) forgets it
    folder.turn_on().unwrap();
    let mut fresh = Inner::default();
    assert_eq!(status(&mut fresh, &folder, Some(&HELLO), |_| unreachable!()).error, None);
    folder.turn_off().unwrap();
}

#[cfg(target_os = "linux")]
#[test]
fn a_second_download_keeps_a_verified_library_as_it_is() {
    use std::os::unix::fs::PermissionsExt;
    let folder = temp("second");
    folder.turn_on().unwrap();
    assert_eq!(folder.install_with_consent(&HELLO, &bz2::HELLO_BZ2, unpacked), Ok(true));
    // read-only, so a rewrite would fail
    fs::set_permissions(folder.library(&HELLO), fs::Permissions::from_mode(0o444)).unwrap();
    assert_eq!(folder.install_with_consent(&HELLO, &bz2::HELLO_BZ2, unpacked), Ok(true));
    folder.turn_off().unwrap();
}

#[cfg(target_os = "linux")]
#[test]
fn an_empty_failure_note_is_no_failure() {
    let folder = temp("empty-note");
    folder.turn_on().unwrap();
    fs::write(folder.note(), b"").unwrap();
    assert_eq!(folder.failure(), None);
    assert_eq!(refresh_from(&Inner::default(), &folder), Some(0));
    folder.turn_off().unwrap();
}
