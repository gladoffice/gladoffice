// SPDX-License-Identifier: Apache-2.0
//! What a save by rename owes on Unix (docs/spec/desktop-atomic-save.md): the replaced file's
//! owner, permissions, ACL and extended attributes, and the temporary files of killed saves.
use std::collections::HashSet;
use std::ffi::{OsStr, OsString};
use std::fs::{File, Permissions};
use std::os::unix::ffi::OsStrExt;
use std::os::unix::fs::{fchown, MetadataExt, PermissionsExt};
use std::path::PathBuf;
use std::sync::Mutex;

use crate::folder::{Folder, Kind, Stat};

/// Gives the new `file` (0600 until here) what the file `name` it will replace has, as far as the
/// system lets this user; a refusal never fails the save, and never gives a group more.
pub(crate) fn keep_attributes(file: &File, dir: &Folder, name: &OsStr, replaced: &Stat) {
    // the owner first: changing it clears mode bits. Only root gives a file away, but a member
    // of a group may give it to that group.
    if fchown(file, Some(replaced.uid), Some(replaced.gid)).is_err() {
        let _ = fchown(file, None, Some(replaced.gid));
    }
    let Ok(now) = file.metadata() else { return };
    let mut mode = replaced.mode & 0o7777;
    if now.uid() != replaced.uid {
        // the user may write the file, so its new owner may too
        mode = mode & !0o4000 | 0o600;
    }
    let group = now.gid() == replaced.gid;
    #[cfg(target_os = "linux")]
    let group = linux::copy_attributes(dir, name, file, group);
    #[cfg(not(target_os = "linux"))]
    let _ = (dir, name);
    if !group {
        // the group bits were another group's, or the mask of a lost ACL: no more than others have
        mode &= !0o2070 | (mode & 0o007) << 3;
    }
    let _ = file.set_permissions(Permissions::from_mode(mode));
}

/// Whether the file has an ACL, whose mask its group bits then are, or it cannot be told. On macOS
/// an ACL stands beside the bits, which keep their meaning.
#[cfg(any(target_os = "linux", target_os = "macos"))]
pub(crate) fn may_have_acl(dir: &Folder, name: &OsStr) -> bool {
    #[cfg(target_os = "macos")]
    let _ = (dir, name);
    #[cfg(target_os = "linux")]
    if let Ok(file) = dir.open_read(name) {
        use std::os::fd::AsRawFd;
        // SAFETY: an open descriptor and a NUL-terminated name; a size of 0 writes nothing
        let size = unsafe { libc::fgetxattr(file.as_raw_fd(), linux::ACL.as_ptr(), std::ptr::null_mut(), 0) };
        let error = std::io::Error::last_os_error().raw_os_error();
        return size >= 0 || !matches!(error, Some(libc::ENODATA | libc::EOPNOTSUPP));
    }
    cfg!(target_os = "linux")
}

#[cfg(target_os = "linux")]
mod linux {
    use std::ffi::{CStr, OsStr};
    use std::fs::File;
    use std::os::fd::AsRawFd;

    use crate::folder::Folder;

    pub const ACL: &CStr = c"system.posix_acl_access";
    /// the kernel's limit for a list of names and for a value
    const MOST: usize = 64 * 1024;

    /// Copies the user's own attributes, the SELinux label and, with the `group` kept, the ACL; not
    /// a file's capabilities or its integrity hash, which end with its old content. Whether the
    /// mode's group bits still mean the same: not when an ACL is, or may be, lost.
    pub fn copy_attributes(dir: &Folder, name: &OsStr, to: &File, group: bool) -> bool {
        // the folder's default ACL gave the new file entries that the old one may not have
        // SAFETY: an open descriptor and a NUL-terminated name
        unsafe { libc::fremovexattr(to.as_raw_fd(), ACL.as_ptr()) };
        let Ok(from) = dir.open_read(name) else { return false };
        let (mut names, mut value) = (vec![0u8; MOST], vec![0u8; MOST]);
        // SAFETY: the call writes at most `names.len()` bytes
        let length = unsafe { libc::flistxattr(from.as_raw_fd(), names.as_mut_ptr().cast(), names.len()) };
        // a file system without attributes has no ACLs either
        let mut same = group && (length >= 0 || std::io::Error::last_os_error().raw_os_error() == Some(libc::EOPNOTSUPP));
        for name in names[..length.max(0) as usize].split_inclusive(|byte| *byte == 0) {
            let Ok(name) = CStr::from_bytes_with_nul(name) else { continue };
            let own = name.to_bytes().starts_with(b"user.") || name == c"security.selinux";
            if !(own || group && (name == ACL || name == c"system.nfs4_acl")) {
                continue;
            }
            // SAFETY: `name` is NUL-terminated; the read writes at most `value.len()` bytes, and
            // the write reads only the bytes the read gave
            let set = unsafe {
                let size = libc::fgetxattr(from.as_raw_fd(), name.as_ptr(), value.as_mut_ptr().cast(), value.len());
                size >= 0 && libc::fsetxattr(to.as_raw_fd(), name.as_ptr(), value.as_ptr().cast(), size as usize, 0) == 0
            };
            same &= set || own;
        }
        same
    }
}

/// How much older than the document just saved a temporary file must be to count as abandoned. Both
/// times are the volume's own, so a server's clock does not matter.
const ABANDONED_SECONDS: i64 = 24 * 60 * 60;

/// The documents whose folder was looked through since the app started.
static CLEANED: Mutex<Option<HashSet<PathBuf>>> = Mutex::new(None);

/// After a save of `saved` in `dir`: what its killed saves left there goes, once a run, as a folder
/// may be large or far away. Another document's stays: it may be the only whole copy.
pub(crate) fn remove_abandoned(dir: &Folder, saved: &OsStr) {
    let mut cleaned = CLEANED.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
    if !cleaned.get_or_insert_default().insert(dir.path().join(saved)) {
        return;
    }
    drop(cleaned);
    let (Ok(now), Ok(entries)) = (dir.stat(saved, false), dir.entries()) else { return };
    for name in entries.map_while(Result::ok) {
        let Some(process) = process_of(&name, saved) else { continue };
        let Ok(stat) = dir.stat(&name, false) else { continue };
        // SAFETY: a plain call without arguments
        let own = stat.kind == Kind::File && stat.uid == unsafe { libc::geteuid() };
        // the age covers a save the process number says nothing of: another computer's on a
        // shared folder, or one in a sandbox
        if own && now.len > 0 && now.modified - stat.modified > ABANDONED_SECONDS && !running(process) {
            let _ = dir.remove(&name, false);
        }
    }
}

/// The temporary file of a save of `document`, whose name it has no room for: a hash (FNV-1a, the
/// same in every version of the app) tells whose it is.
pub(crate) fn temporary_name(process: u32, number: u64, document: &OsStr) -> OsString {
    let step = |hash: u64, byte: &u8| (hash ^ u64::from(*byte)).wrapping_mul(0x100_0000_01b3);
    let tag = document.as_bytes().iter().fold(0xcbf2_9ce4_8422_2325, step);
    format!(".gladoffice-save-u{process}-{number}-{tag:016x}.tmp").into()
}

/// The process in a `temporary_name` of `document`, exactly so written.
fn process_of(name: &OsStr, document: &OsStr) -> Option<u32> {
    let mut numbers = name.to_str()?.strip_prefix(".gladoffice-save-u")?.split('-');
    let (process, number) = (numbers.next()?.parse().ok()?, numbers.next()?.parse().ok()?);
    (temporary_name(process, number, document) == name).then_some(process)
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
        let temporary_name = |process, number| temporary_name(process, number, OsStr::new("document.txt"));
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
            path(&{
                let mut longer = temporary_name(ended, 0);
                longer.push(".txt");
                longer
            }),
            path(OsStr::new(&temporary_name(ended, 3).to_str().unwrap().replace("-3", "-03"))),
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
    fn a_temporary_file_that_may_be_the_only_copy_stays() {
        let scratch = Scratch::new("only-copy");
        let left = scratch.0.join(temporary_name(u32::MAX >> 1, 0, OsStr::new("gone.txt")));
        aged(&left, 48);
        write_atomically(&scratch.0.join("other.txt"), b"saved").unwrap();
        assert!(left.exists());
        // nor does an empty document stand for it
        write_atomically(&scratch.0.join("gone.txt"), b"").unwrap();
        assert!(left.exists());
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
        fn an_acl_goes_and_leaves_no_wider_rights_where_the_group_is_refused() {
            let scratch = Scratch::new("refused-acl");
            let old = scratch.0.join("old.txt");
            std::fs::write(&old, b"original").unwrap();
            if !set(&old, linux::ACL, &acl(6)) {
                return;
            }
            // the mode's group bits are the ACL's mask
            assert!(mode_after(&scratch, 0o460).is_none_or(|after| after == 0o600));
            assert_eq!(get(&scratch.0.join("new.txt"), linux::ACL), None);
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
