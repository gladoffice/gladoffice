// SPDX-License-Identifier: Apache-2.0
//! `GitStore` on gitoxide (docs/spec/git-folder.md, Code): pure Rust, no network, and no
//! program ever run: files are committed as their raw bytes, and a repository whose
//! attributes give the document's paths a filter or a working-tree encoding is refused.
//! A commit holds only the document's path: its tree is HEAD's with that document's entries
//! changed one by one (dot-files and dot-folders, which the package code never writes, stay),
//! git's index takes the same entries under its lock and is written before HEAD moves.
//! Every replacement of what is on disk (Restore) checks first that the disk still holds the
//! bytes it read, and never writes over a path another writer has taken meanwhile.
use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use gix::bstr::ByteSlice;
use gix::objs::tree::EntryKind;
use gix::ObjectId;

use crate::git_folder::{Comparison, Files, GitStore, Version};
use crate::package_folders::{put_back, sibling};

/// Who commits when git's configuration names nobody.
const FALLBACK_NAME: &str = "GladOffice";
const NOTES: &str = "refs/notes/commits";
/// How many commits the log reads at most to find a document's versions.
const WALK_LIMIT: usize = 20_000;
/// The limits a package is read within (docs/spec/quality.md, Malformed files).
const MAX_ENTRIES: usize = 20_000;
const MAX_BYTES: u64 = 2 * 1024 * 1024 * 1024;
const MAX_DEPTH: usize = 64;
/// The words of the errors the shell recognises.
pub const CHANGED: &str = "changed on disk since GladOffice read it";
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
**/*.gladsheet/** text=auto eol=lf
";

pub struct Gix;

fn err(error: impl std::fmt::Display) -> String {
    error.to_string()
}

/// A blob's id and its tree entry kind (a file, or an executable one).
type Blob = (ObjectId, EntryKind);

/// The repository that holds `document`, found from the document's folder (never from inside
/// a package folder), and the document's `/` path in it.
fn open(document: &Path) -> Result<(gix::Repository, String), String> {
    let start = document.parent().ok_or("The document has no folder.")?;
    let repo = gix::discover(start).map_err(err)?;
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

/// What a document holds, as one id (docs/spec/git-folder.md, Code): a single file's blob id;
/// a folder's, the blob id of its lines `<name>\t<blob id>\n` in name order: the baseline the
/// shell checks automatic writes and the conversion against (`git_digest`).
fn digest(repo: &gix::Repository, rel: &str, blobs: &BTreeMap<String, Blob>) -> Result<String, String> {
    if blobs.len() == 1 {
        if let Some((id, _)) = blobs.get(rel) {
            return Ok(id.to_string());
        }
    }
    let lines: String = blobs.iter().map(|(path, (id, _))| format!("{}\t{id}\n", below(rel, path))).collect();
    Ok(blob_id(repo, lines.as_bytes())?.to_string())
}

/// The visible files of `document` (as repository paths under `rel`), with whether each is
/// executable on disk; refused past the limits.
fn working_files(document: &Path, rel: &str) -> Result<Vec<(String, PathBuf, bool)>, String> {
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
        if files.len() >= MAX_ENTRIES || total > MAX_BYTES {
            return Err("The document is too large to keep its history.".into());
        }
        files.push((path, file, executable(&meta)));
        Ok(())
    };
    let meta = match std::fs::symlink_metadata(document) {
        Ok(meta) => meta,
        Err(_) => return Ok(files),
    };
    if meta.is_dir() {
        let mut stack = vec![(document.to_path_buf(), rel.to_owned())];
        while let Some((dir, prefix)) = stack.pop() {
            for entry in std::fs::read_dir(&dir).map_err(err)? {
                let entry = entry.map_err(err)?;
                let name = entry.file_name().to_string_lossy().into_owned();
                if name.starts_with('.') {
                    continue;
                }
                let kind = entry.file_type().map_err(err)?;
                let path = format!("{prefix}/{name}");
                if kind.is_dir() {
                    stack.push((entry.path(), path));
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

/// Where a commit's bytes come from: the disk, or the bytes a save produced (`Given`, by name
/// below the document, `""` for a single file), with the modes of a version to keep (`modes`,
/// a restore's) over the tracked ones.
#[derive(Clone, Copy)]
pub struct Source<'a> {
    pub given: Option<&'a Files>,
    pub modes: Option<&'a BTreeMap<String, Blob>>,
}

impl Source<'_> {
    const DISK: Source<'static> = Source { given: None, modes: None };
}

/// The document's files as blobs, raw bytes (no conversion, no filter), one file in memory at
/// a time. A file keeps the mode `source.modes` gives, else its tracked mode (the index's,
/// else HEAD's); a new one takes the executable bit from disk. `write` stores the blobs
/// `before` does not have.
fn scan(
    repo: &gix::Repository,
    document: &Path,
    rel: &str,
    before: &BTreeMap<String, Blob>,
    index: &gix::index::State,
    write: bool,
    source: Source<'_>,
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
        let kind = source
            .modes
            .and_then(|modes| modes.get(&path).map(|blob| blob.1))
            .or(tracked)
            .or_else(|| before.get(&path).map(|blob| blob.1))
            .unwrap_or(if executable { EntryKind::BlobExecutable } else { EntryKind::Blob });
        if write && before.get(&path).map(|blob| blob.0) != Some(id) {
            repo.write_blob(bytes).map_err(err)?;
        }
        after.insert(path, (id, kind));
        Ok(())
    };
    match source.given {
        Some(files) => {
            for (name, bytes) in files.iter().filter(|(name, _)| !hidden_name(name)) {
                let path = if name.is_empty() { rel.to_owned() } else { format!("{rel}/{name}") };
                add(path, bytes, false)?;
            }
        }
        None => {
            for (path, file, executable) in working_files(document, rel)? {
                add(path, &std::fs::read(&file).map_err(err)?, executable)?;
            }
        }
    }
    Ok(after)
}

/// Every blob below `tree` by its path after `prefix`, refused past the entry limit or a deep
/// nesting while it is read, not after.
fn flatten(repo: &gix::Repository, tree: ObjectId, prefix: &str, out: &mut BTreeMap<String, Blob>) -> Result<(), String> {
    fn walk(repo: &gix::Repository, tree: ObjectId, prefix: &str, depth: usize, out: &mut BTreeMap<String, Blob>) -> Result<(), String> {
        if depth > MAX_DEPTH {
            return Err("This version is too deep to open.".into());
        }
        let tree = repo.find_tree(tree).map_err(err)?;
        for entry in tree.decode().map_err(err)?.entries {
            let name = entry.filename.to_str_lossy();
            let path = if prefix.is_empty() { name.into_owned() } else { format!("{prefix}/{name}") };
            if entry.mode.is_tree() {
                walk(repo, entry.oid.to_owned(), &path, depth + 1, out)?;
            } else if entry.mode.is_blob() {
                if out.len() >= MAX_ENTRIES {
                    return Err("This version is too large to open.".into());
                }
                out.insert(path, (entry.oid.to_owned(), entry.mode.kind()));
            }
        }
        Ok(())
    }
    walk(repo, tree, prefix, 0, out)
}

/// The document's blobs at a commit (none when the commit does not have its path).
fn at_commit(repo: &gix::Repository, commit: Option<ObjectId>, rel: &str) -> Result<BTreeMap<String, Blob>, String> {
    let mut out = BTreeMap::new();
    let Some(commit) = commit else { return Ok(out) };
    let tree = repo.find_commit(commit).map_err(err)?.tree().map_err(err)?;
    let Some(entry) = tree.lookup_entry_by_path(rel).map_err(err)? else { return Ok(out) };
    if entry.mode().is_tree() {
        flatten(repo, entry.object_id(), rel, &mut out)?;
    } else if entry.mode().is_blob() {
        out.insert(rel.to_owned(), (entry.object_id(), entry.mode().kind()));
    }
    Ok(out)
}

/// The document's entries the package code writes (not dot-files or dot-folders).
fn visible(rel: &str, blobs: BTreeMap<String, Blob>) -> BTreeMap<String, Blob> {
    blobs.into_iter().filter(|(path, _)| !hidden_name(&below(rel, path))).collect()
}

/// The id and mode of the document's path at a commit, for the log: a mode change is a version.
fn path_id(repo: &gix::Repository, commit: ObjectId, rel: &str) -> Result<Option<(ObjectId, EntryKind)>, String> {
    let tree = repo.find_commit(commit).map_err(err)?.tree().map_err(err)?;
    Ok(tree.lookup_entry_by_path(rel).map_err(err)?.map(|entry| (entry.object_id(), entry.mode().kind())))
}

fn head(repo: &gix::Repository) -> Option<ObjectId> {
    repo.head_id().ok().map(|id| id.detach())
}

fn now() -> String {
    let secs = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|time| time.as_secs())
        .unwrap_or_default();
    format!("{secs} +0000")
}

/// A commit object of `tree`, written but on no reference yet, with the configured identity
/// or GladOffice's.
fn commit_object(repo: &gix::Repository, message: &str, tree: ObjectId, parent: Option<ObjectId>) -> Result<ObjectId, String> {
    let time = now();
    let fallback = gix::actor::SignatureRef { name: FALLBACK_NAME.into(), email: "".into(), time: &time };
    let author = repo.author().and_then(Result::ok).unwrap_or(fallback);
    let committer = repo.committer().and_then(Result::ok).unwrap_or(fallback);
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
    repo.edit_reference(RefEdit::update(name, id, expected, format!("commit: {summary}")).with_deref(true))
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
    .map_err(|error| format!("The history folder is busy (git's index is locked): {error}"))?;
    let index = if path.exists() {
        gix::index::File::at(&path, repo.object_hash(), false, Default::default())
            .map_err(|error| format!("Cannot read git's index of the history folder: {error}"))?
    } else {
        gix::index::File::from_state(gix::index::State::new(repo.object_hash()), path)
    };
    Ok((lock, index))
}

/// The attribute files that can apply to the document: `$GIT_DIR/info/attributes` and every
/// `.gitattributes` from the repository's root down to the document and inside it.
fn attribute_files(repo: &gix::Repository, document: &Path, rel: &str) -> Vec<PathBuf> {
    let mut files = vec![repo.git_dir().join("info").join("attributes")];
    let Some(root) = repo.workdir() else { return files };
    files.push(root.join(".gitattributes"));
    let mut dir = root.to_path_buf();
    for part in rel.split('/') {
        dir = dir.join(part);
        files.push(dir.join(".gitattributes"));
    }
    // a package's own sub-folders, within the limits
    if document.is_dir() {
        let mut stack = vec![(document.to_path_buf(), 0)];
        while let Some((dir, depth)) = stack.pop() {
            let Ok(entries) = std::fs::read_dir(&dir) else { continue };
            for entry in entries.flatten() {
                let name = entry.file_name().to_string_lossy().into_owned();
                if !name.starts_with('.') && depth < MAX_DEPTH && entry.file_type().is_ok_and(|kind| kind.is_dir()) {
                    files.push(entry.path().join(".gitattributes"));
                    stack.push((entry.path(), depth + 1));
                }
            }
        }
    }
    files
}

/// Refused when any attribute file that can apply to the document mentions `filter` or
/// `working-tree-encoding` at all (docs/spec/git-folder.md, Raw bytes, no programs): such
/// files cannot be kept as their raw bytes. No pattern is matched: git's own attribute
/// parser comes only with the feature that runs filters, so the check stays on the safe side.
fn no_filters(repo: &gix::Repository, document: &Path, rel: &str) -> Result<(), String> {
    for file in attribute_files(repo, document, rel) {
        let Ok(text) = std::fs::read_to_string(&file) else { continue };
        let mentions = text
            .lines()
            .filter(|line| !line.trim_start().starts_with('#'))
            .any(|line| line.contains("filter") || line.contains("working-tree-encoding"));
        if mentions {
            return Err(FILTERS.into());
        }
    }
    Ok(())
}

/// Commit the document's path as its raw bytes, from the disk or from the bytes a save
/// produced (`source`). The commit's id (None when nothing changed) and the blobs committed.
fn commit_path(
    repo: &gix::Repository,
    document: &Path,
    rel: &str,
    message: &str,
    source: Source<'_>,
) -> Result<(Option<String>, BTreeMap<String, Blob>), String> {
    no_filters(repo, document, rel)?;
    // the index lock first: no other writer of the index between our read and our write
    let (mut lock, mut index) = locked_index(repo)?;
    let parent = head(repo);
    let before = visible(rel, at_commit(repo, parent, rel)?);
    let after = scan(repo, document, rel, &before, &index, true, source)?;
    if after == before {
        return Ok((None, after));
    }
    let removed: Vec<&String> = before.keys().filter(|path| !after.contains_key(*path)).collect();
    let changed: Vec<(&String, &Blob)> = after.iter().filter(|(path, blob)| before.get(*path) != Some(blob)).collect();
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
    // the index: the document's visible entries are exactly the committed ones (an entry
    // staged but never committed, such as the ZIP file a folder replaces, goes too); its
    // cached trees no longer match, so they go
    let folder = format!("{rel}/");
    index.remove_entries(|_, path, _| {
        let path = path.to_str_lossy();
        (path == rel || path.starts_with(&folder)) && !hidden_name(&below(rel, &path))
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
    // the index is written first, then HEAD moves; if HEAD cannot move, the index the user had
    // is put back, so no staged change of theirs is lost to a version that was never made
    let previous = std::fs::read(repo.index_path()).ok();
    index.write_to(&mut lock, Default::default()).map_err(err)?;
    lock.commit().map_err(|error| error.error.to_string())?;
    if let Err(error) = move_reference(repo, "HEAD", id, parent, message) {
        match previous {
            Some(bytes) => {
                let _ = crate::write_atomically(&repo.index_path(), &bytes);
            }
            None => {
                let _ = std::fs::remove_file(repo.index_path());
            }
        }
        return Err(error);
    }
    Ok((Some(id.to_string()), after))
}

/// A commit's note, from `refs/notes/commits` (flat or fanned out names); none when absent.
fn note_of(repo: &gix::Repository, notes_tree: Option<&gix::Tree<'_>>, id: &str) -> Result<Option<String>, String> {
    let Some(tree) = notes_tree else { return Ok(None) };
    let entry = match tree.lookup_entry_by_path(id).map_err(err)? {
        Some(entry) => Some(entry),
        None => tree.lookup_entry_by_path(format!("{}/{}", &id[..2], &id[2..])).map_err(err)?,
    };
    let Some(entry) = entry else { return Ok(None) };
    Ok(Some(repo.find_blob(entry.object_id()).map_err(err)?.data.to_str_lossy().trim_end().to_owned()))
}

fn notes_tree(repo: &gix::Repository) -> Result<Option<gix::Tree<'_>>, String> {
    let Some(mut reference) = repo.try_find_reference(NOTES).map_err(err)? else { return Ok(None) };
    let commit = reference.peel_to_id().map_err(err)?.detach();
    Ok(Some(repo.find_commit(commit).map_err(err)?.tree().map_err(err)?))
}

/// A version by its id, `HEAD` for the last one, and `<id>^` for the one before it.
fn parse_id(repo: &gix::Repository, version: &str) -> Result<ObjectId, String> {
    if let Some(child) = version.strip_suffix('^') {
        let child = parse_id(repo, child)?;
        let parent = repo.find_commit(child).map_err(err)?.parent_ids().next().map(|id| id.detach());
        return parent.ok_or_else(|| "That version is the first one.".into());
    }
    if version == "HEAD" {
        return head(repo).ok_or_else(|| "The history has no version yet.".into());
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

/// Write a version's blobs as a new file or folder at `staged` (made new, never one that exists).
fn write_version(repo: &gix::Repository, rel: &str, version: &BTreeMap<String, Blob>, staged: &Path) -> Result<(), String> {
    use std::io::Write;
    fn mode(file: &Path, kind: EntryKind) -> Result<(), String> {
        #[cfg(unix)]
        if kind == EntryKind::BlobExecutable {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(file, std::fs::Permissions::from_mode(0o755)).map_err(err)?;
        }
        let _ = (file, kind);
        Ok(())
    }
    let create = |file: &Path, blob: ObjectId, kind: EntryKind| -> Result<(), String> {
        let data = repo.find_blob(blob).map_err(err)?;
        let mut out = std::fs::OpenOptions::new().write(true).create_new(true).open(file).map_err(err)?;
        out.write_all(&data.data).and_then(|()| out.sync_all()).map_err(err)?;
        mode(file, kind)
    };
    if let Some((blob, kind)) = version.get(rel) {
        return create(staged, *blob, *kind);
    }
    // every name checked before anything is made: none leaves the staging folder
    let files: Vec<(PathBuf, &Blob)> =
        version.iter().map(|(path, blob)| Ok((safe_path(&below(rel, path))?, blob))).collect::<Result<_, String>>()?;
    std::fs::create_dir(staged).map_err(err)?;
    for (name, (blob, kind)) in files {
        let file = staged.join(name);
        if let Some(parent) = file.parent() {
            std::fs::create_dir_all(parent).map_err(err)?;
        }
        create(&file, *blob, *kind)?;
    }
    Ok(())
}

/// A version's entry name as a relative path that stays inside its folder on every system:
/// each part non-empty, not `.` or `..`, with no `\`, `:` or other character Windows reads as
/// a separator, a drive or a device, and not a Windows device name.
fn safe_path(name: &str) -> Result<PathBuf, String> {
    let unsafe_name = || format!("This version has an entry named \"{name}\" that cannot be written safely here.");
    let mut path = PathBuf::new();
    for part in name.split('/') {
        let stem = part.split('.').next().unwrap_or_default().to_ascii_uppercase();
        let device = matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
            || ((stem.starts_with("COM") || stem.starts_with("LPT"))
                && stem.len() == 4
                && stem.as_bytes()[3].is_ascii_digit());
        if part.is_empty()
            || part == "."
            || part == ".."
            || part.ends_with(['.', ' '])
            || part.chars().any(|c| c.is_control() || "\\:<>\"|?*".contains(c))
            || device
        {
            return Err(unsafe_name());
        }
        path.push(part);
    }
    Ok(path)
}

/// The first entry of the document that is neither a plain file nor a folder (a link, a
/// device…), the document itself included: none can be kept in a version or a backup move.
fn irregular(document: &Path) -> Result<Option<String>, String> {
    let meta = match std::fs::symlink_metadata(document) {
        Ok(meta) => meta,
        Err(_) => return Ok(None),
    };
    if !meta.is_dir() {
        return Ok((!meta.is_file()).then(|| document.display().to_string()));
    }
    let mut stack = vec![(document.to_path_buf(), 0)];
    while let Some((dir, depth)) = stack.pop() {
        for entry in std::fs::read_dir(&dir).map_err(err)? {
            let entry = entry.map_err(err)?;
            let kind = entry.file_type().map_err(err)?;
            if kind.is_dir() && depth < MAX_DEPTH {
                stack.push((entry.path(), depth + 1));
            } else if !kind.is_file() {
                return Ok(Some(entry.file_name().to_string_lossy().into_owned()));
            }
        }
    }
    Ok(None)
}

/// Whether a folder holds a dot-file or dot-folder at any depth.
fn has_hidden(dir: &Path) -> Result<bool, String> {
    let mut stack = vec![dir.to_path_buf()];
    while let Some(dir) = stack.pop() {
        for entry in std::fs::read_dir(&dir).map_err(err)? {
            let entry = entry.map_err(err)?;
            if entry.file_name().to_string_lossy().starts_with('.') {
                return Ok(true);
            }
            if entry.file_type().map_err(err)?.is_dir() {
                stack.push(entry.path());
            }
        }
    }
    Ok(false)
}

/// Every dot-file and dot-folder in `from` (at any depth) moved to the same place in `to`.
fn move_hidden(from: &Path, to: &Path) -> Result<(), String> {
    let mut stack = vec![PathBuf::new()];
    while let Some(sub) = stack.pop() {
        for entry in std::fs::read_dir(from.join(&sub)).map_err(err)? {
            let entry = entry.map_err(err)?;
            let name = entry.file_name();
            let inner = sub.join(&name);
            if name.to_string_lossy().starts_with('.') {
                std::fs::create_dir_all(to.join(&sub)).map_err(err)?;
                std::fs::rename(entry.path(), to.join(&inner)).map_err(err)?;
            } else if entry.file_type().map_err(err)?.is_dir() {
                stack.push(inner);
            }
        }
    }
    Ok(())
}

/// The blob id of a file on disk (the `digest` of a single-file document), for the
/// compare-and-swap of a conversion (package_folders.rs).
pub fn file_digest(path: &Path) -> Result<String, String> {
    use std::io::Read;
    // streamed in pieces: a huge file put there by another program never fills memory
    let mut file = std::fs::File::open(path).map_err(err)?;
    let size = file.metadata().map_err(err)?.len();
    let mut hasher = gix::hash::hasher(gix::hash::Kind::Sha1);
    hasher.update(format!("blob {size}\0").as_bytes());
    let mut piece = vec![0u8; 1 << 16];
    let mut read = 0u64;
    loop {
        let count = file.read(&mut piece).map_err(err)?;
        if count == 0 {
            break;
        }
        read += count as u64;
        hasher.update(&piece[..count]);
    }
    if read != size {
        return Err(format!("{} {CHANGED}.", path.display()));
    }
    Ok(hasher.try_finalize().map_err(err)?.to_string())
}

fn remove(path: &Path) {
    let _ = if path.is_dir() { std::fs::remove_dir_all(path) } else { std::fs::remove_file(path) };
}

impl GitStore for Gix {
    fn open_or_init(&self, folder: &Path) -> Result<PathBuf, String> {
        if let Ok(repo) = gix::discover(folder) {
            return repo.workdir().map(Path::to_path_buf).ok_or_else(|| "That folder's history has no working folder.".into());
        }
        let repo = gix::init(folder).map_err(err)?;
        let attributes = folder.join(".gitattributes");
        if !attributes.exists() {
            std::fs::write(&attributes, GITATTRIBUTES).map_err(err)?;
        }
        commit_path(&repo, &attributes, ".gitattributes", "Start history", Source::DISK)?;
        Ok(folder.to_path_buf())
    }

    fn usable(&self, document: &Path) -> Result<(), String> {
        let (repo, rel) = open(document)?;
        no_filters(&repo, document, &rel)
    }

    fn digest(&self, document: &Path) -> Result<String, String> {
        let (repo, rel) = open(document)?;
        let index = repo.index_or_empty().map_err(err)?;
        digest(&repo, &rel, &scan(&repo, document, &rel, &BTreeMap::new(), &index, false, Source::DISK)?)
    }

    fn changes(&self, document: &Path) -> Result<Vec<String>, String> {
        let (repo, rel) = open(document)?;
        let before = visible(&rel, at_commit(&repo, head(&repo), &rel)?);
        let index = repo.index_or_empty().map_err(err)?;
        let after = scan(&repo, document, &rel, &before, &index, false, Source::DISK)?;
        let mut changed: Vec<String> =
            after.iter().filter(|(path, blob)| before.get(*path) != Some(blob)).map(|(path, _)| below(&rel, path)).collect();
        changed.extend(before.keys().filter(|path| !after.contains_key(*path)).map(|path| below(&rel, path)));
        changed.sort();
        Ok(changed)
    }

    fn commit(&self, document: &Path, message: &str, given: Option<&Files>) -> Result<Option<String>, String> {
        let (repo, rel) = open(document)?;
        Ok(commit_path(&repo, document, &rel, message, Source { given, modes: None })?.0)
    }

    fn log(&self, document: &Path, limit: usize) -> Result<Vec<Version>, String> {
        let (repo, rel) = open(document)?;
        let Some(tip) = head(&repo) else { return Ok(Vec::new()) };
        let notes = notes_tree(&repo)?;
        let mut versions = Vec::new();
        for info in repo.rev_walk([tip]).all().map_err(err)?.take(WALK_LIMIT) {
            let info = info.map_err(err)?;
            let own = path_id(&repo, info.id, &rel)?;
            let commit = repo.find_commit(info.id).map_err(err)?;
            let parent = commit.parent_ids().next().map(|id| id.detach());
            let before = match parent {
                Some(parent) => path_id(&repo, parent, &rel)?,
                None => None,
            };
            if own.is_none() || own == before {
                continue;
            }
            let id = info.id.to_string();
            versions.push(Version {
                time: commit.time().map_err(err)?.seconds * 1000,
                message: commit.message_raw_sloppy().to_str_lossy().lines().next().unwrap_or_default().to_owned(),
                // only the notes of the versions listed are read
                note: note_of(&repo, notes.as_ref(), &id)?,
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
        let blobs: Vec<(String, ObjectId)> = visible(&rel, at_commit(&repo, Some(id), &rel)?)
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
        let parent = repo.find_commit(id).map_err(err)?.parent_ids().next().map(|id| id.detach());
        let after = visible(&rel, at_commit(&repo, Some(id), &rel)?);
        let before = visible(&rel, at_commit(&repo, parent, &rel)?);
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

    fn restore(&self, document: &Path, version: &str, before: &str, after: &str) -> Result<Option<String>, String> {
        let (repo, rel) = open(document)?;
        let id = parse_id(&repo, version)?;
        let target = visible(&rel, at_commit(&repo, Some(id), &rel)?);
        let blobs: Vec<(String, ObjectId)> = target.iter().map(|(path, (blob, _))| (path.clone(), *blob)).collect();
        within_limits(&repo, &blobs)?;
        // a folder's own dot-files have nowhere to go in a single file: never dropped
        if document.is_dir() && target.contains_key(&rel) && has_hidden(document)? {
            return Err(format!(
                "{rel} holds files of its own (names starting with a dot); move them out of it before restoring this version."
            ));
        }
        // a link or another special entry cannot be kept in a version or moved with the folder
        if let Some(entry) = irregular(document)? {
            return Err(format!(
                "{rel} holds {entry}, which is not a plain file or folder, so it cannot be kept; move it out of it before restoring."
            ));
        }
        // 1. what is on disk now becomes a version, as its raw bytes, and is what we replace
        let (_, seen) = commit_path(&repo, document, &rel, before, Source::DISK)?;
        let seen = digest(&repo, &rel, &seen)?;
        // 2. the version, written new beside the document
        let staged = sibling(document, "restore")?;
        if let Err(error) = write_version(&repo, &rel, &target, &staged) {
            remove(&staged);
            return Err(error);
        }
        // 3. the document set aside into its backup (kept, never deleted); it must still be
        // what step 1 kept
        let aside = if std::fs::symlink_metadata(document).is_ok() {
            let aside = match crate::package_folders::backup_path(document) {
                Ok(aside) => aside,
                Err(error) => {
                    remove(&staged);
                    return Err(error);
                }
            };
            if let Err(error) = std::fs::rename(document, &aside) {
                remove(&staged);
                return Err(err(error));
            }
            let index = repo.index_or_empty().map_err(err)?;
            let now = scan(&repo, &aside, &rel, &BTreeMap::new(), &index, false, Source::DISK)
                .and_then(|blobs| digest(&repo, &rel, &blobs));
            if now.as_deref() != Ok(seen.as_str()) {
                remove(&staged);
                return Err(match put_back(&aside, document) {
                    Ok(()) => format!("{} {CHANGED}; nothing was replaced.", rel),
                    Err(kept) => kept,
                });
            }
            Some(aside)
        } else {
            // nothing on disk: only when step 1 saw nothing either
            if seen != digest(&repo, &rel, &BTreeMap::new())? {
                remove(&staged);
                return Err(format!("{} {CHANGED}; nothing was replaced.", rel));
            }
            None
        };
        // 4. a folder's dot-files go with it; then the version takes the document's place
        let promoted = (|| {
            if let Some(aside) = &aside {
                if aside.is_dir() && staged.is_dir() {
                    move_hidden(aside, &staged)?;
                }
            }
            crate::package_folders::take_place(&staged, document)
        })();
        if let Err(error) = promoted {
            if let Some(aside) = &aside {
                if aside.is_dir() && staged.is_dir() {
                    let _ = move_hidden(&staged, aside);
                }
                remove(&staged);
                if let Err(kept) = put_back(aside, document) {
                    return Err(format!("{error} {kept}"));
                }
            } else {
                remove(&staged);
            }
            return Err(error);
        }
        // what was set aside stays in its backup (a program writing through a handle it opened
        // before wrote there). 5. The restore is a version of its own, with the version's
        // modes; the version is on disk now, so a failure here is reported, not undone
        let modes = Source { given: None, modes: Some(&target) };
        Ok(commit_path(&repo, document, &rel, after, modes)
            .err()
            .map(|error| format!("The version was restored, but no version of the restore was made: {error}")))
    }

    fn set_note(&self, document: &Path, version: &str, note: &str) -> Result<(), String> {
        let (repo, _) = open(document)?;
        let id = parse_id(&repo, version)?.to_string();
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
