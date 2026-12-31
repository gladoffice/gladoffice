// SPDX-License-Identifier: Apache-2.0
//! A folder held open while a file command works in it (docs/spec/desktop-file-access.md,
//! Checked, then used). On Unix every step is relative to the folder's handle, so a folder
//! above it renamed or swapped for a link after the grant check moves nothing. Win32 has no
//! `openat` (`NtCreateFile` with a root handle is the fallback if Windows CI shows holding is
//! not enough): a checked folder is held open there, which on NTFS keeps it and the folders
//! above it in place, and the steps inside it go by path.
use std::ffi::{OsStr, OsString};
use std::fs::File;
use std::io;
use std::path::{Path, PathBuf};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Kind {
    File,
    Folder,
    Other,
}

/// An entry as it is, a link not followed.
pub(crate) struct Stat {
    pub kind: Kind,
    pub len: u64,
    #[cfg_attr(not(unix), allow(dead_code))]
    pub mode: u32,
    #[cfg(unix)]
    pub uid: u32,
    #[cfg(unix)]
    pub gid: u32,
    /// seconds since 1970
    #[cfg(unix)]
    pub modified: i64,
}

pub(crate) struct Folder {
    path: PathBuf,
    #[cfg(unix)]
    fd: std::os::fd::OwnedFd,
    /// None for the app's own folders, which are not checked
    #[cfg(windows)]
    _held: Option<File>,
}

impl Folder {
    /// The path the folder was opened by, for messages and Windows.
    pub fn path(&self) -> &Path {
        &self.path
    }
}

#[cfg(unix)]
mod unix {
    use super::*;
    use std::ffi::{CStr, CString};
    use std::os::fd::{AsRawFd, FromRawFd, IntoRawFd, OwnedFd};
    use std::os::unix::ffi::OsStrExt;

    // O_PATH, O_SEARCH: a folder the user may pass through but not list (0711) still opens
    #[cfg(any(target_os = "linux", target_os = "android"))]
    const FOLDER: libc::c_int = libc::O_DIRECTORY | libc::O_PATH | libc::O_CLOEXEC;
    #[cfg(target_os = "macos")]
    const FOLDER: libc::c_int = libc::O_DIRECTORY | libc::O_SEARCH | libc::O_CLOEXEC;
    #[cfg(not(any(target_os = "linux", target_os = "android", target_os = "macos")))]
    const FOLDER: libc::c_int = libc::O_DIRECTORY | libc::O_RDONLY | libc::O_CLOEXEC;

    fn c_name(name: &OsStr) -> io::Result<CString> {
        CString::new(name.as_bytes()).map_err(|_| io::ErrorKind::InvalidInput.into())
    }

    fn done(result: libc::c_int) -> io::Result<()> {
        if result < 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(())
    }

    /// `name` opened in `dir` without following a link in its place.
    fn open_at(dir: libc::c_int, name: &OsStr, flags: libc::c_int, mode: u32) -> io::Result<OwnedFd> {
        let name = c_name(name)?;
        // SAFETY: `name` is NUL-terminated and alive for the call; the descriptor is owned
        let fd = unsafe { libc::openat(dir, name.as_ptr(), flags | libc::O_NOFOLLOW | libc::O_CLOEXEC, mode as libc::c_uint) };
        if fd < 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(unsafe { OwnedFd::from_raw_fd(fd) })
    }

    /// An absolute folder path opened refusing a symbolic link anywhere in it: `openat2` with
    /// `RESOLVE_NO_SYMLINKS` on Linux, a walk from the root where the kernel lacks it or a
    /// sandbox blocks it, `O_NOFOLLOW_ANY` on macOS.
    fn open_no_links(path: &Path) -> io::Result<OwnedFd> {
        #[cfg(target_os = "macos")]
        {
            let name = c_name(path.as_os_str())?;
            // SAFETY: as in `open_at`
            let fd = unsafe { libc::open(name.as_ptr(), FOLDER | libc::O_NOFOLLOW_ANY) };
            if fd < 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(unsafe { OwnedFd::from_raw_fd(fd) })
        }
        #[cfg(not(target_os = "macos"))]
        {
            #[cfg(target_os = "linux")]
            match openat2_no_links(path) {
                // ENOSYS: a kernel before 5.6; EPERM: a seccomp filter that does not know the call
                Err(error) if matches!(error.raw_os_error(), Some(libc::ENOSYS | libc::EPERM)) => {}
                opened => return opened,
            }
            open_walking(path)
        }
    }

    #[cfg(target_os = "linux")]
    fn openat2_no_links(path: &Path) -> io::Result<OwnedFd> {
        let name = c_name(path.as_os_str())?;
        // SAFETY: open_how is plain integers, for which zero is valid
        let mut how: libc::open_how = unsafe { std::mem::zeroed() };
        how.flags = FOLDER as u64;
        how.resolve = libc::RESOLVE_NO_SYMLINKS;
        // SAFETY: `name` is NUL-terminated and `how` complete, both alive for the call; a returned
        // descriptor is owned by the OwnedFd alone
        let fd = unsafe {
            libc::syscall(libc::SYS_openat2, libc::AT_FDCWD, name.as_ptr(), &how, std::mem::size_of::<libc::open_how>())
        };
        if fd < 0 {
            return Err(io::Error::last_os_error());
        }
        Ok(unsafe { OwnedFd::from_raw_fd(fd as libc::c_int) })
    }

    /// From the root down, each folder opened relative to the one above without following a
    /// link.
    #[cfg(not(target_os = "macos"))]
    pub(crate) fn open_walking(path: &Path) -> io::Result<OwnedFd> {
        use std::path::Component;
        let mut parts = path.components();
        let Some(Component::RootDir) = parts.next() else { return Err(io::ErrorKind::InvalidInput.into()) };
        let mut dir = open_at(libc::AT_FDCWD, OsStr::new("/"), FOLDER, 0)?;
        for part in parts {
            let Component::Normal(part) = part else { return Err(io::ErrorKind::InvalidInput.into()) };
            dir = open_at(dir.as_raw_fd(), part, FOLDER, 0)?;
        }
        Ok(dir)
    }

    // st_mode is a u16 on macOS, and time_t an i32 on 32-bit Android
    #[allow(clippy::useless_conversion)]
    fn stat_of(st: &libc::stat) -> Stat {
        let kind = match st.st_mode & libc::S_IFMT {
            libc::S_IFREG => Kind::File,
            libc::S_IFDIR => Kind::Folder,
            _ => Kind::Other,
        };
        Stat {
            kind,
            len: st.st_size as u64,
            mode: u32::from(st.st_mode),
            uid: st.st_uid,
            gid: st.st_gid,
            modified: i64::from(st.st_mtime),
        }
    }

    impl Folder {
        /// The folder by its path as it is, links followed: the app's own files.
        pub fn open(path: &Path) -> io::Result<Self> {
            let path = if path.as_os_str().is_empty() { Path::new(".") } else { path };
            let name = c_name(path.as_os_str())?;
            // SAFETY: as in `open_at`
            let fd = unsafe { libc::open(name.as_ptr(), FOLDER) };
            if fd < 0 {
                return Err(io::Error::last_os_error());
            }
            Ok(Self { path: path.to_path_buf(), fd: unsafe { OwnedFd::from_raw_fd(fd) } })
        }

        /// A resolved folder that a grant check allowed, opened refusing a link anywhere in its
        /// path; on Linux its handle's real path must still be that path, or the folder moved
        /// while it was opened.
        pub fn open_checked(path: &Path) -> io::Result<Self> {
            let folder = Self { path: path.to_path_buf(), fd: open_no_links(path)? };
            #[cfg(any(target_os = "linux", target_os = "android"))]
            if std::fs::read_link(format!("/proc/self/fd/{}", folder.fd.as_raw_fd()))? != path {
                return Err(io::Error::new(io::ErrorKind::PermissionDenied, "the folder moved while it was opened"));
            }
            Ok(folder)
        }

        /// A folder in this one, never through a link.
        pub fn folder(&self, name: &OsStr) -> io::Result<Self> {
            Ok(Self { path: self.path.join(name), fd: open_at(self.fd.as_raw_fd(), name, FOLDER, 0)? })
        }

        /// A file made new in this folder with the Unix `mode`; an entry of that name, a link
        /// included, makes it fail.
        pub fn create_new(&self, name: &OsStr, mode: u32) -> io::Result<File> {
            let flags = libc::O_WRONLY | libc::O_CREAT | libc::O_EXCL;
            open_at(self.fd.as_raw_fd(), name, flags, mode).map(File::from)
        }

        /// A file in this folder opened for reading, never through a link and never waiting (a
        /// pipe put where a file was).
        pub fn open_read(&self, name: &OsStr) -> io::Result<File> {
            open_at(self.fd.as_raw_fd(), name, libc::O_RDONLY | libc::O_NONBLOCK, 0).map(File::from)
        }

        /// The entry itself, or with `follow` what a link in its place leads to.
        pub fn stat(&self, name: &OsStr, follow: bool) -> io::Result<Stat> {
            let name = c_name(name)?;
            let flags = if follow { 0 } else { libc::AT_SYMLINK_NOFOLLOW };
            // SAFETY: stat is plain integers, for which zero is valid
            let mut st: libc::stat = unsafe { std::mem::zeroed() };
            // SAFETY: `name` and `st` are alive and valid for the call
            done(unsafe { libc::fstatat(self.fd.as_raw_fd(), name.as_ptr(), &mut st, flags) })?;
            Ok(stat_of(&st))
        }

        /// Whether the user may write the file: a rename over it asks only its folder.
        pub fn check_writable(&self, name: &OsStr) -> io::Result<()> {
            let name = c_name(name)?;
            // SAFETY: `name` is NUL-terminated and alive for the call
            done(unsafe { libc::faccessat(self.fd.as_raw_fd(), name.as_ptr(), libc::W_OK, 0) })
        }

        pub fn rename(&self, from: &OsStr, to: &OsStr) -> io::Result<()> {
            let (from, to) = (c_name(from)?, c_name(to)?);
            let fd = self.fd.as_raw_fd();
            // SAFETY: both names are NUL-terminated and alive for the call
            done(unsafe { libc::renameat(fd, from.as_ptr(), fd, to.as_ptr()) })
        }

        /// `rename` that fails where an entry already has the name, or where the file system
        /// cannot promise that.
        pub fn rename_new(&self, from: &OsStr, to: &OsStr) -> io::Result<()> {
            let (from, to) = (c_name(from)?, c_name(to)?);
            let fd = self.fd.as_raw_fd();
            // SAFETY (both): the names are NUL-terminated and alive for the call
            #[cfg(any(target_os = "linux", target_os = "android"))]
            let result = unsafe {
                libc::syscall(libc::SYS_renameat2, fd, from.as_ptr(), fd, to.as_ptr(), libc::RENAME_NOREPLACE) as libc::c_int
            };
            #[cfg(any(target_os = "macos", target_os = "ios"))]
            let result = unsafe { libc::renameatx_np(fd, from.as_ptr(), fd, to.as_ptr(), libc::RENAME_EXCL) };
            done(result)
        }

        /// The two entries change places in one step, a file and a folder too.
        #[cfg(any(target_os = "linux", target_os = "macos"))]
        pub fn exchange(&self, one: &OsStr, other: &OsStr) -> io::Result<()> {
            let (one, other) = (c_name(one)?, c_name(other)?);
            let fd = self.fd.as_raw_fd();
            // SAFETY (both): the names are NUL-terminated and alive for the call
            #[cfg(target_os = "linux")]
            let result = unsafe {
                libc::syscall(libc::SYS_renameat2, fd, one.as_ptr(), fd, other.as_ptr(), libc::RENAME_EXCHANGE) as libc::c_int
            };
            #[cfg(target_os = "macos")]
            let result = unsafe { libc::renameatx_np(fd, one.as_ptr(), fd, other.as_ptr(), libc::RENAME_SWAP) };
            done(result)
        }

        /// The folder's own permissions.
        #[cfg(any(target_os = "linux", target_os = "macos"))]
        pub fn set_mode(&self, mode: u32) -> io::Result<()> {
            use std::os::unix::fs::PermissionsExt;
            let folder = open_at(self.fd.as_raw_fd(), OsStr::new("."), libc::O_RDONLY | libc::O_DIRECTORY, 0).map(File::from)?;
            folder.set_permissions(std::fs::Permissions::from_mode(mode))
        }

        /// The ACLs it was given by the folder above, so that what is made in it gets none either.
        #[cfg(target_os = "linux")]
        pub fn remove_acls(&self) -> io::Result<()> {
            let folder = open_at(self.fd.as_raw_fd(), OsStr::new("."), libc::O_RDONLY | libc::O_DIRECTORY, 0)?;
            for name in [c"system.posix_acl_default", c"system.posix_acl_access"] {
                // SAFETY: an open descriptor and a NUL-terminated name
                let removed = done(unsafe { libc::fremovexattr(folder.as_raw_fd(), name.as_ptr()) });
                if let Err(error) = removed {
                    if !matches!(error.raw_os_error(), Some(libc::ENODATA | libc::EOPNOTSUPP)) {
                        return Err(error);
                    }
                }
            }
            Ok(())
        }

        /// A file, a link itself or an empty folder, never what a link leads to.
        pub fn remove(&self, name: &OsStr, folder: bool) -> io::Result<()> {
            let name = c_name(name)?;
            let flags = if folder { libc::AT_REMOVEDIR } else { 0 };
            // SAFETY: `name` is NUL-terminated and alive for the call
            done(unsafe { libc::unlinkat(self.fd.as_raw_fd(), name.as_ptr(), flags) })
        }

        /// The names in it are on the disk before this returns.
        pub fn sync(&self) -> io::Result<()> {
            open_at(self.fd.as_raw_fd(), OsStr::new("."), libc::O_RDONLY | libc::O_DIRECTORY, 0).map(File::from)?.sync_all()
        }

        pub fn make_dir(&self, name: &OsStr) -> io::Result<()> {
            let name = c_name(name)?;
            // SAFETY: `name` is NUL-terminated and alive for the call
            done(unsafe { libc::mkdirat(self.fd.as_raw_fd(), name.as_ptr(), 0o777) })
        }

        /// The names in this folder, read while they are asked for.
        pub fn entries(&self) -> io::Result<Entries> {
            let fd = open_at(self.fd.as_raw_fd(), OsStr::new("."), libc::O_RDONLY | libc::O_DIRECTORY, 0)?;
            // SAFETY: a valid descriptor, which the stream owns from here on when it opens
            let dir = unsafe { libc::fdopendir(fd.as_raw_fd()) };
            if dir.is_null() {
                return Err(io::Error::last_os_error());
            }
            let _ = fd.into_raw_fd();
            Ok(Entries { dir })
        }
    }

    pub(crate) struct Entries {
        dir: *mut libc::DIR,
    }

    // SAFETY (all three): the calling thread's errno
    #[cfg(target_os = "linux")]
    fn errno() -> *mut libc::c_int {
        unsafe { libc::__errno_location() }
    }

    #[cfg(target_os = "android")]
    fn errno() -> *mut libc::c_int {
        unsafe { libc::__errno() }
    }

    #[cfg(not(any(target_os = "linux", target_os = "android")))]
    fn errno() -> *mut libc::c_int {
        unsafe { libc::__error() }
    }

    impl Iterator for Entries {
        type Item = io::Result<OsString>;

        fn next(&mut self) -> Option<Self::Item> {
            loop {
                // readdir tells its end from a failure only by errno
                // SAFETY: the thread's own errno; `dir` is open until Drop
                let entry = unsafe {
                    *errno() = 0;
                    libc::readdir(self.dir)
                };
                if entry.is_null() {
                    let error = io::Error::last_os_error();
                    return (error.raw_os_error() != Some(0)).then_some(Err(error));
                }
                // SAFETY: readdir's entry is valid until the next call on this stream; its name is
                // read through a raw pointer, as a record may be shorter than `d_name` declares
                let name = unsafe { CStr::from_ptr((&raw const (*entry).d_name).cast()) }.to_bytes();
                if name != b"." && name != b".." {
                    return Some(Ok(OsStr::from_bytes(name).to_owned()));
                }
            }
        }
    }

    impl Drop for Entries {
        fn drop(&mut self) {
            // SAFETY: opened by fdopendir and closed only here
            unsafe { libc::closedir(self.dir) };
        }
    }
}

#[cfg(all(test, unix, not(target_os = "macos")))]
pub(crate) use unix::open_walking;

/// Whether a handle's real path (`GetFinalPathNameByHandleW`, verbatim) is `expected`: a link or
/// junction on the way, or a folder moved, makes them differ. Letter case is folded, as Windows
/// folds it, so a name the page wrote in another case still matches.
#[cfg_attr(not(windows), allow(dead_code))]
fn same_real_path(real: &OsStr, expected: &Path) -> bool {
    match (real.to_str(), expected.to_str()) {
        (Some(real), Some(expected)) => real.to_lowercase() == crate::atomic_save::verbatim(expected).to_lowercase(),
        _ => false,
    }
}

#[cfg(windows)]
mod held {
    use super::*;
    use std::fs::OpenOptions;
    use std::os::windows::ffi::OsStringExt;
    use std::os::windows::fs::OpenOptionsExt;
    use std::os::windows::io::AsRawHandle;
    use windows::Win32::Foundation::HANDLE;
    use windows::Win32::Storage::FileSystem::{
        GetFinalPathNameByHandleW, FILE_FLAG_BACKUP_SEMANTICS, FILE_LIST_DIRECTORY, FILE_READ_ATTRIBUTES, FILE_SHARE_READ,
        FILE_SHARE_WRITE, SYNCHRONIZE, VOLUME_NAME_DOS,
    };

    fn real_path(handle: &File) -> io::Result<OsString> {
        let mut buffer = vec![0u16; 512];
        loop {
            // SAFETY: a valid open handle; the call writes at most `buffer.len()` units
            let len = unsafe { GetFinalPathNameByHandleW(HANDLE(handle.as_raw_handle()), &mut buffer, VOLUME_NAME_DOS) } as usize;
            if len == 0 {
                return Err(io::Error::last_os_error());
            }
            if len < buffer.len() {
                return Ok(OsString::from_wide(&buffer[..len]));
            }
            // too small: `len` is the size needed, its NUL included
            buffer.resize(len, 0);
        }
    }

    /// Opened links followed, so a cloud file's placeholder still reads; then refused unless its
    /// real path is `path`. `kind`: a folder command's "not a folder", as Unix's ELOOP is.
    fn checked(file: File, path: &Path, kind: io::ErrorKind) -> io::Result<File> {
        if !same_real_path(&real_path(&file)?, path) {
            return Err(io::Error::new(kind, "a link or junction is not followed"));
        }
        Ok(file)
    }

    /// Without FILE_SHARE_DELETE neither the folder nor a folder above it can be renamed or
    /// removed while the handle is open (desktop-file-access.md, Checked, then used). Windows
    /// weighs share modes only for a handle with data access, so it asks to list the folder,
    /// not only for its attributes.
    pub(super) fn hold(path: &Path) -> io::Result<File> {
        let handle = OpenOptions::new()
            .access_mode(FILE_LIST_DIRECTORY.0 | FILE_READ_ATTRIBUTES.0 | SYNCHRONIZE.0)
            .share_mode(FILE_SHARE_READ.0 | FILE_SHARE_WRITE.0)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0)
            .open(path)?;
        if !handle.metadata()?.is_dir() {
            return Err(io::ErrorKind::NotADirectory.into());
        }
        checked(handle, path, io::ErrorKind::NotADirectory)
    }

    pub(super) fn open_read(path: &Path) -> io::Result<File> {
        checked(File::open(path)?, path, io::ErrorKind::InvalidInput)
    }
}

#[cfg(windows)]
impl Folder {
    /// The app's own folders, by path.
    pub fn open(path: &Path) -> io::Result<Self> {
        let path = if path.as_os_str().is_empty() { Path::new(".") } else { path };
        Ok(Self { path: path.to_path_buf(), _held: None })
    }

    /// A resolved folder that a grant check allowed, held open (`held::hold`).
    pub fn open_checked(path: &Path) -> io::Result<Self> {
        Ok(Self { _held: Some(held::hold(path)?), path: path.to_path_buf() })
    }

    /// A link, junction or anything else in its place is "not a folder" before it is opened, so
    /// a removal below it leaves its entry; the hold catches a swap after this look.
    pub fn folder(&self, name: &OsStr) -> io::Result<Self> {
        if self.stat(name, false)?.kind != Kind::Folder {
            return Err(io::ErrorKind::NotADirectory.into());
        }
        Self::open_checked(&self.path.join(name))
    }

    /// CREATE_NEW: an entry of that name, a link included, makes it fail.
    pub fn create_new(&self, name: &OsStr, _mode: u32) -> io::Result<File> {
        std::fs::OpenOptions::new().write(true).create_new(true).open(self.path.join(name))
    }

    pub fn open_read(&self, name: &OsStr) -> io::Result<File> {
        held::open_read(&self.path.join(name))
    }

    pub fn stat(&self, name: &OsStr, follow: bool) -> io::Result<Stat> {
        let path = self.path.join(name);
        let meta = if follow { std::fs::metadata(path) } else { std::fs::symlink_metadata(path) }?;
        let kind = if meta.is_file() {
            Kind::File
        } else if meta.is_dir() {
            Kind::Folder
        } else {
            Kind::Other
        };
        Ok(Stat { kind, len: meta.len(), mode: 0 })
    }

    pub fn rename(&self, from: &OsStr, to: &OsStr) -> io::Result<()> {
        std::fs::rename(self.path.join(from), self.path.join(to))
    }

    /// `rename` that fails where an entry already has the name.
    pub fn rename_new(&self, from: &OsStr, to: &OsStr) -> io::Result<()> {
        use windows::core::PCWSTR;
        use windows::Win32::Storage::FileSystem::{MoveFileExW, MOVE_FILE_FLAGS};
        let wide = |name| crate::atomic_save::wide(&self.path.join(name));
        let (from, to) = (wide(from), wide(to));
        // SAFETY: both are NUL-terminated UTF-16 buffers that outlive the call
        unsafe { MoveFileExW(PCWSTR(from.as_ptr()), PCWSTR(to.as_ptr()), MOVE_FILE_FLAGS(0)) }.map_err(io::Error::other)
    }

    pub fn remove(&self, name: &OsStr, folder: bool) -> io::Result<()> {
        if folder {
            std::fs::remove_dir(self.path.join(name))
        } else {
            std::fs::remove_file(self.path.join(name))
        }
    }

    pub fn make_dir(&self, name: &OsStr) -> io::Result<()> {
        std::fs::create_dir(self.path.join(name))
    }

    pub fn entries(&self) -> io::Result<impl Iterator<Item = io::Result<OsString>>> {
        Ok(std::fs::read_dir(&self.path)?.map(|entry| entry.map(|entry| entry.file_name())))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_handles_real_path_must_be_the_checked_one() {
        let real = OsStr::new(r"\\?\C:\Users\Me\Docs");
        assert!(same_real_path(real, Path::new(r"C:\users\me\docs")));
        assert!(same_real_path(real, Path::new(r"\\?\C:\Users\Me\Docs")));
        // a junction or link on the way leads the handle elsewhere
        assert!(!same_real_path(real, Path::new(r"C:\Users\Me\Link")));
        assert!(!same_real_path(real, Path::new(r"C:\Users\Me\Docs\Inner")));
        assert!(same_real_path(OsStr::new(r"\\?\UNC\server\share\a"), Path::new(r"\\server\share\a")));
    }

    /// Windows CI only (desktop-file-access.md, Checked, then used).
    #[cfg(windows)]
    mod held {
        use super::super::*;
        use std::process::Command;

        struct Scratch(PathBuf);

        impl Scratch {
            fn new(name: &str) -> Self {
                Self::on(&std::env::temp_dir(), name)
            }

            fn on(volume: &Path, name: &str) -> Self {
                let root = volume.join(format!("gladoffice-held-{name}-{}", std::process::id()));
                let _ = std::fs::remove_dir_all(&root);
                std::fs::create_dir_all(&root).unwrap();
                Self(std::fs::canonicalize(&root).unwrap())
            }
        }

        impl Drop for Scratch {
            fn drop(&mut self) {
                let _ = std::fs::remove_dir_all(&self.0);
            }
        }

        /// mklink writes `\??\` before the target as given, so it takes plain paths, not `\\?\` ones
        fn junction(link: &Path, target: &Path) {
            let plain = |path: &Path| path.to_str().unwrap().trim_start_matches(r"\\?\").to_owned();
            let made =
                Command::new("cmd").arg("/C").arg("mklink").arg("/J").arg(plain(link)).arg(plain(target)).output().unwrap();
            assert!(made.status.success(), "{made:?}");
        }

        #[test]
        fn a_folder_above_a_held_one_cannot_be_renamed() {
            holds_the_folders_above(Scratch::new("rename"));
        }

        /// The desktop suite makes a FAT32 and an exFAT volume and a network share, and names
        /// them in GLADOFFICE_TEST_VOLUMES (`;` between them).
        #[test]
        #[ignore = "needs GLADOFFICE_TEST_VOLUMES"]
        fn a_folder_above_a_held_one_cannot_be_renamed_on_other_volumes() {
            let volumes = std::env::var("GLADOFFICE_TEST_VOLUMES").unwrap();
            for volume in volumes.split(';') {
                println!("{volume}");
                holds_the_folders_above(Scratch::on(Path::new(volume), "rename"));
            }
        }

        fn holds_the_folders_above(scratch: Scratch) {
            std::fs::create_dir_all(scratch.0.join("above").join("held")).unwrap();
            let folder = Folder::open_checked(&scratch.0.join("above").join("held")).unwrap();
            assert!(std::fs::rename(scratch.0.join("above"), scratch.0.join("moved")).is_err());
            assert!(std::fs::rename(scratch.0.join("above").join("held"), scratch.0.join("above").join("moved")).is_err());
            // the steps inside it still work
            folder.create_new(OsStr::new("a.txt"), 0o666).unwrap();
            folder.rename(OsStr::new("a.txt"), OsStr::new("b.txt")).unwrap();
            assert!(folder.open_read(OsStr::new("b.txt")).is_ok());
            folder.remove(OsStr::new("b.txt"), false).unwrap();
            // a save there: a new file, then one replaced
            let saved = scratch.0.join("above").join("held").join("c.txt");
            for bytes in [b"first".as_slice(), b"second"] {
                crate::atomic_save::write_checked(&saved, bytes).unwrap();
                assert_eq!(std::fs::read(&saved).unwrap(), bytes);
            }
            drop(folder);
            std::fs::rename(scratch.0.join("above"), scratch.0.join("moved")).unwrap();
        }

        #[test]
        fn a_junction_above_a_checked_folder_is_refused() {
            let scratch = Scratch::new("junction");
            std::fs::create_dir_all(scratch.0.join("target").join("inner")).unwrap();
            junction(&scratch.0.join("link"), &scratch.0.join("target"));
            // refused for its real path, not because the junction leads nowhere
            for path in [scratch.0.join("link").join("inner"), scratch.0.join("link")] {
                assert_eq!(Folder::open_checked(&path).err().unwrap().kind(), io::ErrorKind::NotADirectory);
            }
            assert!(Folder::open_checked(&scratch.0.join("target").join("inner")).is_ok());
        }

        #[test]
        fn a_read_does_not_follow_a_junction_or_link_in_the_held_folder() {
            let scratch = Scratch::new("read");
            std::fs::create_dir_all(scratch.0.join("granted")).unwrap();
            std::fs::create_dir_all(scratch.0.join("elsewhere")).unwrap();
            std::fs::write(scratch.0.join("elsewhere").join("secret.txt"), b"secret").unwrap();
            std::fs::write(scratch.0.join("granted").join("own.txt"), b"own").unwrap();
            junction(&scratch.0.join("granted").join("sub"), &scratch.0.join("elsewhere"));
            let folder = Folder::open_checked(&scratch.0.join("granted")).unwrap();
            assert!(folder.open_read(OsStr::new("own.txt")).is_ok());
            assert_eq!(folder.stat(OsStr::new("sub"), false).unwrap().kind, Kind::Other);
            let refused = folder.folder(OsStr::new("sub")).err().unwrap();
            assert_eq!(refused.kind(), io::ErrorKind::NotADirectory);
            // a file link needs Developer Mode or an administrator; without either this part is skipped
            if std::os::windows::fs::symlink_file(
                scratch.0.join("elsewhere").join("secret.txt"),
                scratch.0.join("granted").join("link.txt"),
            )
            .is_ok()
            {
                assert!(folder.open_read(OsStr::new("link.txt")).is_err());
            }
        }
    }
}
