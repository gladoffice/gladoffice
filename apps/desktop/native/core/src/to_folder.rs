// SPDX-License-Identifier: Apache-2.0
//! A package's ZIP file turned into its folder under the same name (docs/spec/git-folder.md,
//! From a file to its folder). The folder is made whole beside the file, then the two change
//! places in one step of the file system, so the name always leads to one of them, whole.
use std::ffi::{OsStr, OsString};
use std::io::{self, Read, Write};
use std::path::{Component, Path};
use std::sync::atomic::{AtomicU64, Ordering};

use crate::folder::{Folder, Kind, Stat};
use crate::git_folder::{unframe, Files};
use crate::Grants;

static NEXT: AtomicU64 = AtomicU64::new(0);

/// What a test fails or stops at (`Err`, or a panic for a computer switched off).
type Step<'a> = &'a mut dyn FnMut(&str) -> io::Result<()>;

/// The granted file becomes the folder of `body`'s files, framed as `git_commit`'s are; the entry
/// `''` is what the file must still hold. False, with the file as it was, where the file system
/// has no such step.
pub fn file_to_folder(grants: &Grants, path: String, body: &[u8]) -> Result<bool, String> {
    let failed = |error: io::Error| format!("Cannot keep {path} as a folder: {error}");
    let resolved = grants.check(&path)?;
    if std::fs::symlink_metadata(&path).map_err(failed)?.is_symlink() {
        return Ok(false);
    }
    let mut files = unframe(body)?;
    let at = files.iter().position(|(name, _)| name.is_empty()).ok_or("The file's own bytes are missing.")?;
    let expected = files.swap_remove(at).1;
    let (dir, name) = crate::package_folders::open_parent(&resolved).map_err(failed)?;
    let done = convert(&dir, name, &expected, &files, &mut |_| Ok(())).map_err(failed)?;
    if done {
        grants.grant_folder(&path);
    }
    Ok(done)
}

fn invalid(what: &str) -> io::Error {
    io::Error::new(io::ErrorKind::InvalidInput, what.to_owned())
}

/// A file's folders and its own name; only plain, visible names stay inside the folder.
fn parts(name: &str) -> io::Result<Vec<&OsStr>> {
    let plain = |part| match part {
        Component::Normal(part) if !part.as_encoded_bytes().starts_with(b".") => Ok(part),
        _ => Err(invalid(name)),
    };
    let parts: Vec<_> = Path::new(name).components().map(plain).collect::<io::Result<_>>()?;
    if parts.is_empty() || name.contains(['\\', '\0']) {
        return Err(invalid(name));
    }
    Ok(parts)
}

fn convert(dir: &Folder, name: &OsStr, expected: &[u8], files: &Files, step: Step) -> io::Result<bool> {
    if files.is_empty() {
        return Err(invalid("no files"));
    }
    let replaced = dir.stat(name, false)?;
    if !holds(dir, name, expected)? {
        return Err(changed());
    }
    dir.check_writable(name)?;
    let staged = loop {
        let number = NEXT.fetch_add(1, Ordering::Relaxed);
        let staged = OsString::from(format!(".gladoffice-folder-{}-{number}", std::process::id()));
        match dir.make_dir(&staged) {
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            made => made?,
        }
        break staged;
    };
    let done = fill(dir, &staged, name, &replaced, files, step).and_then(|()| swap(dir, &staged, name, expected, step));
    // a file there is the document's earlier or another program's own: never removed here
    if !matches!(done, Ok(true)) && dir.stat(&staged, false).is_ok_and(|stat| stat.kind == Kind::Folder) {
        let _ = remove_tree(dir, &staged);
    }
    done
}

/// Every file and folder of it is on the disk before this returns.
fn fill(dir: &Folder, staged: &OsStr, name: &OsStr, replaced: &Stat, files: &Files, step: Step) -> io::Result<()> {
    let root = dir.folder(staged)?;
    // its mask would be the group bits set below
    #[cfg(target_os = "linux")]
    root.remove_acls()?;
    let mode = shared_mode(dir, name, replaced, dir.stat(staged, false)?.gid);
    let mut folders = vec![staged.to_owned()];
    for (path, bytes) in files {
        let parts = parts(path)?;
        let (file, above) = parts.split_last().ok_or_else(|| invalid(path))?;
        let mut at = root.folder(OsStr::new("."))?;
        let mut made = staged.to_owned();
        for part in above {
            made.push("/");
            made.push(part);
            if !folders.contains(&made) {
                step("folder")?;
                at.make_dir(part)?;
                folders.push(made.clone());
            }
            at = at.folder(part)?;
        }
        step("create")?;
        let mut written = at.create_new(file, 0o600)?;
        step("write")?;
        written.write_all(bytes)?;
        written.set_permissions(std::os::unix::fs::PermissionsExt::from_mode(mode))?;
        step("sync file")?;
        written.sync_all()?;
    }
    // the deepest first: a folder on the disk holds only what is there already
    for folder in folders.iter().rev() {
        let mut at = dir.folder(OsStr::new("."))?;
        for part in Path::new(folder).iter() {
            at = at.folder(part)?;
        }
        // who may read a file may look into its folder
        at.set_mode(mode | 0o100 | (mode & 0o044) >> 2)?;
        step("sync folder")?;
        at.sync()?;
    }
    Ok(())
}

/// The file's own permissions, the group's only where they mean the same people as before: the new
/// folder has the same group and the file no ACL, whose mask they would be.
fn shared_mode(dir: &Folder, name: &OsStr, replaced: &Stat, group: u32) -> u32 {
    let mode = replaced.mode & 0o666 | 0o600;
    if group == replaced.gid && !crate::atomic_save_unix::may_have_acl(dir, name) {
        return mode;
    }
    mode & (!0o070 | (mode & 0o007) << 3)
}

fn swap(dir: &Folder, staged: &OsStr, name: &OsStr, expected: &[u8], step: Step) -> io::Result<bool> {
    // the staged folder's own name is on the disk before the two change places
    step("sync parent")?;
    dir.sync()?;
    step("swap")?;
    match dir.exchange(staged, name) {
        Err(error) if matches!(error.raw_os_error(), Some(libc::EINVAL | libc::ENOSYS | libc::ENOTSUP | libc::EPERM)) => {
            return Ok(false)
        }
        done => done?,
    }
    // looked at once it is out of the way, so nothing another program wrote until now is missed
    if !step("check").and_then(|()| holds(dir, staged, expected)).unwrap_or(false) {
        return match dir.exchange(staged, name) {
            Ok(()) => Err(changed()),
            Err(error) => Err(io::Error::other(format!(
                "{error}. Another program's version is kept as {}",
                dir.path().join(staged).display()
            ))),
        };
    }
    // the document is its folder from here on; until that is on the disk the old file stays
    if step("sync swap").and_then(|()| dir.sync()).is_ok() {
        let _ = step("remove").and_then(|()| dir.remove(staged, false));
    }
    Ok(true)
}

fn changed() -> io::Error {
    io::Error::other("another program changed the file")
}

fn holds(dir: &Folder, name: &OsStr, expected: &[u8]) -> io::Result<bool> {
    let mut file = dir.open_read(name)?;
    let meta = file.metadata()?;
    if !meta.is_file() || meta.len() != expected.len() as u64 {
        return Ok(false);
    }
    let (mut part, mut rest) = (vec![0; 64 * 1024], expected);
    loop {
        let read = file.read(&mut part)?;
        if read == 0 {
            return Ok(rest.is_empty());
        }
        if !rest.starts_with(&part[..read]) {
            return Ok(false);
        }
        rest = &rest[read..];
    }
}

/// Never through a link.
fn remove_tree(dir: &Folder, name: &OsStr) -> io::Result<()> {
    let folder = dir.folder(name)?;
    for entry in folder.entries()?.collect::<io::Result<Vec<_>>>()? {
        if folder.stat(&entry, false)?.kind == Kind::Folder {
            remove_tree(&folder, &entry)?;
        } else {
            folder.remove(&entry, false)?;
        }
    }
    dir.remove(name, true)
}

#[cfg(test)]
#[path = "to_folder_tests.rs"]
mod tests;
