// SPDX-License-Identifier: Apache-2.0
//! The git layer on repositories the git program made and left in the states a user's can be in
//! (docs/spec/git-folder.md, Repositories a save leaves alone). Each one is in a temporary
//! folder, and git reads no configuration of the machine.
use super::*;

/// Run git in `dir`: whether it succeeded, and what it printed.
fn try_git(dir: &Path, args: &[&str]) -> (bool, String) {
    let out = std::process::Command::new("git")
        .args(["-c", "protocol.file.allow=always", "-c", "core.autocrlf=false"])
        // a hint is no change of the user's
        .args(["-c", "advice.sparseIndexExpanded=false"])
        .args(args)
        .current_dir(dir)
        .env("GIT_CEILING_DIRECTORIES", std::env::temp_dir())
        .env("GIT_CONFIG_GLOBAL", if cfg!(windows) { "NUL" } else { "/dev/null" })
        .env("GIT_CONFIG_NOSYSTEM", "1")
        .env("GIT_EDITOR", "true")
        .env("GIT_AUTHOR_NAME", "Test")
        .env("GIT_AUTHOR_EMAIL", "t@example.com")
        .env("GIT_COMMITTER_NAME", "Test")
        .env("GIT_COMMITTER_EMAIL", "t@example.com")
        .output()
        .expect("git is installed");
    (out.status.success(), format!("{}{}", String::from_utf8_lossy(&out.stdout), String::from_utf8_lossy(&out.stderr)))
}

fn git(dir: &Path, args: &[&str]) -> String {
    let (done, text) = try_git(dir, args);
    assert!(done, "git {args:?}: {text}");
    text.trim_end().to_owned()
}

/// A repository of the git program with a package folder and a note committed on `main`.
fn repository(name: &str) -> (PathBuf, PathBuf) {
    let dir = temp(name);
    git(&dir, &["init", "-q", "-b", "main"]);
    let document = dir.join("report.gladdoc");
    write(&document.join("mimetype"), "application/vnd.gladoffice.document+zip");
    write(&document.join("text/document.gdt"), "first\n");
    write(&dir.join("notes.txt"), "notes\n");
    git(&dir, &["add", "."]);
    git(&dir, &["commit", "-q", "-m", "First"]);
    (dir, document)
}

/// The document saved with `text`: written to disk, then its version.
fn save(document: &Path, text: &str) -> Result<Option<String>, String> {
    write(&document.join("text/document.gdt"), text);
    Gix.commit(document, "Save: report.gladdoc", Some(&saved(document)))
}

/// A save now is refused with `reason`, and git sees exactly what it saw before it, but for the
/// file the save wrote.
fn refused(dir: &Path, document: &Path, reason: &str) {
    let seen = || {
        let index = std::fs::read(dir.join(git(dir, &["rev-parse", "--git-path", "index"]))).unwrap();
        (try_git(dir, &["rev-parse", "HEAD"]), git(dir, &["for-each-ref"]), index)
    };
    let before = seen();
    let error = save(document, "refused\n").unwrap_err();
    assert!(error.contains(reason), "{error}");
    assert!(seen() == before, "HEAD, the branches and the index stay");
    assert_eq!(std::fs::read_to_string(document.join("text/document.gdt")).unwrap(), "refused\n", "the save stays");
}

#[test]
fn a_version_git_reads_back_leaves_the_users_own_changes_alone() {
    for config in ["index.version=4", "core.splitIndex=true", "index.skipHash=true", "core.untrackedCache=true"] {
        let (dir, document) = repository(&format!("forms-{}", config.replace(['.', '='], "-")));
        let (key, value) = config.split_once('=').unwrap();
        git(&dir, &["config", key, value]);
        write(&dir.join("staged.txt"), "staged\n");
        write(&dir.join("intent.txt"), "intent\n");
        git(&dir, &["add", "staged.txt"]);
        git(&dir, &["add", "-N", "intent.txt"]);
        git(&dir, &["update-index", "--skip-worktree", "notes.txt"]);
        git(&dir, &["update-index", "--force-write-index"]);
        let id = save(&document, "second\n").unwrap().unwrap();
        assert_eq!(git(&dir, &["rev-parse", "main"]), id, "{config}");
        assert_eq!(git(&dir, &["show", "--format=", "--name-only", "HEAD"]), "report.gladdoc/text/document.gdt", "{config}");
        assert_eq!(git(&dir, &["status", "--porcelain"]), " A intent.txt\nA  staged.txt", "{config}");
        assert!(git(&dir, &["ls-files", "-v"]).contains("S notes.txt"), "{config}");
        assert_eq!(git(&dir, &["fsck", "--strict"]), "", "{config}");
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

#[test]
fn a_save_on_no_branch_makes_no_version_and_its_history_is_still_read() {
    let (dir, document) = repository("detached");
    git(&dir, &["checkout", "-q", "--detach"]);
    refused(&dir, &document, "detached HEAD");
    assert_eq!(messages(&document), ["First"]);
    git(&dir, &["checkout", "-q", "main"]);
    assert!(save(&document, "second\n").unwrap().is_some());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_save_makes_no_version_while_git_is_in_the_middle_of_its_work() {
    let (dir, document) = repository("under-way");
    // another branch changes the note too, so each of these stops at a conflict in it
    git(&dir, &["checkout", "-q", "-b", "other"]);
    write(&dir.join("notes.txt"), "theirs\n");
    git(&dir, &["commit", "-q", "-am", "Theirs"]);
    git(&dir, &["checkout", "-q", "main"]);
    write(&dir.join("notes.txt"), "ours\n");
    git(&dir, &["commit", "-q", "-am", "Ours"]);
    write(&dir.join("notes.txt"), "ours again\n");
    git(&dir, &["commit", "-q", "-am", "Again"]);
    for (begin, end) in [
        (vec!["merge", "other"], vec!["merge", "--abort"]),
        (vec!["rebase", "other"], vec!["rebase", "--abort"]),
        (vec!["cherry-pick", "other"], vec!["cherry-pick", "--abort"]),
        (vec!["revert", "--no-edit", "HEAD~1"], vec!["revert", "--abort"]),
    ] {
        assert!(!try_git(&dir, &begin).0, "{begin:?} stops at a conflict");
        refused(&dir, &document, "merge or rebase");
        git(&dir, &["checkout", "-q", "--", "report.gladdoc"]);
        git(&dir, &end);
    }
    git(&dir, &["bisect", "start", "HEAD", "HEAD~2"]);
    refused(&dir, &document, "merge or rebase");
    git(&dir, &["checkout", "-q", "--", "report.gladdoc"]);
    git(&dir, &["bisect", "reset"]);
    assert!(save(&document, "second\n").unwrap().is_some());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_document_in_a_submodule_keeps_its_history_there_once_on_a_branch() {
    let (inner, _) = repository("submodule-inner");
    let outer = temp("submodule-outer");
    git(&outer, &["init", "-q", "-b", "main"]);
    git(&outer, &["submodule", "add", "-q", inner.to_str().unwrap(), "part"]);
    git(&outer, &["commit", "-q", "-m", "Part"]);
    let (part, document) = (outer.join("part"), outer.join("part/report.gladdoc"));
    let id = save(&document, "second\n").unwrap().unwrap();
    assert_eq!(git(&part, &["rev-parse", "main"]), id);
    assert_eq!(git(&outer, &["diff", "--cached", "--name-only"]), "", "nothing is staged around it");
    // as a fresh clone has it: `submodule update` checks out a commit, on no branch
    git(&outer, &["submodule", "update", "-q"]);
    refused(&part, &document, "detached HEAD");
    for folder in [&inner, &outer] {
        std::fs::remove_dir_all(folder).unwrap();
    }
}

#[test]
fn a_folder_that_is_a_repository_of_its_own_never_joins_the_one_around_it() {
    let (inner, _) = repository("own-inner");
    let outer = temp("own-outer");
    git(&outer, &["init", "-q", "-b", "main"]);
    git(&outer, &["submodule", "add", "-q", inner.to_str().unwrap(), "part"]);
    git(&outer, &["submodule", "add", "-q", inner.to_str().unwrap(), "deck.gladdoc"]);
    git(&outer, &["commit", "-q", "-m", "Parts"]);
    // the document is the submodule
    assert!(usable(&outer.join("deck.gladdoc")).is_err());
    refused(&outer, &outer.join("deck.gladdoc"), "repository of its own");
    // a submodule that is not checked out: only its entry is there
    git(&outer, &["submodule", "deinit", "-q", "-f", "part"]);
    let document = outer.join("part/report.gladdoc");
    write(&document.join("mimetype"), "application/vnd.gladoffice.document+zip");
    refused(&outer, &document, "part is a git submodule");
    for folder in [&inner, &outer] {
        std::fs::remove_dir_all(folder).unwrap();
    }
}

#[test]
fn a_document_left_out_of_a_sparse_checkout_makes_no_version() {
    let (dir, document) = repository("sparse");
    write(&dir.join("kept/file.txt"), "kept\n");
    write(&dir.join("away/deck.svg"), "<svg/>");
    git(&dir, &["add", "."]);
    git(&dir, &["commit", "-q", "-m", "More"]);
    git(&dir, &["sparse-checkout", "set", "--cone", "--sparse-index", "kept"]);
    // one in the checkout keeps history, and the folded folders stay folded
    let kept = dir.join("kept/file.txt");
    write(&kept, "second\n");
    assert!(Gix.commit(&kept, "Save", None).unwrap().is_some());
    assert_eq!(git(&dir, &["ls-files", "--sparse"]), "away/\nkept/file.txt\nnotes.txt\nreport.gladdoc/");
    assert_eq!(git(&dir, &["status", "--porcelain"]), "");
    assert_eq!(git(&dir, &["fsck", "--strict"]), "");
    write(&document.join("mimetype"), "application/vnd.gladoffice.document+zip");
    refused(&dir, &document, "sparse-checkout");
    let deck = dir.join("away/deck.svg");
    write(&deck, "<svg></svg>");
    assert!(Gix.commit(&deck, "Save", None).unwrap_err().contains("away is left out"));
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_tracked_file_that_became_a_folder_above_the_document_leaves_the_index() {
    let (dir, _) = repository("above");
    std::fs::remove_file(dir.join("notes.txt")).unwrap();
    let deck = dir.join("notes.txt/deck.svg");
    write(&deck, "<svg/>");
    assert!(Gix.commit(&deck, "Save", None).unwrap().is_some());
    assert!(git(&dir, &["ls-files"]).starts_with("notes.txt/deck.svg\n"));
    assert_eq!(git(&dir, &["status", "--porcelain"]), "");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_repository_that_cannot_be_read_never_gets_another_inside_it() {
    let sha256 = temp("unread-sha256");
    git(&sha256, &["init", "-q", "--object-format=sha256"]);
    let config = temp("unread-config");
    git(&config, &["init", "-q"]);
    write(&config.join(".git/config"), "[core\n");
    let mut folders = vec![(sha256, "cannot read"), (config, "cannot read")];
    let reftable = temp("unread-reftable");
    // git before 2.45 has no such form
    if try_git(&reftable, &["init", "-q", "--ref-format=reftable"]).0 {
        folders.push((reftable, "reftable"));
    }
    for (dir, reason) in folders {
        let inner = dir.join("inner");
        write(&inner.join("a.svg"), "<svg/>");
        for folder in [&dir, &inner] {
            let error = Gix.open_or_init(folder).unwrap_err();
            assert!(error.contains(reason), "{error}");
        }
        assert!(!inner.join(".git").exists() && !inner.join(".gitattributes").exists());
        assert!(Gix.commit(&inner.join("a.svg"), "Save", None).is_err());
        assert!(!dir.join(".git/index").exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}

#[test]
fn a_branch_that_cannot_be_read_never_starts_a_new_history() {
    let (dir, document) = repository("branch");
    let branch = dir.join(".git/refs/heads/main");
    // a power cut can leave the file empty
    for damaged in ["", "garbage\n"] {
        std::fs::write(&branch, damaged).unwrap();
        assert!(save(&document, "second\n").unwrap_err().contains("current branch"));
        assert!(Gix.log(&document, 5).unwrap_err().contains("current branch"), "never shown as no history");
        assert_eq!(std::fs::read_to_string(&branch).unwrap(), damaged, "left for git to repair");
    }
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_refused_version_says_why() {
    let (dir, document) = repository("why");
    std::fs::write(dir.join(".git/index.lock"), "").unwrap();
    refused(&dir, &document, "index.lock");
    std::fs::remove_file(dir.join(".git/index.lock")).unwrap();
    std::fs::write(dir.join(".git/refs/heads/main.lock"), "").unwrap();
    refused(&dir, &document, "main.lock");
    std::fs::remove_file(dir.join(".git/refs/heads/main.lock")).unwrap();
    std::fs::rename(dir.join(".git"), dir.join("moved")).unwrap();
    assert!(save(&document, "second\n").unwrap_err().contains("history of this folder is gone"));
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_packed_repository_and_a_real_worktree_take_versions() {
    let (dir, document) = repository("packed");
    git(&dir, &["gc", "-q"]);
    let id = save(&document, "second\n").unwrap().unwrap();
    let tree = temp("packed-tree");
    git(&dir, &["worktree", "add", "-q", "-b", "side", tree.to_str().unwrap()]);
    let side = save(&tree.join("report.gladdoc"), "side\n").unwrap().unwrap();
    assert_eq!(git(&dir, &["rev-parse", "main", "side", "side^"]), format!("{id}\n{side}\n{id}"));
    assert_eq!(git(&tree, &["status", "--porcelain"]), "");
    assert_eq!(git(&dir, &["fsck", "--strict"]), "");
    for folder in [&dir, &tree] {
        std::fs::remove_dir_all(folder).unwrap();
    }
}

#[test]
fn a_large_file_is_kept_whole() {
    let (dir, _) = repository("large");
    let sound = dir.join("take.wav");
    let bytes: Vec<u8> = (0..12u32 << 20).map(|at| (at.wrapping_mul(2_654_435_761) >> 24) as u8).collect();
    std::fs::write(&sound, &bytes).unwrap();
    let id = Gix.commit(&sound, "Save: take.wav", Some(&vec![(String::new(), bytes.clone())])).unwrap().unwrap();
    assert!(read(&sound, &id) == [(String::new(), bytes)]);
    assert_eq!(git(&dir, &["status", "--porcelain"]), "");
    std::fs::remove_dir_all(&dir).unwrap();
}

/// Each path written, then committed when git itself would take it and refused when git ignores
/// it, with nothing of it in git's data; whether git ignored each.
fn as_git_ignores(dir: &Path, paths: &[&str]) -> Vec<bool> {
    let mut ignored = Vec::new();
    for path in paths {
        let file = dir.join(path);
        write(&file, &format!("the text of {path}\n"));
        let (ignores, _) = try_git(dir, &["check-ignore", "-q", "--", path]);
        assert_eq!(usable(&file).is_err(), ignores, "{path}: turning on");
        let given = saved(&file);
        assert_eq!(Gix.changes(&file, &given).is_err(), ignores, "{path}: changes");
        match Gix.commit(&file, "Save", Some(&given)) {
            Ok(version) => assert!(version.is_some() && !ignores, "{path}: git ignores it"),
            Err(error) => {
                assert!(ignores && error.contains("git ignores"), "{path}: {error}");
                assert_eq!(git(dir, &["ls-files", "--", path]), "", "{path}");
                let id = git(dir, &["hash-object", "--", path]);
                assert!(!try_git(dir, &["cat-file", "-e", &id]).0, "{path} is in git's data");
            }
        }
        ignored.push(ignores);
    }
    ignored
}

#[test]
fn a_file_git_ignores_is_never_committed_by_gits_own_rules() {
    let (dir, _) = repository("ignored");
    let rules = "# c\n*.tmp\n/private/\n!private/x/ok.svg\nbuild/\n*.gladdoc/\nsp\\ \ntrail   \n\\#hash\nd?.svg\nz/**/q.svg\n[a-c]x.svg\n";
    write(&dir.join(".gitignore"), rules);
    write(&dir.join("a/.gitignore"), "*.svg\n!yes.svg\nkeep/*\n!keep/me.svg\n");
    write(&dir.join("a/b/.gitignore"), "\u{feff}*.bom\r\n*.crlf\r\n");
    write(&dir.join(".git/info/exclude"), "excl.svg\n");
    let global = temp("ignored-global").join("rules");
    write(&global, "glob.svg\n!excl.svg\n");
    git(&dir, &["config", "core.excludesFile", global.to_str().unwrap()]);
    let mut paths = vec![
        "one.svg", "one.tmp", "private/x/ok.svg", "private/n.svg", "build/n.svg", "d.gladdoc/n.txt", "sp", "trail",
        "#hash", "d1.svg", "z/q.svg", "z/a/b/q.svg", "ax.svg", "dx.svg", "a/no.svg", "a/yes.svg", "a/b/yes.svg",
        "a/b/keep/me.svg", "a/b/keep/yes.svg", "a/keep/me.svg", "a/b/f.bom", "a/b/f.crlf", "excl.svg", "glob.svg",
        "a/excl.svg", "A.TMP",
    ];
    // Windows drops a space at the end of a name
    if !cfg!(windows) {
        paths.push("sp ");
    }
    let ignored = as_git_ignores(&dir, &paths);
    assert!(ignored.contains(&true) && ignored.contains(&false));
    for folder in [&dir, global.parent().unwrap()] {
        std::fs::remove_dir_all(folder).unwrap();
    }
}

/// A document folder in `dir`, with the files macOS and Windows leave in it and in its folders.
fn strays(dir: &Path) -> PathBuf {
    let document = dir.join("report.gladdoc");
    write(&document.join("mimetype"), "application/vnd.gladoffice.document+zip");
    write(&document.join("text/document.gdt"), "first\n");
    for name in [".DS_Store", "Thumbs.db", "text/.DS_Store", "text/Thumbs.db"] {
        write(&document.join(name), "the system's\n");
    }
    document
}

/// History turned on as the app does; `own`: the files the document's format lists.
fn enable(folder: &Path, document: &Path, own: Option<&[&str]>) -> Result<String, String> {
    let own: Option<Vec<String>> = own.map(|own| own.iter().map(|name| name.to_string()).collect());
    let folders = crate::git_folder::GitFolders::new(None, Box::new(Gix));
    folders.enable(folder.to_str().unwrap(), document.to_str().unwrap(), own.as_deref())
}

#[test]
fn an_ignored_file_that_is_not_the_documents_is_left_out_of_the_version() {
    let (dir, _) = repository("ignored-stray");
    git(&dir, &["rm", "-r", "-q", "--cached", "."]);
    git(&dir, &["commit", "-q", "-m", "None"]);
    write(&dir.join(".gitignore"), "Thumbs.db\n.DS_Store\n*.bak\n");
    let document = strays(&dir);
    write(&document.join("old.bak"), "a copy\n");
    write(&document.join("media/photo.png"), "a photo\n");
    let own = ["mimetype", "text/document.gdt", "media/photo.png"];
    enable(&dir, &document, Some(&own)).unwrap();
    Gix.commit(&document, "Save", None).unwrap().unwrap();
    let kept = "report.gladdoc/media/photo.png\nreport.gladdoc/mimetype\nreport.gladdoc/text/document.gdt";
    assert_eq!(git(&dir, &["ls-files"]), kept);
    let id = git(&dir, &["hash-object", "--", "report.gladdoc/Thumbs.db"]);
    assert!(!try_git(&dir, &["cat-file", "-e", &id]).0, "nor in git's data");
    // a save hands over the document's files alone: a version each time
    let given = |text: &str| -> Files {
        own.iter().map(|name| (name.to_string(), if *name == own[1] { text.into() } else { std::fs::read(document.join(name)).unwrap() })).collect()
    };
    for text in ["second\n", "third\n"] {
        assert_eq!(Gix.changes(&document, &given(text)).unwrap(), [own[1]]);
        assert!(Gix.commit(&document, "Save", Some(&given(text))).unwrap().is_some());
    }
    assert_eq!(git(&dir, &["ls-files"]), kept);
    // one of its own files ignored: refused, in a folder with a version or not
    let other = dir.join("other");
    let document = strays(&other);
    write(&document.join("media/photo.png"), "a photo\n");
    write(&other.join(".gitignore"), "media/\n");
    let error = enable(&dir, &document, Some(&own)).unwrap_err();
    assert!(error.contains("git ignores other/report.gladdoc/media/photo.png"), "{error}");
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_refusal_to_turn_on_makes_nothing() {
    let dir = temp("refused-new");
    let document = strays(&dir);
    let names = || {
        let mut names: Vec<_> = std::fs::read_dir(&dir).unwrap().map(|entry| entry.unwrap().file_name()).collect();
        names.sort();
        names
    };
    for (file, text, reason) in [
        (".gitignore", "/report.gladdoc/\n", "git ignores report.gladdoc/mimetype"),
        (".gitattributes", "*.gdt filter=mark\n", FILTERS),
    ] {
        write(&dir.join(file), text);
        let before = names();
        let error = enable(&dir, &document, Some(&["mimetype", "text/document.gdt"])).unwrap_err();
        assert!(error.contains(reason), "{error}");
        assert_eq!(names(), before, "nothing is made");
        assert_eq!(std::fs::read_to_string(dir.join(file)).unwrap(), text);
        std::fs::remove_file(dir.join(file)).unwrap();
    }
    enable(&dir, &document, Some(&["mimetype", "text/document.gdt"])).unwrap();
    assert!(dir.join(".git").is_dir() && dir.join(".gitattributes").is_file());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn the_default_global_ignore_file_is_read() {
    const CHILD: &str = "GLADOFFICE_TEST_GLOBAL_IGNORE";
    if std::env::var_os(CHILD).is_some() {
        let (dir, _) = repository("global-ignore");
        assert_eq!(as_git_ignores(&dir, &["secret.svg", "open.svg"]), [true, false]);
        // a new history folder starts all the same when the format lines' file is ignored
        let fresh = temp("global-ignore-new");
        Gix.open_or_init(&fresh).unwrap();
        assert_eq!(as_git_ignores(&fresh, &["secret.svg", "open.svg"]), [true, false]);
        assert_eq!(git(&fresh, &["ls-files"]), "open.svg");
        // turned on in a folder without a repository: what macOS and Windows leave stops nothing,
        // and a document the global file ignores leaves none behind
        let new = temp("global-ignore-enable");
        let document = strays(&new);
        write(&new.join("secret.svg"), "<svg/>");
        assert!(enable(&new, &new.join("secret.svg"), None).unwrap_err().contains("git ignores secret.svg"));
        assert!(!new.join(".git").exists() && !new.join(".gitattributes").exists());
        enable(&new, &document, Some(&["mimetype", "text/document.gdt"])).unwrap();
        Gix.commit(&document, "Save", None).unwrap().unwrap();
        assert_eq!(git(&new, &["ls-files"]), "report.gladdoc/mimetype\nreport.gladdoc/text/document.gdt");
        for folder in [&dir, &fresh, &new] {
            std::fs::remove_dir_all(folder).unwrap();
        }
        return;
    }
    // this test again in a process of its own: the home folder is the whole process's
    let home = temp("global-home");
    write(&home.join(".config/git/ignore"), "secret.svg\n.gitattributes\n.DS_Store\nThumbs.db\n");
    for config in [None, Some(home.join(".config"))] {
        let mut child = std::process::Command::new(std::env::current_exe().unwrap());
        child.args(["--exact", "git_gix::tests::states::the_default_global_ignore_file_is_read"]);
        child.env(CHILD, "1").env("HOME", &home).env("USERPROFILE", &home).env_remove("XDG_CONFIG_HOME");
        if let Some(config) = config {
            child.env("XDG_CONFIG_HOME", config);
        }
        let out = child.output().unwrap();
        let text = String::from_utf8_lossy(&out.stdout);
        assert!(out.status.success() && text.contains("1 passed"), "{text}");
    }
    std::fs::remove_dir_all(&home).unwrap();
}

#[tokio::test]
async fn settings_for_the_folders_place_count_when_history_is_turned_on() {
    const CHILD: &str = "GLADOFFICE_TEST_PLACE";
    if std::env::var_os(CHILD).is_some() {
        // `includeIf "gitdir:placed/"` (below) holds for the real repository alone
        let dir = temp("place");
        let folder = dir.join("placed");
        let document = strays(&folder);
        write(&document.join("media/photo.png"), "a photo\n");
        let own = ["mimetype", "text/document.gdt", "media/photo.png"];
        let error = enable(&folder, &document, Some(&own)).unwrap_err();
        assert!(error.contains("git ignores report.gladdoc/media/photo.png"), "{error}");
        // the first version asks again: never one without a file of the document's
        let folders = std::sync::Arc::new(crate::git_folder::GitFolders::new(None, Box::new(Gix)));
        let grants = crate::Grants::default();
        grants.grant_folder(folder.to_str().unwrap());
        let path = document.to_string_lossy().into_owned();
        let own = || Some(own.map(str::to_owned).to_vec());
        let rules = PathBuf::from(std::env::var_os("HOME").unwrap()).join("work.ignore");
        write(&rules, "Thumbs.db\n");
        folders.enable(folder.to_str().unwrap(), &path, own().as_deref()).unwrap();
        write(&rules, "Thumbs.db\n*.png\n");
        let first = || crate::git_folder::git_commit(&folders, &grants, path.clone(), "Save".into(), own(), &[]);
        let error = first().await.unwrap_err();
        assert!(error.contains("git ignores report.gladdoc/media/photo.png"), "{error}");
        write(&rules, "Thumbs.db\n");
        assert!(first().await.unwrap().is_some());
        let kept = "report.gladdoc/media/photo.png\nreport.gladdoc/mimetype\nreport.gladdoc/text/document.gdt";
        assert_eq!(git(&folder, &["ls-files", "report.gladdoc"]), kept);
        // no temporary folder to ask git's rules in: the reason says so
        let fresh = dir.join("fresh");
        write(&fresh.join("a.svg"), "<svg/>");
        for name in ["TMPDIR", "TMP", "TEMP"] {
            std::env::set_var(name, dir.join("missing"));
        }
        let error = enable(&fresh, &fresh.join("a.svg"), None).unwrap_err();
        assert!(error.contains("temporary folder"), "{error}");
        std::fs::remove_dir_all(&dir).unwrap();
        return;
    }
    let home = temp("place-home");
    write(&home.join(".gitconfig"), "[includeIf \"gitdir:placed/\"]\npath=work.inc\n");
    write(&home.join("work.inc"), "[core]\nexcludesFile=~/work.ignore\n");
    write(&home.join("work.ignore"), "*.png\n");
    let mut child = std::process::Command::new(std::env::current_exe().unwrap());
    child.args(["--exact", "git_gix::tests::states::settings_for_the_folders_place_count_when_history_is_turned_on"]);
    let out = child.env(CHILD, "1").env("HOME", &home).env("USERPROFILE", &home).output().unwrap();
    let text = String::from_utf8_lossy(&out.stdout);
    assert!(out.status.success() && text.contains("1 passed"), "{text}");
    std::fs::remove_dir_all(&home).unwrap();
}

#[test]
fn a_relative_ignore_file_is_read_from_the_working_folder() {
    let (dir, _) = repository("ignored-relative");
    write(&dir.join("own-rules"), "rel.svg\n");
    git(&dir, &["config", "core.excludesFile", "own-rules"]);
    assert_eq!(as_git_ignores(&dir, &["rel.svg", "a/rel.svg", "open.svg"]), [true, true, false]);
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn turning_on_around_a_repository_that_holds_the_document_makes_no_other() {
    let dir = temp("around");
    let inner = dir.join("inner");
    write(&inner.join("a.svg"), "<svg/>");
    git(&inner, &["init", "-q"]);
    let root = enable(&dir, &inner.join("a.svg"), None).unwrap();
    assert!(Path::new(&root).ends_with("inner"), "{root}");
    assert!(!dir.join(".git").exists() && !dir.join(".gitattributes").exists());
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_tracked_file_stays_tracked_when_git_would_ignore_it() {
    let (dir, _) = repository("ignored-tracked");
    write(&dir.join(".gitignore"), "*.svg\n");
    let deck = dir.join("deck.svg");
    write(&deck, "one\n");
    assert!(Gix.commit(&deck, "Save", None).is_err());
    git(&dir, &["add", "-f", "deck.svg"]);
    assert!(Gix.commit(&deck, "Save", None).unwrap().is_some());
    write(&deck, "two\n");
    assert!(usable(&deck).is_ok());
    assert!(Gix.commit(&deck, "Save", None).unwrap().is_some());
    // taken out of the index it is untracked for git, though the last version still has it
    git(&dir, &["rm", "-q", "--cached", "deck.svg"]);
    write(&deck, "three\n");
    assert!(Gix.commit(&deck, "Save", None).unwrap_err().contains("git ignores deck.svg"));
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn a_document_folder_with_an_ignored_file_makes_no_version() {
    let (dir, document) = repository("ignored-part");
    write(&dir.join(".gitignore"), "media/\n");
    assert!(save(&document, "second\n").unwrap().is_some(), "none of its files is ignored");
    write(&document.join("media/photo.png"), "a photo\n");
    refused(&dir, &document, "git ignores report.gladdoc/media/photo.png");
    // a whole folder git ignores
    write(&dir.join(".gitignore"), "drafts/\n*.glad/\n");
    for name in ["drafts/b.gladdoc", "deck.glad"] {
        let other = dir.join(name);
        write(&other.join("mimetype"), "application/vnd.gladoffice.document+zip");
        refused(&dir, &other, "git ignores");
    }
    std::fs::remove_dir_all(&dir).unwrap();
}

#[test]
fn the_format_lines_never_take_an_edit_of_the_users_along() {
    let (dir, document) = project("lines");
    let attributes = dir.join(".gitattributes");
    let old: String = GITATTRIBUTES.lines().filter(|line| !line.contains("gladaudio")).map(|line| format!("{line}\n")).collect();
    write(&attributes, &old);
    Gix.commit(&attributes, "Old settings", None).unwrap();
    // an edit of the user's, on disk or staged, waits for the user's own commit
    let edited = format!("{old}*.psd binary\n");
    write(&attributes, &edited);
    save(&document, "one\n").unwrap();
    git(&dir, &["add", ".gitattributes"]);
    write(&attributes, &old);
    save(&document, "two\n").unwrap();
    assert_eq!(std::fs::read_to_string(&attributes).unwrap(), old);
    assert_eq!(messages(&attributes), ["Old settings", "Start history"]);
    assert_eq!(git(&dir, &["show", ":.gitattributes"]), edited.trim_end(), "still staged");
    // a save refused in a merge leaves the file as it was
    git(&dir, &["reset", "-q", "--hard"]);
    write(&dir.join(".git/MERGE_HEAD"), &format!("{}\n", git(&dir, &["rev-parse", "HEAD"])));
    refused(&dir, &document, "merge");
    assert_eq!(std::fs::read_to_string(&attributes).unwrap(), old);
    std::fs::remove_file(dir.join(".git/MERGE_HEAD")).unwrap();
    // then the lines come, in a version of their own
    save(&document, "three\n").unwrap();
    assert_eq!(messages(&attributes)[0], ATTRIBUTES_UPDATED);
    assert_eq!(git(&dir, &["status", "--porcelain"]), "");
    std::fs::remove_dir_all(&dir).unwrap();
}
