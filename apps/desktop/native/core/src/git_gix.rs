// SPDX-License-Identifier: Apache-2.0
//! `GitStore` on gitoxide (docs/spec/git-folder.md, Code): pure Rust, no network, and no
//! program ever run: files are committed as their raw bytes, and a repository whose
//! attributes give the document's paths a filter or a working-tree encoding is refused.
//! A commit holds only the document's path: its tree is HEAD's with that document's entries
//! changed one by one (dot-files and dot-folders, which the package code never writes, stay;
//! in an audio project folder every file but the ones GladOffice owns stays too),
//! git's index takes the same entries under its lock, which is held until HEAD has moved.
//! Nothing here writes, moves or removes a file of the user's (Alpha scope, owner decision
//! 2026-12-01): history is only read and added to.
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use gix::bstr::ByteSlice;
use gix::objs::tree::{EntryKind, EntryMode};
use gix::ObjectId;

use crate::git_folder::{Comparison, Files, GitStore, Version};
use crate::git_repo::{around, err, future, ignored, not_ignored, ready, tip};

/// Who commits when git's configuration names nobody.
const FALLBACK_NAME: &str = "GladOffice";
const NOTES: &str = "refs/notes/commits";
/// How many commits the log reads at most to find a document's versions.
const WALK_LIMIT: usize = 20_000;
/// The limits a package is read within (docs/spec/quality.md, Malformed files).
const MAX_ENTRIES: usize = crate::git_folder::MAX_ENTRIES;
const MAX_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const MAX_DEPTH: usize = 64;
/// Attribute files are read up to this size, and one tree object; a larger one is refused.
const MAX_ATTRIBUTES: u64 = 1024 * 1024;
const MAX_TREE: u64 = 4 * 1024 * 1024;
/// A version's note is loaded up to this size, and listed up to this many characters.
const MAX_NOTE_BYTES: u64 = 64 * 1024;
const MAX_NOTE_CHARS: usize = 500;
const TOO_LARGE: &str = "The document is too large to keep its history.";
pub const FILTERS: &str =
    "This folder's git settings convert these files with a filter or an encoding, so GladOffice does not keep their history.";

/// The `.gitattributes` of a new repository: the lines of the format pages (docs/format).
pub const GITATTRIBUTES: &str = "\
**/*.glad/media/** binary
**/*.glad/*.json text eol=lf
**/*.glad/pages/*.json text eol=lf
**/*.glad/mimetype -text
**/*.glad/kind -text
**/*.gladdoc/** text=auto eol=lf
**/*.gladdoc/media/** binary
**/*.gladsheet/** text=auto eol=lf
**/*.gladsheet/media/** binary
**/*.gladaudio/media/** binary
**/*.gladaudio/project.json text eol=lf
**/*.gladaudio/mimetype -text
";

/// The commit that adds the lines of a later format to a `.gitattributes` GladOffice wrote.
pub const ATTRIBUTES_UPDATED: &str = "Update file settings";

/// The lines of `GITATTRIBUTES` a repository's own `.gitattributes` lacks, added and committed
/// alone before a save's commit (docs/spec/git-folder.md): only when GladOffice wrote that file
/// (it holds the first line of `GITATTRIBUTES`), so a user's own settings are never changed, and
/// only while the file is as the last version and the index have it, so no edit of the user's
/// is committed with them. The commit comes first: one refused leaves the file as it was.
fn update_attributes(repo: &gix::Repository) -> Result<(), String> {
    let Some(root) = repo.workdir() else { return Ok(()) };
    let path = root.join(".gitattributes");
    // a link (to a shared file outside the repository, say) is never written through, and a
    // named pipe (or a device) never opened: only a regular file is read
    if std::fs::symlink_metadata(&path).map_or(true, |meta| !meta.is_file()) {
        return Ok(());
    }
    let Ok(text) = std::fs::read_to_string(&path) else { return Ok(()) };
    let ours = GITATTRIBUTES.lines().next().is_some_and(|first| text.lines().any(|line| line == first));
    let missing: Vec<&str> = GITATTRIBUTES.lines().filter(|line| !text.lines().any(|have| have == *line)).collect();
    if !ours || missing.is_empty() {
        return Ok(());
    }
    let name = ".gitattributes";
    let Some((id, _)) = at_commit(repo, tip(repo)?, name, false)?.remove(name) else { return Ok(()) };
    let kept = repo.find_blob(id).map_err(err)?.data.to_str_lossy().into_owned();
    let staged = repo.index_or_empty().map_err(err)?.entry_by_path(name.into()).map(|entry| entry.id);
    // by line: a checkout may have given the file other line ends
    if staged != Some(id) || !text.lines().eq(kept.lines()) {
        return Ok(());
    }
    let add = |text: &str| {
        let gap = if text.is_empty() || text.ends_with('\n') { "" } else { "\n" };
        format!("{text}{gap}{}\n", missing.join("\n")).into_bytes()
    };
    commit_path(repo, &path, name, ATTRIBUTES_UPDATED, Some(&vec![(String::new(), add(&kept))]))?;
    crate::write_atomically(&path, &add(&text))
}

pub struct Gix;

/// A blob's id and its tree entry kind (a file, or an executable one).
type Blob = (ObjectId, EntryKind);

/// The folder a document's repository is looked for from: never from inside a package folder.
fn start(document: &Path) -> Result<&Path, String> {
    // a link names another path in git than the one read from disk: refused
    if std::fs::symlink_metadata(document).is_ok_and(|meta| meta.file_type().is_symlink()) {
        return Err("The document is a link to another file; open that file to keep its history.".into());
    }
    // a submodule, or a folder the user made a repository: the folder around it would take over
    // its files
    if document.join(".git").exists() {
        return Err("The document's folder is a git repository of its own: GladOffice keeps no history of it.".into());
    }
    document.parent().ok_or_else(|| "The document has no folder.".into())
}

/// The repository that holds `document`, and the document's `/` path in it.
fn open(document: &Path) -> Result<(gix::Repository, String), String> {
    let repo = around(start(document)?)?.ok_or("The history of this folder is gone: its .git folder was moved or removed.")?;
    let rel = relative(&repo, document)?;
    Ok((repo, rel))
}

fn relative(repo: &gix::Repository, path: &Path) -> Result<String, String> {
    let root = repo.workdir().ok_or("The history folder has no working folder.")?;
    let root = std::fs::canonicalize(root).map_err(err)?;
    // a document not written yet resolves through its folder
    let full = std::fs::canonicalize(path).or_else(|_| {
        let parent = path.parent().ok_or("No folder")?;
        std::fs::canonicalize(parent)
            .map(|parent| parent.join(path.file_name().unwrap_or_default()))
            .map_err(err)
    })?;
    let rel = full.strip_prefix(&root).map_err(|_| "The document is outside its history folder.".to_string())?;
    let parts: Vec<String> = rel.components().map(|part| part.as_os_str().to_string_lossy().into_owned()).collect();
    if parts.is_empty() {
        return Err("The document is the history folder itself.".into());
    }
    Ok(parts.join("/"))
}

/// A name below the document: `""` for the document itself.
fn below(rel: &str, path: &str) -> String {
    path.strip_prefix(rel).map(|rest| rest.trim_start_matches('/').to_owned()).unwrap_or_default()
}

/// A name the package code never reads or writes: a dot-file or anything in a dot-folder.
fn hidden_name(name: &str) -> bool {
    name.split('/').any(|part| part.starts_with('.'))
}

fn blob_id(repo: &gix::Repository, bytes: &[u8]) -> Result<ObjectId, String> {
    gix::objs::compute_hash(repo.object_hash(), gix::objs::Kind::Blob, bytes).map_err(err)
}

/// The visible files of `document` (as repository paths under `rel`), with whether each is
/// executable on disk; refused past the limits, every entry (folders too) and level counted
/// as it is listed. In an audio project folder (`audio`) only the files GladOffice owns: any
/// other is skipped by its name before it is opened or counted, so a file of the user's is
/// never read and never stops history.
fn working_files(document: &Path, rel: &str, audio: bool) -> Result<Vec<(String, PathBuf, bool)>, String> {
    fn executable(meta: &std::fs::Metadata) -> bool {
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            meta.permissions().mode() & 0o111 != 0
        }
        #[cfg(not(unix))]
        {
            let _ = meta;
            false
        }
    }
    let mut files = Vec::new();
    let mut total = 0u64;
    let mut add = |path: String, file: PathBuf, meta: std::fs::Metadata| -> Result<(), String> {
        total += meta.len();
        if total > MAX_BYTES {
            return Err(TOO_LARGE.into());
        }
        files.push((path, file, executable(&meta)));
        Ok(())
    };
    // only a document not written yet is empty; any other error is one
    let meta = match std::fs::symlink_metadata(document) {
        Ok(meta) => meta,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(files),
        Err(error) => return Err(err(error)),
    };
    if meta.is_dir() {
        let mut entries = 0usize;
        let mut stack = vec![(document.to_path_buf(), rel.to_owned(), 0usize)];
        while let Some((dir, prefix, depth)) = stack.pop() {
            for entry in std::fs::read_dir(&dir).map_err(err)? {
                let entry = entry.map_err(err)?;
                let name = entry.file_name().to_string_lossy().into_owned();
                let kind = entry.file_type().map_err(err)?;
                let path = format!("{prefix}/{name}");
                if audio && !(if kind.is_dir() { below(rel, &path) == "media" } else { audio_owned(&below(rel, &path)) }) {
                    continue;
                }
                entries += 1;
                if entries > MAX_ENTRIES {
                    return Err(TOO_LARGE.into());
                }
                // a name that is not UTF-8 is the folder save's `other`: never read, never
                // committed under a lossy spelling that another file may share
                if entry.file_name().to_str().is_none() {
                    continue;
                }
                if name.starts_with('.') {
                    continue;
                }
                if kind.is_dir() {
                    if depth >= MAX_DEPTH {
                        return Err(TOO_LARGE.into());
                    }
                    stack.push((entry.path(), path, depth + 1));
                } else if kind.is_file() {
                    add(path, entry.path(), entry.metadata().map_err(err)?)?;
                }
            }
        }
    } else if meta.is_file() {
        add(rel.to_owned(), document.to_path_buf(), meta)?;
    }
    Ok(files)
}

/// A file's bytes, read no further than `limit`: refused past it.
fn read_bounded(file: &Path, limit: u64) -> Result<Vec<u8>, String> {
    use std::io::Read;
    let mut bytes = Vec::new();
    std::fs::File::open(file).map_err(err)?.take(limit + 1).read_to_end(&mut bytes).map_err(err)?;
    if bytes.len() as u64 > limit {
        return Err(TOO_LARGE.into());
    }
    Ok(bytes)
}

/// The document's files as blobs, raw bytes (no conversion, no filter): the bytes a save
/// produced (`given`, by name below the document, `""` for a single file), or the disk's (one
/// file in memory at a time, within the limits). A file keeps its tracked mode (the index's,
/// else HEAD's); a new one takes the executable bit from disk. `write` stores the blobs
/// `before` does not have. In an audio project folder (`audio`) only the owned files, chosen
/// by name before any is read or hashed.
#[allow(clippy::too_many_arguments)]
fn scan(
    repo: &gix::Repository,
    document: &Path,
    rel: &str,
    before: &BTreeMap<String, Blob>,
    index: &gix::index::State,
    write: bool,
    given: Option<&Files>,
    audio: bool,
) -> Result<BTreeMap<String, Blob>, String> {
    let mut after = BTreeMap::new();
    let mut add = |path: String, bytes: &[u8], executable: bool| -> Result<(), String> {
        let id = blob_id(repo, bytes)?;
        let tracked = index.entry_by_path(path.as_bytes().as_bstr()).map(|entry| {
            if entry.mode == gix::index::entry::Mode::FILE_EXECUTABLE {
                EntryKind::BlobExecutable
            } else {
                EntryKind::Blob
            }
        });
        let kind = tracked
            .or_else(|| before.get(&path).map(|blob| blob.1))
            .unwrap_or(if executable { EntryKind::BlobExecutable } else { EntryKind::Blob });
        if write && before.get(&path).map(|blob| blob.0) != Some(id) {
            repo.write_blob(bytes).map_err(err)?;
        }
        after.insert(path, (id, kind));
        Ok(())
    };
    match given {
        Some(files) => {
            if files.len() > MAX_ENTRIES {
                return Err(TOO_LARGE.into());
            }
            let files: Vec<(String, &Vec<u8>)> = files
                .iter()
                .filter(|(name, _)| !hidden_name(name) && (!audio || audio_owned(name)))
                .map(|(name, bytes)| (if name.is_empty() { rel.to_owned() } else { format!("{rel}/{name}") }, bytes))
                .collect();
            // before any is written into git's data
            not_ignored(repo, index, files.iter().map(|(path, _)| path.as_str()))?;
            for (path, bytes) in files {
                add(path, bytes, false)?;
            }
        }
        None => {
            // turning on: `usable` refused an ignored file of the document's; any other (a
            // `Thumbs.db`) is left out, as git would leave it
            let mut files = working_files(document, rel, audio)?;
            let out = ignored(repo, index, files.iter().map(|(path, ..)| path.as_str()))?;
            if out.contains(rel) {
                not_ignored(repo, index, [rel])?;
            }
            files.retain(|(path, ..)| !out.contains(path));
            for (path, file, executable) in files {
                add(path, &read_bounded(&file, MAX_BYTES)?, executable)?;
            }
        }
    }
    Ok(after)
}

/// Every blob below `tree` by its path after `prefix`, refused past the entry limit (folders
/// counted too) or a deep nesting while it is read, not after. In an audio project folder
/// (`audio`) only the owned entries: a folder other than `media` is never descended into and
/// counts nothing, so a large folder of the user's never blocks the walk.
fn flatten(repo: &gix::Repository, tree: ObjectId, prefix: &str, audio: bool, out: &mut BTreeMap<String, Blob>) -> Result<(), String> {
    let too_large = || "This version is too large to open.".to_string();
    let root = prefix;
    let mut seen = 0usize;
    let mut stack = vec![(tree, prefix.to_owned(), 0usize)];
    while let Some((tree, prefix, depth)) = stack.pop() {
        if depth > MAX_DEPTH {
            return Err(too_large());
        }
        // a tree object's size bounds its entries before it is decoded
        if repo.find_header(tree).map_err(err)?.size() > MAX_TREE {
            return Err(too_large());
        }
        let tree = repo.find_tree(tree).map_err(err)?;
        for entry in tree.decode().map_err(err)?.entries {
            let name = entry.filename.to_str_lossy();
            let path = if prefix.is_empty() { name.into_owned() } else { format!("{prefix}/{name}") };
            if audio && !(if entry.mode.is_tree() { below(root, &path) == "media" } else { audio_owned(&below(root, &path)) }) {
                continue;
            }
            seen += 1;
            if seen > MAX_ENTRIES {
                return Err(too_large());
            }
            if entry.mode.is_tree() {
                stack.push((entry.oid.to_owned(), path, depth + 1));
            } else if entry.mode.is_blob() {
                out.insert(path, (entry.oid.to_owned(), entry.mode.kind()));
            }
        }
    }
    Ok(())
}

/// The entry at `rel` below the tree `tree` (its id and mode), resolved one component at a time:
/// each entry's mode is checked before it is descended into, so a file standing where a folder
/// of the path goes, however large, is never loaded (docs/spec/git-folder.md).
fn entry_at(repo: &gix::Repository, tree: ObjectId, rel: &str) -> Result<Option<(ObjectId, EntryMode)>, String> {
    let mut parts = rel.split('/').filter(|part| !part.is_empty()).peekable();
    let mut tree = tree;
    while let Some(part) = parts.next() {
        let folder = repo.find_tree(tree).map_err(err)?;
        let decoded = folder.decode().map_err(err)?;
        let Some(entry) = decoded.entries.iter().find(|entry| entry.filename == part.as_bytes()) else { return Ok(None) };
        if parts.peek().is_none() {
            return Ok(Some((entry.oid.to_owned(), entry.mode)));
        }
        if !entry.mode.is_tree() {
            return Ok(None);
        }
        tree = entry.oid.to_owned();
    }
    Ok(None)
}

/// The root tree of a commit, by its id (the tree itself is loaded only to resolve a path).
fn root_tree(repo: &gix::Repository, commit: ObjectId) -> Result<ObjectId, String> {
    Ok(repo.find_commit(commit).map_err(err)?.tree_id().map_err(err)?.detach())
}

/// The document's blobs at a commit (none when the commit does not have its path); in an audio
/// project folder (`audio`) only the owned ones, chosen before any limit or blob is read.
fn at_commit(repo: &gix::Repository, commit: Option<ObjectId>, rel: &str, audio: bool) -> Result<BTreeMap<String, Blob>, String> {
    let mut out = BTreeMap::new();
    let Some(commit) = commit else { return Ok(out) };
    let Some((id, mode)) = entry_at(repo, root_tree(repo, commit)?, rel)? else { return Ok(out) };
    if mode.is_tree() {
        flatten(repo, id, rel, audio, &mut out)?;
    } else if mode.is_blob() {
        out.insert(rel.to_owned(), (id, mode.kind()));
    }
    Ok(out)
}

/// The document's entries the package code writes (not dot-files or dot-folders).
fn visible(rel: &str, blobs: BTreeMap<String, Blob>) -> BTreeMap<String, Blob> {
    blobs.into_iter().filter(|(path, _)| !hidden_name(&below(rel, path))).collect()
}

/// The `mimetype` of an audio project (docs/format/gladaudio.md).
const AUDIO_MIMETYPE: &[u8] = b"application/vnd.gladoffice.audio+zip";

/// Whether a `mimetype` names an audio project, a final LF or CR LF allowed.
fn is_audio(bytes: &[u8]) -> bool {
    let bytes = bytes.strip_suffix(b"\n").map_or(bytes, |line| line.strip_suffix(b"\r").unwrap_or(line));
    bytes == AUDIO_MIMETYPE
}

/// A version's entries of the document that history gives back: in an audio project (its
/// `mimetype` at that version names one) only the owned ones, chosen before the folder is
/// walked, so a file or folder of the user's that git tracks in it is never counted, read,
/// restored or compared; else all the visible ones. The document's own entry is told a file
/// or a folder by its mode: a single file's blob is never loaded here, however large.
fn owned_at(repo: &gix::Repository, commit: Option<ObjectId>, rel: &str) -> Result<BTreeMap<String, Blob>, String> {
    let mut mimetype = None;
    if let Some(commit) = commit {
        if let Some((folder, _)) = entry_at(repo, root_tree(repo, commit)?, rel)?.filter(|(_, mode)| mode.is_tree()) {
            mimetype = entry_at(repo, folder, "mimetype")?.filter(|(_, mode)| mode.is_blob());
        }
    }
    let audio = match mimetype.map(|(id, _)| id) {
        Some(id) if repo.find_header(id).map_err(err)?.size() <= 256 => is_audio(&repo.find_blob(id).map_err(err)?.data),
        _ => false,
    };
    Ok(visible(rel, at_commit(repo, commit, rel, audio)?))
}

/// Whether the document is an audio project folder: its `mimetype` (the save's, else the
/// disk's) names one, a final LF or CR LF allowed.
fn audio_folder(document: &Path, given: Option<&Files>) -> bool {
    match given.and_then(|files| files.iter().find(|(name, _)| name == "mimetype")) {
        Some((_, bytes)) => is_audio(bytes),
        None => document.is_dir() && read_bounded(&document.join("mimetype"), 256).is_ok_and(|bytes| is_audio(&bytes)),
    }
}

/// A name GladOffice owns in an audio project folder (docs/spec/git-folder.md): `mimetype`,
/// `project.json` and `media/<16 hex>.<ext>`; `""` is the document itself (a file before it
/// became a folder). Every other name is the user's and history leaves its entry alone.
fn audio_owned(name: &str) -> bool {
    let media = |file: &str| {
        file.split_once('.').is_some_and(|(stem, ext)| {
            stem.len() == 16
                && stem.bytes().all(|byte| matches!(byte, b'0'..=b'9' | b'a'..=b'f'))
                && (1..=10).contains(&ext.len())
                && ext.bytes().all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
        })
    };
    matches!(name, "" | "mimetype" | "project.json") || name.strip_prefix("media/").is_some_and(media)
}

/// The id and mode of the document's path at a commit, for the log: a mode change is a version.
fn path_id(repo: &gix::Repository, commit: ObjectId, rel: &str) -> Result<Option<(ObjectId, EntryKind)>, String> {
    Ok(entry_at(repo, root_tree(repo, commit)?, rel)?.map(|(id, mode)| (id, mode.kind())))
}

fn now() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|time| time.as_secs())
        .unwrap_or_default();
    format!("{secs} +0000")
}

/// The configured committer, or GladOffice's: for the commit and its reflog alike.
fn committer<'a>(repo: &'a gix::Repository, time: &'a str) -> gix::actor::SignatureRef<'a> {
    let fallback = gix::actor::SignatureRef { name: FALLBACK_NAME.into(), email: "".into(), time };
    repo.committer().and_then(Result::ok).unwrap_or(fallback)
}

/// A commit object of `tree`, written but on no reference yet, with the configured identity
/// or GladOffice's.
fn commit_object(repo: &gix::Repository, message: &str, tree: ObjectId, parent: Option<ObjectId>) -> Result<ObjectId, String> {
    let time = now();
    let committer = committer(repo, &time);
    let author = repo.author().and_then(Result::ok).unwrap_or(committer);
    let commit = gix::objs::Commit {
        message: message.into(),
        tree,
        author: author.into(),
        committer: committer.into(),
        encoding: None,
        parents: parent.into_iter().collect(),
        extra_headers: Default::default(),
    };
    Ok(repo.write_object(&commit).map_err(err)?.detach())
}

/// Move `reference` (through HEAD's symbolic link) from `parent` to `id`; refused when it has
/// moved meanwhile.
fn move_reference(repo: &gix::Repository, reference: &str, id: ObjectId, parent: Option<ObjectId>, message: &str) -> Result<(), String> {
    use gix::refs::transaction::{PreviousValue, RefEdit};
    let expected = match parent {
        Some(parent) => PreviousValue::MustExistAndMatch(gix::refs::Target::Object(parent)),
        None => PreviousValue::MustNotExist,
    };
    let name: gix::refs::FullName = reference.try_into().map_err(err)?;
    let summary = message.lines().next().unwrap_or_default();
    let time = now();
    // the reflog needs a committer too: the same fallback when git's configuration has none
    repo.edit_references_as(
        [RefEdit::update(name, id, expected, format!("commit: {summary}")).with_deref(true)],
        Some(committer(repo, &time)),
    )
    .map_err(err)?;
    Ok(())
}

/// Commit `tree` on a reference other than HEAD (the notes).
fn commit_tree(repo: &gix::Repository, reference: &str, message: &str, tree: ObjectId, parent: Option<ObjectId>) -> Result<ObjectId, String> {
    let id = commit_object(repo, message, tree, parent)?;
    move_reference(repo, reference, id, parent, message)?;
    Ok(id)
}

/// Git's index, read under its lock: a missing index starts empty; one that cannot be read is
/// an error, never replaced.
fn locked_index(repo: &gix::Repository) -> Result<(gix::lock::File, gix::index::File), String> {
    let path = repo.index_path();
    let lock = gix::lock::File::acquire_to_update_resource(
        &path,
        gix::lock::acquire::Fail::AfterDurationWithBackoff(std::time::Duration::from_secs(2)),
        None,
        0,
    )
    .map_err(|error| format!("Cannot lock git's index of the history folder: {}", err(error)))?;
    let index = if path.exists() {
        gix::index::File::at(&path, repo.object_hash(), false, Default::default())
            .map_err(|error| format!("Cannot read git's index of the history folder: {}", err(error)))?
    } else {
        gix::index::File::from_state(gix::index::State::new(repo.object_hash()), path)
    };
    Ok((lock, index))
}

/// The attribute files that can apply to the document: `$GIT_DIR/info/attributes` and every
/// `.gitattributes` from the repository's root down to the document and inside it.
fn attribute_files(repo: &gix::Repository, document: &Path, rel: &str, audio: bool) -> Result<Vec<PathBuf>, String> {
    // git reads `info/attributes` from the common folder (shared by linked worktrees)
    let mut files = vec![repo.common_dir().join("info").join("attributes")];
    let Some(root) = repo.workdir() else { return Ok(files) };
    files.push(root.join(".gitattributes"));
    let mut dir = root.to_path_buf();
    for part in rel.split('/') {
        dir = dir.join(part);
        files.push(dir.join(".gitattributes"));
    }
    // a package's own folders: every folder above a file the commit walks, within its limits
    let mut folders = BTreeSet::new();
    for (path, _, _) in working_files(document, rel, audio)? {
        let mut dir = Path::new(&path).parent();
        while let Some(folder) = dir.filter(|folder| folder.starts_with(rel) && *folder != Path::new(rel)) {
            folders.insert(folder.to_path_buf());
            dir = folder.parent();
        }
    }
    files.extend(folders.into_iter().map(|folder| root.join(folder).join(".gitattributes")));
    Ok(files)
}

/// Refused when any attribute file that can apply to the document mentions `filter` or
/// `working-tree-encoding` at all (docs/spec/git-folder.md, Raw bytes, no programs): such
/// files cannot be kept as their raw bytes. No pattern is matched (git's own attribute parser
/// comes only with the feature that runs filters), and the files are scanned as bytes, so a
/// line in any encoding counts; a file that exists but cannot be read is an error.
fn no_filters(repo: &gix::Repository, document: &Path, rel: &str, audio: bool) -> Result<(), String> {
    for file in attribute_files(repo, document, rel, audio)? {
        // a named pipe (or a device) would keep the open waiting: only a file is read
        match std::fs::metadata(&file) {
            Ok(meta) if !meta.is_file() => return Err(format!("{} is not a file.", file.display())),
            _ => {}
        }
        let bytes = match read_bounded(&file, MAX_ATTRIBUTES) {
            Ok(bytes) => bytes,
            Err(_) if !file.exists() => continue,
            Err(error) => return Err(format!("Cannot read {}: {error}", file.display())),
        };
        let mentions = bytes
            .lines()
            .filter(|line| !line.trim_start().starts_with(b"#"))
            .any(|line| line.contains_str("filter") || line.contains_str("working-tree-encoding"));
        if mentions {
            return Err(FILTERS.into());
        }
    }
    Ok(())
}

/// A path of the last version the save did not write and the disk still has, of any kind (a
/// user's note, a link to one, a folder): not the save's, so its last version stays in the tree
/// and its index entry as it is. The document's own path is always the save's.
fn kept(document: &Path, rel: &str, path: &str) -> bool {
    path != rel && std::fs::symlink_metadata(document.join(below(rel, path))).is_ok()
}

/// The save's own changes against the last version: the paths it wrote with other contents or
/// mode, and the paths the last version held that it did not write and the disk no longer has.
/// A kept path (above) is neither. In an audio project folder (`audio`) `before` holds only the
/// paths GladOffice owns by name, and one the save did not write goes, on disk or not.
fn owned_changes<'a>(
    document: &Path,
    rel: &str,
    before: &'a BTreeMap<String, Blob>,
    after: &'a BTreeMap<String, Blob>,
    audio: bool,
) -> (Vec<&'a String>, Vec<(&'a String, &'a Blob)>) {
    let removed =
        before.keys().filter(|path| !after.contains_key(*path) && (audio || !kept(document, rel, path))).collect();
    let changed = after.iter().filter(|(path, blob)| before.get(*path) != Some(blob)).collect();
    (removed, changed)
}

/// Commit the document's path as its raw bytes: the bytes a save produced (`given`), or the
/// disk's. The commit's id, or None when that snapshot is what HEAD already holds.
fn commit_path(repo: &gix::Repository, document: &Path, rel: &str, message: &str, given: Option<&Files>) -> Result<Option<String>, String> {
    // ownership first: in an audio project folder no file of the user's is ever opened
    let audio = audio_folder(document, given);
    no_filters(repo, document, rel, audio)?;
    // the index lock first, held until HEAD has moved: no other writer of the index between
    // our read and our write, and nothing to put back when HEAD cannot move
    let (mut lock, mut index) = locked_index(repo)?;
    ready(repo, &index, rel)?;
    // the document's own conflicts are git's to finish too
    let folder = format!("{rel}/");
    // only the document's entries: a range found by its prefix, never the whole index
    let mine = index.prefixed_entries_range(rel.as_bytes().as_bstr()).unwrap_or(0..0);
    let conflicted = index.entries()[mine.clone()].iter().any(|entry| {
        let path = entry.path(&index).to_str_lossy();
        entry.stage_raw() != 0 && (path == rel || path.starts_with(&folder))
    });
    if conflicted {
        return Err("The document has unresolved git conflicts: resolve them in git first.".into());
    }
    let parent = tip(repo)?;
    let before = visible(rel, at_commit(repo, parent, rel, audio)?);
    let after = scan(repo, document, rel, &before, &index, true, given, audio)?;
    // only the paths the save owns are compared: a kept note beside them is no change, and an
    // unchanged save neither commits nor touches the index
    let (removed, changed) = owned_changes(document, rel, &before, &after, audio);
    if removed.is_empty() && changed.is_empty() {
        return Ok(None);
    }
    let base = match parent {
        Some(parent) => repo.find_commit(parent).map_err(err)?.tree_id().map_err(err)?.detach(),
        None => repo.empty_tree().id,
    };
    let mut editor = repo.edit_tree(base).map_err(err)?;
    for path in &removed {
        editor.remove(path.as_str()).map_err(err)?;
    }
    for (path, (id, kind)) in &changed {
        editor.upsert(path.as_str(), *kind, *id).map_err(err)?;
    }
    let tree = editor.write().map_err(err)?.detach();
    let id = commit_object(repo, message, tree, parent)?;
    // the index: the document's committed entries replace theirs, and one the last version
    // held that the disk no longer has goes, as does the ZIP file a folder replaces; a file the
    // save kept on disk (not the document's) keeps its entry, staged contents included. Its
    // cached trees no longer match, so they go. A link (or a submodule) the package code never
    // writes stays, as it stays in the tree, unless a committed file now takes its name or
    // its name is now a folder of them, or a folder above it is now a file: one path never
    // has two entries, nor a file and an entry below it. Only the entries under the document's
    // path are looked at, each by its own name and its folders; in an audio folder a path
    // GladOffice does not own keeps its entry.
    let folders: BTreeSet<&str> =
        after.keys().flat_map(|name| name.match_indices('/').map(move |(at, _)| &name[..at])).collect();
    let under_a_file = |path: &str| path.match_indices('/').any(|(at, _)| after.contains_key(&path[..at]));
    let taken = |path: &str| after.contains_key(path) || folders.contains(path);
    let mine = index.prefixed_entries_range(rel.as_bytes().as_bstr()).unwrap_or(0..0);
    index.remove_entries(|at, path, entry| {
        // a tracked file that is now a folder of the document's path
        if rel.as_bytes().strip_prefix(path.as_bytes()).is_some_and(|rest| rest.starts_with(b"/")) {
            return true;
        }
        if !mine.contains(&at) {
            return false;
        }
        // a name that is not UTF-8 is never the document's: its entry stays as staged
        let Ok(path) = path.to_str() else { return false };
        if !(path == rel || path.starts_with(&folder)) {
            return false;
        }
        // below a committed file nothing stays, a tracked dot-entry neither
        if under_a_file(path) {
            return true;
        }
        if hidden_name(&below(rel, path)) {
            return false;
        }
        if taken(path) {
            return true;
        }
        // in an audio folder ownership is by name: an owned entry is the save's (re-added below
        // when the save has it), any other keeps its entry
        if audio {
            return audio_owned(&below(rel, path));
        }
        // a path the save does not own (a file or a link the disk still has) keeps its entry,
        // staged contents included: only one the last version held and the disk no longer has goes
        let file = entry.mode == gix::index::entry::Mode::FILE || entry.mode == gix::index::entry::Mode::FILE_EXECUTABLE;
        file && !kept(document, rel, path) && (before.contains_key(path) || path == rel)
    });
    for (path, (blob, kind)) in &after {
        let mode = if *kind == EntryKind::BlobExecutable {
            gix::index::entry::Mode::FILE_EXECUTABLE
        } else {
            gix::index::entry::Mode::FILE
        };
        index.dangerously_push_entry(Default::default(), *blob, gix::index::entry::Flags::empty(), mode, path.as_bytes().as_bstr());
    }
    index.sort_entries();
    index.remove_tree();
    // the new index is written into its lock file; HEAD moves; only then is the lock file
    // published. If HEAD cannot move, the lock is dropped and the index is as it was.
    index.write_to(&mut lock, Default::default()).map_err(err)?;
    move_reference(repo, "HEAD", id, parent, message)?;
    lock.commit().map_err(|error| {
        format!(
            "The version was made, but git's index of the history folder could not be updated ({}); \
             git status may show the document as changed until its next save.",
            error.error
        )
    })?;
    Ok(Some(id.to_string()))
}

/// A commit's note, from `refs/notes/commits` (flat or fanned out names; none when absent),
/// and whether it is cut short (over the listed
/// length, or not loaded at all over the size limit: a note written elsewhere can be any size).
fn note_of(repo: &gix::Repository, notes_tree: Option<&gix::Tree<'_>>, id: &str) -> Result<(Option<String>, bool), String> {
    let Some(tree) = notes_tree else { return Ok((None, false)) };
    let entry = match tree.lookup_entry_by_path(id).map_err(err)? {
        Some(entry) => Some(entry),
        None => tree.lookup_entry_by_path(format!("{}/{}", &id[..2], &id[2..])).map_err(err)?,
    };
    let Some(entry) = entry else { return Ok((None, false)) };
    if repo.find_header(entry.object_id()).map_err(err)?.size() > MAX_NOTE_BYTES {
        return Ok((Some("…".into()), true));
    }
    let blob = repo.find_blob(entry.object_id()).map_err(err)?;
    let text = blob.data.to_str_lossy();
    let text = text.trim_end();
    Ok(match text.char_indices().nth(MAX_NOTE_CHARS) {
        Some((at, _)) => (Some(format!("{}…", &text[..at])), true),
        None => (Some(text.to_owned()), false),
    })
}

fn notes_tree(repo: &gix::Repository) -> Result<Option<gix::Tree<'_>>, String> {
    let Some(mut reference) = repo.try_find_reference(NOTES).map_err(err)? else { return Ok(None) };
    let commit = reference.peel_to_id().map_err(err)?.detach();
    Ok(Some(repo.find_commit(commit).map_err(err)?.tree().map_err(err)?))
}

/// The commit before `commit` in its history, or None for a first commit and for a shallow
/// clone's boundary (git's `shallow` list), whose parent counts as absent even when another
/// fetched ref brought it: the list, the summary and the notes agree on where history starts.
fn first_parent(repo: &gix::Repository, commit: &gix::Commit<'_>) -> Result<Option<ObjectId>, String> {
    let boundary = repo.shallow_commits().map_err(err)?.is_some_and(|shallow| shallow.contains(&commit.id));
    let parent = commit.parent_ids().next().map(|id| id.detach()).filter(|_| !boundary);
    match parent {
        // outside the shallow list a missing parent is a broken repository, not history's start
        Some(parent) if !repo.has_object(parent) => {
            Err(format!("Version {parent} is missing from git's data: the history folder is damaged."))
        }
        parent => Ok(parent),
    }
}

/// A version by its id, `HEAD` for the last one, and `<id>^` for the one before it (one `^`
/// at most: nothing here recurses on what the page sends).
fn parse_id(repo: &gix::Repository, version: &str) -> Result<ObjectId, String> {
    if let Some(child) = version.strip_suffix('^') {
        if child.ends_with('^') {
            return Err("That version is not one GladOffice names.".into());
        }
        let child = parse_id(repo, child)?;
        let parent = first_parent(repo, &repo.find_commit(child).map_err(err)?)?;
        return parent.ok_or_else(|| "That version is the first one.".into());
    }
    if version == "HEAD" {
        return tip(repo)?.ok_or_else(|| "The history has no version yet.".into());
    }
    let id = ObjectId::from_hex(version.as_bytes()).map_err(err)?;
    repo.find_commit(id).map_err(err)?;
    Ok(id)
}

/// The blobs of a version, checked against the limits by their object headers before any
/// is loaded.
fn within_limits(repo: &gix::Repository, blobs: &[(String, ObjectId)]) -> Result<(), String> {
    if blobs.len() > MAX_ENTRIES {
        return Err("This version is too large to open.".into());
    }
    let mut total = 0u64;
    for (_, blob) in blobs {
        total += repo.find_header(*blob).map_err(err)?.size();
        if total > MAX_BYTES {
            return Err("This version is too large to open.".into());
        }
    }
    Ok(())
}

/// The files framed for the page (docs/spec/git-folder.md, Code): per file a `u32` name
/// length, the name, a `u32` size and the bytes, little-endian; one blob loaded at a time.
fn frame(repo: &gix::Repository, blobs: &[(String, ObjectId)]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    for (name, blob) in blobs {
        let blob = repo.find_blob(*blob).map_err(err)?;
        out.extend_from_slice(&(name.len() as u32).to_le_bytes());
        out.extend_from_slice(name.as_bytes());
        out.extend_from_slice(&(blob.data.len() as u32).to_le_bytes());
        out.extend_from_slice(&blob.data);
    }
    Ok(out)
}

impl GitStore for Gix {
    fn open_or_init(&self, folder: &Path) -> Result<PathBuf, String> {
        if let Some(repo) = around(folder)? {
            return repo.workdir().map(Path::to_path_buf).ok_or_else(|| "That folder's history has no working folder.".into());
        }
        let repo = gix::init(folder).map_err(err)?;
        let attributes = folder.join(".gitattributes");
        // made only when nothing is there: never written through a link, even a dangling one
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&attributes) {
            Ok(mut file) => std::io::Write::write_all(&mut file, GITATTRIBUTES.as_bytes()).map_err(err)?,
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(err(error)),
        }
        // git reads the lines from the file also when the user's global rules ignore it (`.*`):
        // the history then starts with the document's first version
        let index = repo.index_or_empty().map_err(err)?;
        if not_ignored(&repo, &index, [".gitattributes"]).is_ok() {
            commit_path(&repo, &attributes, ".gitattributes", "Start history", None)?;
        }
        Ok(folder.to_path_buf())
    }

    fn usable(&self, folder: &Path, document: &Path, own: Option<&[String]>) -> Result<Option<PathBuf>, String> {
        let (repo, scratch) = match around(start(document)?)? {
            Some(repo) => (repo, None),
            None => future(folder).map(|(repo, scratch)| (repo, Some(scratch)))?,
        };
        let rel = relative(&repo, document)?;
        let audio = audio_folder(document, None);
        no_filters(&repo, document, &rel, audio)?;
        let files: Vec<String> = match own {
            Some(own) => own.iter().filter(|name| !hidden_name(name)).map(|name| format!("{rel}/{name}")).collect(),
            None => working_files(document, &rel, audio)?.into_iter().map(|(path, ..)| path).collect(),
        };
        let index = repo.index_or_empty().map_err(err)?;
        not_ignored(&repo, &index, files.iter().map(String::as_str))?;
        Ok(repo.workdir().filter(|_| scratch.is_none()).map(Path::to_path_buf))
    }

    fn changes(&self, document: &Path, given: &Files) -> Result<Vec<String>, String> {
        let (repo, rel) = open(document)?;
        let audio = audio_folder(document, Some(given));
        let before = visible(&rel, at_commit(&repo, tip(&repo)?, &rel, audio)?);
        let index = repo.index_or_empty().map_err(err)?;
        let after = scan(&repo, document, &rel, &before, &index, false, Some(given), audio)?;
        // the paths the save owns, as its commit compares them: a kept note is no change
        let (removed, changed) = owned_changes(document, &rel, &before, &after, audio);
        let mut changed: Vec<String> = changed.into_iter().map(|(path, _)| below(&rel, path)).collect();
        changed.extend(removed.into_iter().map(|path| below(&rel, path)));
        changed.sort();
        Ok(changed)
    }

    fn commit(&self, document: &Path, message: &str, given: Option<&Files>) -> Result<Option<String>, String> {
        let (repo, rel) = open(document)?;
        if rel != ".gitattributes" {
            update_attributes(&repo)?;
        }
        commit_path(&repo, document, &rel, message, given)
    }

    fn log(&self, document: &Path, limit: usize) -> Result<Vec<Version>, String> {
        let (repo, rel) = open(document)?;
        let Some(tip) = tip(&repo)? else { return Ok(Vec::new()) };
        let notes = notes_tree(&repo)?;
        let mut versions = Vec::new();
        // newest first by commit time, also across a merged branch
        let newest = gix::revision::walk::Sorting::ByCommitTime(gix::traverse::commit::simple::CommitTimeOrder::NewestFirst);
        let walk = repo.rev_walk([tip]).sorting(newest).all().map_err(err)?;
        for info in walk.take(WALK_LIMIT) {
            let info = info.map_err(err)?;
            let own = path_id(&repo, info.id, &rel)?;
            let commit = repo.find_commit(info.id).map_err(err)?;
            let before = match first_parent(&repo, &commit)? {
                Some(parent) => path_id(&repo, parent, &rel)?,
                None => None,
            };
            if own.is_none() || own == before {
                continue;
            }
            let id = info.id.to_string();
            // only the notes of the versions listed are read
            let (note, note_cut) = note_of(&repo, notes.as_ref(), &id)?;
            versions.push(Version {
                time: commit.time().map_err(err)?.seconds * 1000,
                message: commit.message_raw_sloppy().to_str_lossy().lines().next().unwrap_or_default().to_owned(),
                note,
                note_cut,
                id,
            });
            if versions.len() >= limit {
                break;
            }
        }
        Ok(versions)
    }

    fn read(&self, document: &Path, version: &str, entries: Option<&[String]>) -> Result<Vec<u8>, String> {
        let (repo, rel) = open(document)?;
        let id = parse_id(&repo, version)?;
        let wanted: Option<BTreeSet<&str>> = entries.map(|names| names.iter().map(String::as_str).collect());
        let blobs: Vec<(String, ObjectId)> = owned_at(&repo, Some(id), &rel)?
            .into_iter()
            .map(|(path, (blob, _))| (below(&rel, &path), blob))
            .filter(|(name, _)| wanted.as_ref().is_none_or(|wanted| wanted.contains(name.as_str())))
            .collect();
        within_limits(&repo, &blobs)?;
        frame(&repo, &blobs)
    }

    fn compare(&self, document: &Path, version: &str) -> Result<Comparison, String> {
        let (repo, rel) = open(document)?;
        let id = parse_id(&repo, version)?;
        let parent = first_parent(&repo, &repo.find_commit(id).map_err(err)?)?;
        let after = owned_at(&repo, Some(id), &rel)?;
        let before = owned_at(&repo, parent, &rel)?;
        let mut comparison = Comparison::default();
        for (path, blob) in &after {
            match before.get(path) {
                None => comparison.added.push(below(&rel, path)),
                Some(old) if old != blob => comparison.changed.push(below(&rel, path)),
                _ => {}
            }
        }
        comparison.removed = before.keys().filter(|path| !after.contains_key(*path)).map(|path| below(&rel, path)).collect();
        Ok(comparison)
    }

    fn set_note(&self, document: &Path, version: &str, note: &str) -> Result<(), String> {
        let (repo, _) = open(document)?;
        let id = parse_id(&repo, version)?.to_string();
        // only a version its list shows: never another document's commit, nor one on a branch
        // the current history does not hold
        if !self.log(document, crate::git_folder::LOG_LIMIT)?.iter().any(|listed| listed.id == id) {
            return Err("That version is not in this document's history.".into());
        }
        let parent = match repo.try_find_reference(NOTES).map_err(err)? {
            Some(mut reference) => Some(reference.peel_to_id().map_err(err)?.detach()),
            None => None,
        };
        let base = match parent {
            Some(parent) => repo.find_commit(parent).map_err(err)?.tree_id().map_err(err)?.detach(),
            None => repo.empty_tree().id,
        };
        let mut editor = repo.edit_tree(base).map_err(err)?;
        // git may have fanned the name out (`ab/cdef…`); either spelling goes
        editor.remove(id.as_str()).map_err(err)?;
        editor.remove(format!("{}/{}", &id[..2], &id[2..])).map_err(err)?;
        if !note.is_empty() {
            let blob = repo.write_blob(format!("{note}\n")).map_err(err)?.detach();
            editor.upsert(id.as_str(), EntryKind::Blob, blob).map_err(err)?;
        }
        let tree = editor.write().map_err(err)?.detach();
        commit_tree(&repo, NOTES, "Notes added by GladOffice", tree, parent)?;
        Ok(())
    }
}

#[cfg(test)]
#[path = "git_gix_tests.rs"]
mod tests;
