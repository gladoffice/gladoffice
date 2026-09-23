mod commands;

use std::sync::Mutex;

use tauri::{Emitter, Manager};

/// File paths handed to the app before the frontend was ready to receive them.
#[derive(Default)]
pub struct LaunchFiles(pub Mutex<Vec<String>>);

/// Keep only arguments that look like PDF files on disk.
pub fn pdf_paths_from_args<I: IntoIterator<Item = String>>(args: I) -> Vec<String> {
    args.into_iter()
        .skip(1)
        .filter(|a| !a.starts_with('-'))
        .filter(|a| {
            let lower = a.to_ascii_lowercase();
            lower.ends_with(".pdf") && std::path::Path::new(a).is_file()
        })
        .collect()
}

fn deliver_files(app: &tauri::AppHandle, files: Vec<String>) {
    if files.is_empty() {
        return;
    }
    // Emit for a running frontend and also queue, so a frontend that is still
    // booting can pick the files up through `get_launch_files`.
    let state = app.state::<LaunchFiles>();
    state.0.lock().unwrap().extend(files.iter().cloned());
    let _ = app.emit("open-files", files);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    env_logger::Builder::from_env(env_logger::Env::default().default_filter_or("info")).init();

    tauri::Builder::default()
        .manage(LaunchFiles::default())
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            deliver_files(app, pdf_paths_from_args(args));
        }))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_store::Builder::default().build())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .invoke_handler(tauri::generate_handler![
            commands::native_jobs::begin_native_job,
            commands::native_jobs::cancel_native_job,
            commands::pdfa::native_capabilities,
            commands::pdfa::pdfa_process,
            commands::scanner::scanner_devices,
            commands::scanner::scanner_scan,
            commands::files::read_file,
            commands::files::write_file,
            commands::launch::get_launch_files,
            commands::libreoffice::detect_libreoffice,
            commands::libreoffice::libreoffice_convert,
            commands::libreoffice::begin_libreoffice_conversion,
            commands::libreoffice::cancel_libreoffice_conversion,
        ])
        .setup(|app| {
            let files = pdf_paths_from_args(std::env::args());
            app.state::<LaunchFiles>().0.lock().unwrap().extend(files);
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building GladOffice PDF")
        .run(|app, event| {
            // macOS delivers double-clicked files through this event, not argv.
            #[cfg(target_os = "macos")]
            if let tauri::RunEvent::Opened { urls } = event {
                let files: Vec<String> = urls
                    .into_iter()
                    .filter_map(|u| u.to_file_path().ok())
                    .map(|p| p.to_string_lossy().into_owned())
                    .collect();
                deliver_files(app, files);
            }
            #[cfg(not(target_os = "macos"))]
            {
                let _ = (app, event);
            }
        });
}
