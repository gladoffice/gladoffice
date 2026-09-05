use tauri::State;

use crate::LaunchFiles;

/// Drain the files the OS asked us to open before the frontend was listening.
#[tauri::command]
pub fn get_launch_files(state: State<'_, LaunchFiles>) -> Vec<String> {
    std::mem::take(&mut *state.0.lock().unwrap())
}

#[cfg(test)]
mod tests {
    use crate::pdf_paths_from_args;

    #[test]
    fn keeps_only_existing_pdf_paths() {
        let dir = std::env::temp_dir();
        let pdf = dir.join("otp-launch-test.pdf");
        std::fs::write(&pdf, b"%PDF-1.4").unwrap();
        let args = vec![
            "app".to_string(),
            "--flag".to_string(),
            pdf.to_string_lossy().into_owned(),
            dir.join("missing.pdf").to_string_lossy().into_owned(),
            "notes.txt".to_string(),
        ];
        let out = pdf_paths_from_args(args);
        assert_eq!(out, vec![pdf.to_string_lossy().into_owned()]);
        std::fs::remove_file(pdf).unwrap();
    }
}
