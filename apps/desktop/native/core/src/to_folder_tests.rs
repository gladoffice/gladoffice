// SPDX-License-Identifier: Apache-2.0
use std::collections::BTreeMap;
use std::os::unix::fs::PermissionsExt;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::PathBuf;

use super::*;

const ZIP: &[u8] = b"the package as one file";

struct Scratch(PathBuf);

impl Scratch {
    fn new() -> Self {
        static MADE: AtomicU64 = AtomicU64::new(0);
        let number = MADE.fetch_add(1, Ordering::Relaxed);
        let path = std::env::temp_dir().join(format!("gladoffice-to-folder-{}-{number}", std::process::id()));
        std::fs::create_dir(&path).unwrap();
        let path = path.canonicalize().unwrap();
        std::fs::write(path.join("report.gladdoc"), ZIP).unwrap();
        Self(path)
    }

    fn document(&self) -> PathBuf {
        self.0.join("report.gladdoc")
    }

    fn convert(&self, step: Step) -> io::Result<bool> {
        convert(&Folder::open(&self.0).unwrap(), OsStr::new("report.gladdoc"), ZIP, &files(), step)
    }

    fn names(&self) -> Vec<String> {
        let mut names: Vec<_> =
            std::fs::read_dir(&self.0).unwrap().map(|entry| entry.unwrap().file_name().into_string().unwrap()).collect();
        names.sort();
        names
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn files() -> Files {
    [("mimetype", "gladdoc"), ("text/document.gdt", "words"), ("text/parts/a.gdt", "more"), ("media/a.png", "picture")]
        .map(|(name, bytes)| (name.to_owned(), bytes.as_bytes().to_vec()))
        .to_vec()
}

fn tree(root: &Path) -> BTreeMap<String, Vec<u8>> {
    let mut found = BTreeMap::new();
    let mut folders = vec![root.to_path_buf()];
    while let Some(folder) = folders.pop() {
        for entry in std::fs::read_dir(folder).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                folders.push(path);
            } else {
                let name = path.strip_prefix(root).unwrap().to_str().unwrap().to_owned();
                found.insert(name, std::fs::read(path).unwrap());
            }
        }
    }
    found
}

/// The document whole: true as its folder, false as its file.
fn whole(document: &Path) -> bool {
    if document.is_dir() {
        assert_eq!(tree(document), files().into_iter().collect());
        return true;
    }
    assert_eq!(std::fs::read(document).unwrap(), ZIP);
    false
}

#[test]
fn a_file_becomes_its_folder_and_nothing_else_is_left() {
    let scratch = Scratch::new();
    assert!(scratch.convert(&mut |_| Ok(())).unwrap());
    assert!(whole(&scratch.document()));
    assert_eq!(scratch.names(), ["report.gladdoc"]);
}

/// Runs the conversion once for each of its steps, `stop` at that one; the steps it has.
fn at_every_step(stop: impl Fn() -> io::Result<()>, after: impl Fn(&Scratch, &str)) -> Vec<String> {
    let mut steps = Vec::new();
    loop {
        let scratch = Scratch::new();
        let (mut seen, mut last) = (0, None);
        let run = catch_unwind(AssertUnwindSafe(|| {
            scratch.convert(&mut |step| {
                seen += 1;
                if seen <= steps.len() {
                    return Ok(());
                }
                last = Some(step.to_owned());
                stop()
            })
        }));
        let Some(step) = last else {
            assert!(run.unwrap().unwrap());
            return steps;
        };
        after(&scratch, &step);
        steps.push(step);
    }
}

#[test]
fn a_full_disk_at_any_step_leaves_the_file_or_the_folder_whole_and_nothing_half_made() {
    let steps = at_every_step(
        || Err(io::Error::from_raw_os_error(libc::ENOSPC)),
        |scratch, step| {
            let folder = whole(&scratch.document());
            assert_eq!(folder, ["sync swap", "remove"].contains(&step), "{step}");
            // only the old file may stay, and only once the folder has its place
            let rest: Vec<_> = scratch.names().into_iter().filter(|name| name != "report.gladdoc").collect();
            assert_eq!(rest.len(), usize::from(folder), "{step}: {rest:?}");
            for name in rest {
                assert_eq!(std::fs::read(scratch.0.join(name)).unwrap(), ZIP);
            }
        },
    );
    assert!(steps.len() > 20, "{steps:?}");
}

#[test]
fn a_computer_switched_off_at_any_step_has_the_file_or_the_folder_whole() {
    let hook = std::panic::take_hook();
    std::panic::set_hook(Box::new(|_| {}));
    let steps = at_every_step(
        || panic!("switched off"),
        |scratch, step| {
            assert_eq!(whole(&scratch.document()), ["check", "sync swap", "remove"].contains(&step), "{step}");
        },
    );
    std::panic::set_hook(hook);
    // the folder is on the disk, file by file, before it takes the document's name
    let swap = steps.iter().position(|step| step == "swap").unwrap();
    let count = |name: &str| steps[..swap].iter().filter(|step| *step == name).count();
    assert_eq!((count("sync file"), count("sync folder"), count("sync parent")), (4, 4, 1), "{steps:?}");
}

#[test]
fn what_another_program_writes_meanwhile_stays_the_document() {
    for at in ["create", "swap"] {
        let scratch = Scratch::new();
        let document = scratch.document();
        let result = scratch.convert(&mut |step| {
            if step == at {
                // as programs save: a new file renamed into place
                std::fs::write(scratch.0.join("theirs"), b"theirs")?;
                std::fs::rename(scratch.0.join("theirs"), &document)?;
            }
            Ok(())
        });
        assert!(result.is_err());
        assert_eq!(std::fs::read(&document).unwrap(), b"theirs");
        assert_eq!(scratch.names(), ["report.gladdoc"]);
    }
}

#[test]
fn a_file_that_is_not_what_was_saved_is_left() {
    let scratch = Scratch::new();
    std::fs::write(scratch.document(), b"edited since").unwrap();
    assert!(scratch.convert(&mut |_| Ok(())).is_err());
    assert_eq!(std::fs::read(scratch.document()).unwrap(), b"edited since");
    assert_eq!(scratch.names(), ["report.gladdoc"]);
}

#[test]
fn a_name_that_leads_out_of_the_folder_or_is_hidden_is_refused() {
    for name in ["../out", "/out", "a/../../out", ".git/config", "a/.hidden", "a\\b"] {
        let scratch = Scratch::new();
        let dir = Folder::open(&scratch.0).unwrap();
        let files = vec![("mimetype".to_owned(), b"x".to_vec()), (name.to_owned(), b"x".to_vec())];
        assert!(convert(&dir, OsStr::new("report.gladdoc"), ZIP, &files, &mut |_| Ok(())).is_err(), "{name}");
        assert_eq!(scratch.names(), ["report.gladdoc"], "{name}");
        whole(&scratch.document());
    }
}

#[test]
fn a_private_file_becomes_a_private_folder() {
    for (file, folder) in [(0o600, 0o700), (0o644, 0o755), (0o640, 0o750)] {
        let scratch = Scratch::new();
        std::fs::set_permissions(scratch.document(), std::fs::Permissions::from_mode(file)).unwrap();
        assert!(scratch.convert(&mut |_| Ok(())).unwrap());
        let mode = |path: PathBuf| std::fs::metadata(path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode(scratch.document()), folder);
        assert_eq!(mode(scratch.document().join("text")), folder);
        assert_eq!(mode(scratch.document().join("mimetype")), file);
    }
}

#[cfg(target_os = "linux")]
#[test]
fn a_folder_gets_no_acl_from_the_folder_around_it() {
    use std::os::fd::AsRawFd;
    let scratch = Scratch::new();
    std::fs::set_permissions(scratch.document(), std::fs::Permissions::from_mode(0o640)).unwrap();
    // the kernel's form: version 2, then tag, permission and id; user 12345 may read and look in
    let mut acl = 2u32.to_le_bytes().to_vec();
    for (tag, permission, id) in [(1u16, 7u16, u32::MAX), (2, 5, 12345), (4, 5, u32::MAX), (0x10, 5, u32::MAX), (0x20, 0, u32::MAX)] {
        acl.extend(tag.to_le_bytes());
        acl.extend(permission.to_le_bytes());
        acl.extend(id.to_le_bytes());
    }
    let around = std::fs::File::open(&scratch.0).unwrap();
    // SAFETY: a NUL-terminated name and a value of the length given
    let set = unsafe {
        libc::fsetxattr(around.as_raw_fd(), c"system.posix_acl_default".as_ptr(), acl.as_ptr().cast(), acl.len(), 0)
    };
    if set != 0 {
        return; // a file system without ACLs
    }
    assert!(scratch.convert(&mut |_| Ok(())).unwrap());
    for name in ["", "mimetype", "text", "text/document.gdt"] {
        let entry = std::fs::File::open(scratch.document().join(name)).unwrap();
        // SAFETY: an open descriptor and a NUL-terminated name; a size of 0 writes nothing
        let size = unsafe {
            libc::fgetxattr(entry.as_raw_fd(), c"system.posix_acl_access".as_ptr(), std::ptr::null_mut(), 0)
        };
        assert!(size < 0, "{name} has an ACL");
    }
}

#[test]
fn a_granted_file_is_a_granted_folder_afterwards() {
    let scratch = Scratch::new();
    let grants = Grants::default();
    let path = scratch.document().to_str().unwrap().to_owned();
    let mut body = Vec::new();
    for (name, bytes) in [(String::new(), ZIP.to_vec())].into_iter().chain(files()) {
        body.extend((name.len() as u32).to_le_bytes());
        body.extend(name.as_bytes());
        body.extend((bytes.len() as u32).to_le_bytes());
        body.extend(bytes);
    }
    assert!(file_to_folder(&grants, path.clone(), &body).is_err(), "not granted");
    grants.grant(std::slice::from_ref(&path));
    assert!(file_to_folder(&grants, path.clone(), &body).unwrap());
    assert!(whole(&scratch.document()));
    assert!(grants.check_folder(&path).is_ok());
}
