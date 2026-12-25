// SPDX-License-Identifier: Apache-2.0
//! What a save by rename owes on Unix (docs/spec/desktop-atomic-save.md): the replaced file's
//! owner, permissions, ACL and extended attributes, and the temporary files of killed saves.
use std::collections::HashSet;
use std::ffi::OsStr;
use std::fs::{File, Permissions};
use std::os::unix::fs::{fchown, PermissionsExt};
use std::path::PathBuf;
use std::sync::Mutex;

use crate::folder::{Folder, Kind, Stat};

/// Gives the new `file` what the file `name` it will replace has, as far as the system lets this
/// user; a refusal never fails the save.
pub(crate) fn keep_attributes(file: &File, dir: &Folder, name: &OsStr, replaced: &Stat) {
    // the owner first: changing it clears mode bits. Only root gives a file away, but a member
    // of a group may give it to that group.
    if fchown(file, Some(replaced.uid), Some(replaced.gid)).is_err() {
        let _ = fchown(file, None, Some(replaced.gid));
    }
    #[cfg(target_os = "linux")]
    linux::drop_inherited_acl(file);
    let _ = file.set_permissions(Permissions::from_mode(replaced.mode & 0o7777));
    #[cfg(target_os = "linux")]
    if let Ok(from) = dir.open_read(name) {
        linux::copy_attributes(&from, file);
    }
    #[cfg(not(target_os = "linux"))]
    let _ = (dir, name);
}

#[cfg(target_os = "linux")]
mod linux {
    use std::ffi::CStr;
    use std::fs::File;
    use std::os::fd::AsRawFd;

    pub const ACL: &CStr = c"system.posix_acl_access";
    /// the kernel's limit for a list of names and for a value
    const MOST: usize = 64 * 1024;

    /// The user's own attributes, ACLs (NFS and SMB name theirs differently) and the SELinux label;
    /// not a file's capabilities or its integrity hash, which end with its old content.
    fn kept(name: &[u8]) -> bool {
        let acl = name.starts_with(b"system.") && name.windows(3).any(|part| part == b"acl");
        acl || name.starts_with(b"user.") || name == b"security.selinux"
    }

    /// The ACL a new file gets from its folder's default one: the replaced file's mode would
    /// put its entries, which that file may not have, into force.
    pub fn drop_inherited_acl(file: &File) {
        // SAFETY: an open descriptor and a NUL-terminated name
        unsafe { libc::fremovexattr(file.as_raw_fd(), ACL.as_ptr()) };
    }

    pub fn copy_attributes(from: &File, to: &File) {
        let mut names = vec![0u8; MOST];
        // SAFETY: the call writes at most `names.len()` bytes
        let length = unsafe { libc::flistxattr(from.as_raw_fd(), names.as_mut_ptr().cast(), names.len()) };
        let Ok(length) = usize::try_from(length) else { return };
        let mut value = vec![0u8; MOST];
        for name in names[..length].split_inclusive(|byte| *byte == 0) {
            let Ok(name) = CStr::from_bytes_with_nul(name) else { continue };
            if !kept(name.to_bytes()) {
                continue;
            }
            // SAFETY: `name` is NUL-terminated; the read writes at most `value.len()` bytes, and
            // the write reads only the bytes the read gave
            unsafe {
                let size = libc::fgetxattr(from.as_raw_fd(), name.as_ptr(), value.as_mut_ptr().cast(), value.len());
                if let Ok(size) = usize::try_from(size) {
                    libc::fsetxattr(to.as_raw_fd(), name.as_ptr(), value.as_ptr().cast(), size, 0);
                }
            }
        }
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
    for name in entries.map_while(Result::ok) {
        let Some(process) = process_of(&name) else { continue };
        let Ok(stat) = dir.stat(&name, false) else { continue };
        // SAFETY: a plain call without arguments
        let own = stat.kind == Kind::File && stat.uid == unsafe { libc::geteuid() };
        // the age covers a save the process number says nothing of: another computer's on a
        // shared folder, or one in a sandbox
        if own && now.modified - stat.modified > ABANDONED_SECONDS && !running(process) {
            let _ = dir.remove(&name, false);
        }
    }
}

/// The process in the name of a temporary file made on Unix (`temporary_name`), exactly so written.
fn process_of(name: &OsStr) -> Option<u32> {
    let numbers = name.to_str()?.strip_prefix(".gladoffice-save-u")?.strip_suffix(".tmp")?;
    let (process, number) = numbers.split_once('-')?;
    let process = process.parse().ok()?;
    (crate::atomic_save::temporary_name(process, number.parse().ok()?) == name).then_some(process)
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
    use crate::atomic_save::{temporary_name, write_atomically};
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
            path(OsStr::new(&format!(".gladoffice-save-u{ended}-0.tmp.txt"))),
            path(OsStr::new(&format!(".gladoffice-save-u{ended}-01.tmp"))),
            path(OsStr::new(".gladoffice-save-u0-1.tmp")),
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

    /// a group the user is in beside the file's own, where there is one
    #[test]
    fn a_save_keeps_the_files_group() {
        use std::os::unix::fs::MetadataExt;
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
