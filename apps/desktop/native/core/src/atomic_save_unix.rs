// SPDX-License-Identifier: Apache-2.0
//! What a save by rename owes on Unix (docs/spec/desktop-atomic-save.md): the replaced file's
//! owner, permissions, ACL and extended attributes, and the temporary files of killed saves.
use std::collections::{HashMap, HashSet};
use std::ffi::{OsStr, OsString};
use std::fs::{File, Permissions};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::{fchown, MetadataExt, PermissionsExt};
use std::path::PathBuf;
use std::sync::Mutex;

use crate::folder::{Folder, Kind, Stat};

/// Gives the new `file` (0600 until here) what the file `name` it will replace has, as far as the
/// system lets this user; a refusal never fails the save, and never gives anybody more.
pub(crate) fn keep_attributes(file: &File, dir: &Folder, name: &OsStr, replaced: &Stat) {
    // the owner first: changing it clears mode bits. Only root gives a file away, but a member
    // of a group may give it to that group.
    if fchown(file, Some(replaced.uid), Some(replaced.gid)).is_err() {
        let _ = fchown(file, None, Some(replaced.gid));
    }
    let Ok(now) = file.metadata() else { return };
    let (owner, mut group) = (now.uid() == replaced.uid, now.gid() == replaced.gid);
    let mut mode = replaced.mode & 0o7777;
    if !owner {
        // the user may write the file, so its new owner may too
        mode = mode & !0o4000 | 0o600;
    }
    if !group {
        mode &= !0o2000;
    }
    // before the mode, whose group bits are the ACL's mask and not the group's rights
    #[cfg(target_os = "linux")]
    match linux::copy_attributes(dir, name, file, owner, group) {
        linux::Acl::None => {}
        linux::Acl::Refused => group = false,
        linux::Acl::Kept => {
            let Ok(now) = file.metadata() else { return };
            mode = mode & 0o7000 | now.mode() & 0o777;
            group = true;
        }
    }
    #[cfg(not(target_os = "linux"))]
    let _ = (dir, name);
    if !group {
        // another group than the rights were given to: no more than others have
        mode &= !0o070 | (mode & 0o007) << 3;
    }
    let _ = file.set_permissions(Permissions::from_mode(mode));
}

#[cfg(target_os = "linux")]
mod linux {
    use std::ffi::{CStr, OsStr};
    use std::fs::File;
    use std::os::fd::AsRawFd;

    use crate::folder::Folder;

    /// The replaced file's POSIX ACL on the new file. Refused: there is one, or perhaps one.
    pub enum Acl {
        None,
        Kept,
        Refused,
    }

    pub const ACL: &CStr = c"system.posix_acl_access";
    /// the kernel's limit for a list of names and for a value
    const MOST: usize = 64 * 1024;

    /// The user's own attributes, the ACL and the SELinux label; not a file's capabilities or its
    /// integrity hash, which end with its old content. An NFS or SMB ACL (`whole`: owner and group
    /// were kept) names the owner and the group in forms of its own.
    fn kept(name: &[u8], whole: bool) -> bool {
        let server = name.starts_with(b"system.") && name.windows(3).any(|part| part == b"acl");
        name == ACL.to_bytes() || whole && server || name.starts_with(b"user.") || name == b"security.selinux"
    }

    /// An ACL's entries (after 4 bytes: tag, rights and id in 8) for a file whose owner or group
    /// could not be kept: a new owner may write, a new group has no more than others.
    pub fn fit(acl: &mut [u8], owner: bool, group: bool) {
        let entries = acl.get_mut(4..).unwrap_or_default();
        let others = entries.chunks_exact(8).find(|entry| entry[0] == 0x20).map_or(0, |entry| entry[2]);
        for entry in entries.chunks_exact_mut(8) {
            match entry[0] {
                1 if !owner => entry[2] |= 6,
                4 if !group => entry[2] &= others,
                _ => {}
            }
        }
    }

    /// The ACL a new file gets from its folder's default one: the replaced file's mode would
    /// put its entries, which that file may not have, into force.
    fn drop_inherited_acl(file: &File) {
        // SAFETY: an open descriptor and a NUL-terminated name
        unsafe { libc::fremovexattr(file.as_raw_fd(), ACL.as_ptr()) };
    }

    pub fn copy_attributes(dir: &Folder, name: &OsStr, to: &File, owner: bool, group: bool) -> Acl {
        drop_inherited_acl(to);
        let Ok(from) = dir.open_read(name) else { return Acl::Refused };
        let mut names = vec![0u8; MOST];
        // SAFETY: the call writes at most `names.len()` bytes
        let length = unsafe { libc::flistxattr(from.as_raw_fd(), names.as_mut_ptr().cast(), names.len()) };
        let Ok(length) = usize::try_from(length) else {
            let none = std::io::Error::last_os_error().raw_os_error() == Some(libc::EOPNOTSUPP);
            return if none { Acl::None } else { Acl::Refused };
        };
        let mut acl = Acl::None;
        let mut value = vec![0u8; MOST];
        for name in names[..length].split_inclusive(|byte| *byte == 0) {
            let Ok(name) = CStr::from_bytes_with_nul(name) else { continue };
            if !kept(name.to_bytes(), owner && group) {
                continue;
            }
            // SAFETY: `name` is NUL-terminated; the call writes at most `value.len()` bytes
            let size = unsafe { libc::fgetxattr(from.as_raw_fd(), name.as_ptr(), value.as_mut_ptr().cast(), value.len()) };
            let read = usize::try_from(size).ok().map(|size| &mut value[..size]);
            let set = read.is_some_and(|value| {
                if name == ACL {
                    fit(value, owner, group);
                }
                // SAFETY: a NUL-terminated name and a value of the length given
                unsafe { libc::fsetxattr(to.as_raw_fd(), name.as_ptr(), value.as_ptr().cast(), value.len(), 0) == 0 }
            });
            if name == ACL {
                acl = if set { Acl::Kept } else { Acl::Refused };
            }
        }
        acl
    }
}

/// How much older than the file just saved a temporary file must be to count as abandoned. Both
/// times are the volume's own, so a server's clock does not matter.
const ABANDONED_SECONDS: i64 = 24 * 60 * 60;

/// The folders looked through since the app started.
static CLEANED: Mutex<Option<HashSet<PathBuf>>> = Mutex::new(None);

/// After a save of `saved` in `dir`: what killed saves left there goes, once a run, as a folder
/// may be large or far away.
pub(crate) fn remove_abandoned_once(dir: &Folder, saved: &OsStr) {
    let mut cleaned = CLEANED.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if cleaned.get_or_insert_default().insert(dir.path().to_path_buf()) {
        drop(cleaned);
        remove_abandoned(dir, saved);
    }
}

fn remove_abandoned(dir: &Folder, saved: &OsStr) {
    let (Ok(now), Ok(entries)) = (dir.stat(saved, false), dir.entries()) else { return };
    let (mut old, mut documents) = (Vec::new(), HashMap::new());
    for name in entries.map_while(Result::ok) {
        match parts_of(&name) {
            Some((process, tag)) => old.push((name, process, tag)),
            None => drop(documents.insert(tag(&name), name)),
        }
    }
    for (name, process, tag) in old {
        let Ok(stat) = dir.stat(&name, false) else { continue };
        // SAFETY: a plain call without arguments
        let own = stat.kind == Kind::File && stat.uid == unsafe { libc::geteuid() };
        // the file may be the newest whole copy: it goes only when its document was written since
        let document = documents.get(&tag).and_then(|document| dir.stat(document, false).ok());
        let written = document.is_some_and(|it| it.kind == Kind::File && it.len > 0 && it.modified > stat.modified);
        // the age covers a save the process number says nothing of: another computer's on a
        // shared folder, or one in a sandbox
        if own && written && now.modified - stat.modified > ABANDONED_SECONDS && !running(process) {
            let _ = dir.remove(&name, false);
        }
    }
}

/// A document's name in the name of its temporary file, which has no room for all of it (FNV-1a:
/// the same in every version of the app).
pub(crate) fn tag(document: &OsStr) -> u64 {
    let step = |hash: u64, byte: &u8| (hash ^ u64::from(*byte)).wrapping_mul(0x100_0000_01b3);
    document.as_bytes().iter().fold(0xcbf2_9ce4_8422_2325, step)
}

pub(crate) fn temporary_name(process: u32, number: u64, tag: u64) -> OsString {
    format!(".gladoffice-save-u{process}-{number}-{tag:016x}.tmp").into()
}

/// The process and the tag in a `temporary_name`, exactly so written.
fn parts_of(name: &OsStr) -> Option<(u32, u64)> {
    let mut parts = name.to_str()?.strip_prefix(".gladoffice-save-u")?.strip_suffix(".tmp")?.split('-');
    let (process, number) = (parts.next()?.parse().ok()?, parts.next()?.parse().ok()?);
    let tag = u64::from_str_radix(parts.next()?, 16).ok()?;
    (temporary_name(process, number, tag) == name).then_some((process, tag))
}

/// Whether the process runs, another user's too; in doubt it does.
fn running(process: u32) -> bool {
    let Ok(pid) = libc::pid_t::try_from(process) else { return true };
    // 0 and below would ask about whole process groups
    // SAFETY: signal 0 only asks whether the process is there
    pid <= 0 || unsafe { libc::kill(pid, 0) } == 0 || std::io::Error::last_os_error().raw_os_error() != Some(libc::ESRCH)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::atomic_save::write_atomically;
    use std::path::Path;
    use std::time::{Duration, SystemTime};

    struct Scratch(PathBuf);
    impl Scratch {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!("gladoffice-save-unix-{name}-{}", std::process::id()));
            std::fs::create_dir(&path).unwrap();
            Self(path)
        }
    }
    impl Drop for Scratch {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn aged(path: &Path, hours: u64) {
        std::fs::write(path, b"cut").unwrap();
        let then = SystemTime::now() - Duration::from_secs(hours * 60 * 60);
        File::options().write(true).open(path).unwrap().set_modified(then).unwrap();
    }

    #[test]
    fn a_save_removes_only_the_abandoned_temporary_files_of_killed_saves() {
        let scratch = Scratch::new("abandoned");
        // a process that has ended and been waited for
        let mut child = std::process::Command::new("true").spawn().unwrap();
        child.wait().unwrap();
        let ended = child.id();
        let path = |name: &OsStr| scratch.0.join(name);
        let temporary_name = |process, number| temporary_name(process, number, tag(OsStr::new("document.txt")));
        let abandoned = path(&temporary_name(ended, 0));
        aged(&abandoned, 25);
        let kept = [
            // young, so perhaps another computer's save
            path(&temporary_name(ended, 1)),
            // a running process's
            path(&temporary_name(std::process::id(), 1_000_000)),
            // made on Windows: perhaps the only copy of its document
            path(OsStr::new(&format!(".gladoffice-save-{ended}-0.tmp"))),
            // a folder save's staged copy, and names that are not ours
            path(OsStr::new(".gladoffice-save-0")),
            path(OsStr::new(&format!(".gladoffice-save-u{ended}-0-{:016x}.tmp.txt", tag(OsStr::new("document.txt"))))),
            path(OsStr::new(&format!(".gladoffice-save-u{ended}-01-{:016x}.tmp", tag(OsStr::new("document.txt"))))),
            path(&temporary_name(0, 1)),
        ];
        aged(&kept[0], 1);
        for other in &kept[1..] {
            aged(other, 1000);
        }
        let folder = path(&temporary_name(ended, 2));
        std::fs::create_dir(&folder).unwrap();
        let document = scratch.0.join("document.txt");
        write_atomically(&document, b"saved").unwrap();
        assert!(!abandoned.exists());
        assert!(kept.iter().all(|other| other.exists()) && folder.is_dir());
        assert_eq!(std::fs::read(&document).unwrap(), b"saved");
        // once a run: a later save does not look through the folder again
        aged(&abandoned, 25);
        write_atomically(&document, b"again").unwrap();
        assert!(abandoned.exists());
    }

    #[test]
    fn a_temporary_file_whose_document_is_gone_empty_or_older_stays() {
        let scratch = Scratch::new("only-copy");
        let left = ["gone.txt", "empty.txt", "older.txt"].map(|document| {
            let path = scratch.0.join(temporary_name(u32::MAX >> 1, 0, tag(OsStr::new(document))));
            aged(&path, 48);
            path
        });
        std::fs::write(scratch.0.join("empty.txt"), b"").unwrap();
        aged(&scratch.0.join("older.txt"), 72);
        write_atomically(&scratch.0.join("other.txt"), b"saved").unwrap();
        assert!(left.iter().all(|path| path.exists()));
    }

    /// The mode of a new file that replaces one of root's, as a user who is not root.
    fn mode_after(scratch: &Scratch, mode: u32) -> Option<u32> {
        // SAFETY: a plain call without arguments
        if unsafe { libc::geteuid() } == 0 {
            return None;
        }
        let dir = Folder::open(&scratch.0).unwrap();
        let file = File::create(scratch.0.join("new.txt")).unwrap();
        file.set_permissions(Permissions::from_mode(0o600)).unwrap();
        let replaced = Stat { kind: Kind::File, len: 8, mode, uid: 0, gid: 0, modified: 0 };
        keep_attributes(&file, &dir, OsStr::new("old.txt"), &replaced);
        Some(file.metadata().unwrap().mode() & 0o7777)
    }

    #[test]
    fn a_group_that_is_not_the_files_gets_no_more_than_others_and_a_new_owner_may_write() {
        let scratch = Scratch::new("refused");
        std::fs::write(scratch.0.join("old.txt"), b"original").unwrap();
        for (mode, expected) in [(0o660, 0o600), (0o664, 0o644), (0o460, 0o600), (0o6775, 0o755)] {
            assert!(mode_after(&scratch, mode).is_none_or(|after| after == expected), "{mode:o}");
        }
    }

    /// a group the user is in beside the file's own, where there is one
    #[test]
    fn a_save_keeps_the_files_group() {
        let scratch = Scratch::new("group");
        let path = scratch.0.join("shared.txt");
        std::fs::write(&path, b"original").unwrap();
        let first = std::fs::metadata(&path).unwrap().gid();
        let mut groups = [0; 256];
        // SAFETY: the call writes at most `groups.len()` numbers
        let count = unsafe { libc::getgroups(groups.len() as libc::c_int, groups.as_mut_ptr()) };
        let other = groups[..count.max(0) as usize].iter().copied().find(|group| *group != first);
        let Some(other) = other.filter(|group| std::os::unix::fs::chown(&path, None, Some(*group)).is_ok()) else {
            return;
        };
        write_atomically(&path, b"saved").unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), b"saved");
        assert_eq!(std::fs::metadata(&path).unwrap().gid(), other);
    }

    #[cfg(target_os = "linux")]
    mod attributes {
        use super::*;
        use std::ffi::CStr;
        use std::os::fd::AsRawFd;

        fn set(path: &Path, name: &CStr, value: &[u8]) -> bool {
            let file = File::open(path).unwrap();
            // SAFETY: a NUL-terminated name and a value of the length given
            unsafe { libc::fsetxattr(file.as_raw_fd(), name.as_ptr(), value.as_ptr().cast(), value.len(), 0) == 0 }
        }

        fn get(path: &Path, name: &CStr) -> Option<Vec<u8>> {
            let file = File::open(path).unwrap();
            let mut value = vec![0u8; 4096];
            // SAFETY: the call writes at most `value.len()` bytes
            let size = unsafe { libc::fgetxattr(file.as_raw_fd(), name.as_ptr(), value.as_mut_ptr().cast(), value.len()) };
            value.truncate(usize::try_from(size).ok()?);
            Some(value)
        }

        /// The kernel's form of an ACL: version 2, then tag, permission and id of each entry; here
        /// the owner rw, user 12345 with `named`, the group r, the mask rw, others nothing.
        fn acl(named: u16) -> Vec<u8> {
            let none = u32::MAX;
            let entries = [(1u16, 6u16, none), (2, named, 12345), (4, 4, none), (0x10, 6, none), (0x20, 0, none)];
            let mut bytes = 2u32.to_le_bytes().to_vec();
            for (tag, permission, id) in entries {
                bytes.extend(tag.to_le_bytes());
                bytes.extend(permission.to_le_bytes());
                bytes.extend(id.to_le_bytes());
            }
            bytes
        }

        #[test]
        fn a_save_keeps_the_files_acl_and_extended_attributes() {
            let scratch = Scratch::new("attributes");
            let path = scratch.0.join("shared.txt");
            std::fs::write(&path, b"original").unwrap();
            // a file system without them has nothing to keep
            let (tagged, listed) = (set(&path, c"user.tag", b"draft"), set(&path, linux::ACL, &acl(6)));
            write_atomically(&path, b"saved").unwrap();
            assert_eq!(std::fs::read(&path).unwrap(), b"saved");
            assert_eq!(get(&path, c"user.tag"), tagged.then(|| b"draft".to_vec()));
            assert_eq!(get(&path, linux::ACL), listed.then(|| acl(6)));
        }

        #[test]
        fn an_acl_whose_group_is_refused_gives_the_new_group_no_more_than_others() {
            let scratch = Scratch::new("refused-acl");
            let old = scratch.0.join("old.txt");
            std::fs::write(&old, b"original").unwrap();
            if !set(&old, linux::ACL, &acl(6)) || mode_after(&scratch, 0o460).is_none() {
                return;
            }
            let mut expected = acl(6);
            // the owning group's entry, the third
            expected[4 + 2 * 8 + 2] = 0;
            assert_eq!(get(&scratch.0.join("new.txt"), linux::ACL), Some(expected.clone()));
            // a new owner may write
            let mut locked = expected.clone();
            locked[4 + 2] = 4;
            linux::fit(&mut locked, false, false);
            assert_eq!(locked, expected);
        }

        #[test]
        fn a_file_without_an_acl_gets_none_from_its_folder() {
            let scratch = Scratch::new("inherited");
            let path = scratch.0.join("plain.txt");
            std::fs::write(&path, b"original").unwrap();
            std::fs::set_permissions(&path, Permissions::from_mode(0o640)).unwrap();
            set(&scratch.0, c"system.posix_acl_default", &acl(6));
            write_atomically(&path, b"saved").unwrap();
            assert_eq!(get(&path, linux::ACL), None);
            assert_eq!(std::fs::metadata(&path).unwrap().permissions().mode() & 0o7777, 0o640);
        }
    }
}
