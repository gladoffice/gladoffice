// SPDX-License-Identifier: Apache-2.0
//! A folder held open while a file command works in it (docs/spec/desktop-file-access.md,
//! Checked, then used). On Unix every step is relative to the folder's handle, so a folder
//! above it renamed or swapped for a link after the grant check moves nothing. Windows still
//! works by path until Windows CI shows what holds a folder in place there.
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
}

pub(crate) struct Folder {
    path: PathBuf,
    #[cfg(unix)]
    fd: std::os::fd::OwnedFd,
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

    // st_mode is a u16 on macOS
    #[allow(clippy::useless_conversion)]
    fn stat_of(st: &libc::stat) -> Stat {
        let kind = match st.st_mode & libc::S_IFMT {
            libc::S_IFREG => Kind::File,
            libc::S_IFDIR => Kind::Folder,
            _ => Kind::Other,
        };
        Stat { kind, len: st.st_size as u64, mode: u32::from(st.st_mode) }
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

        pub fn rename(&self, from: &OsStr, to: &OsStr) -> io::Result<()> {
            let (from, to) = (c_name(from)?, c_name(to)?);
            let fd = self.fd.as_raw_fd();
            // SAFETY: both names are NUL-terminated and alive for the call
            done(unsafe { libc::renameat(fd, from.as_ptr(), fd, to.as_ptr()) })
        }

        /// A file, a link itself or an empty folder, never what a link leads to.
        pub fn remove(&self, name: &OsStr, folder: bool) -> io::Result<()> {
            let name = c_name(name)?;
            let flags = if folder { libc::AT_REMOVEDIR } else { 0 };
            // SAFETY: `name` is NUL-terminated and alive for the call
            done(unsafe { libc::unlinkat(self.fd.as_raw_fd(), name.as_ptr(), flags) })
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

/// By path on Windows, as before: opens follow links and junctions there (TODO.md, Alpha).
#[cfg(not(unix))]
impl Folder {
    pub fn open(path: &Path) -> io::Result<Self> {
        let path = if path.as_os_str().is_empty() { Path::new(".") } else { path };
        Ok(Self { path: path.to_path_buf() })
    }

    pub fn open_checked(path: &Path) -> io::Result<Self> {
        Self::open(path)
    }

    pub fn folder(&self, name: &OsStr) -> io::Result<Self> {
        let path = self.path.join(name);
        match self.stat(name, false)?.kind {
            Kind::Folder => Ok(Self { path }),
            _ => Err(io::ErrorKind::NotADirectory.into()),
        }
    }

    pub fn create_new(&self, name: &OsStr, _mode: u32) -> io::Result<File> {
        std::fs::OpenOptions::new().write(true).create_new(true).open(self.path.join(name))
    }

    pub fn open_read(&self, name: &OsStr) -> io::Result<File> {
        File::open(self.path.join(name))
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
