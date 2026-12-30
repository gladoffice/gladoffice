// SPDX-License-Identifier: Apache-2.0
//! The mobile app (docs/spec/mobile.md). This plugin tells the page it runs in the mobile app, keeps
//! remembered AI settings in the Android Keystore through the app's Kotlin plugin
//! (gen/android/app/src/main/java/com/gladoffice/app/KeychainPlugin.kt), saves through the
//! system's document picker with its Kotlin plugin `DocumentPlugin` (documents.rs), and
//! hands reqwest's certificate checks the JVM they need on Android. On iOS the keychain commands
//! use the system keychain through keyring, as on macOS.
use tauri::plugin::{Builder, TauriPlugin};
use tauri::Wry;

/// What `isTauriMobile()` and `tauriMobileSystem()` of @gladoffice/platform read; editor
/// frames read the top window's.
#[cfg(target_os = "android")]
const PAGE_FLAG: &str = "Object.defineProperty(window, '__GLADOFFICE_MOBILE__', { value: 'android' });";
#[cfg(not(target_os = "android"))]
const PAGE_FLAG: &str = "Object.defineProperty(window, '__GLADOFFICE_MOBILE__', { value: 'ios' });";

pub fn init() -> TauriPlugin<Wry> {
    Builder::new("gladoffice-mobile")
        .js_init_script(PAGE_FLAG)
        .setup(|_app, _api| {
            // The plugins' commands are not in any capability: the page reaches them only
            // through keychain_* (lib.rs), which check the entry names and sizes first, and
            // pick_save_document and write_document.
            #[cfg(target_os = "android")]
            {
                use tauri::Manager;
                let _ = crate::fetch::CERTIFICATE_CHECKS.set(android::certificate_checks);
                let plugin = _api.register_android_plugin("com.gladoffice.app", "KeychainPlugin")?;
                _app.manage(crate::Keychain(std::sync::Arc::new(android::DeviceKeychain(plugin))));
                let documents = _api.register_android_plugin("com.gladoffice.app", "DocumentPlugin")?;
                // Android's own no_backup folder: documents never go into the phone's backup
                let kept = _app.path().app_data_dir()?.join("no_backup/saves");
                let documents = crate::documents::Documents(std::sync::Arc::new(documents), kept);
                documents.finish_saves();
                _app.manage(documents);
            }
            Ok(())
        })
        .build()
}

#[cfg(target_os = "android")]
mod android {
    use std::sync::OnceLock;

    use serde::{Deserialize, Serialize};
    use tauri::plugin::{mobile::PluginInvokeError, PluginHandle};
    use tauri::Wry;

    use crate::keychain::{plugin_failure, Backend, Failure};

    /// The Kotlin plugin: each entry encrypted with a key that never leaves the Keystore.
    pub struct DeviceKeychain(pub PluginHandle<Wry>);

    #[derive(Serialize)]
    struct Args<'a> {
        name: &'a str,
        #[serde(skip_serializing_if = "Option::is_none")]
        secret: Option<&'a str>,
    }

    #[derive(Deserialize)]
    struct Read {
        #[serde(default)]
        secret: Option<String>,
    }

    fn refused(error: PluginInvokeError) -> Failure {
        match error {
            PluginInvokeError::InvokeRejected(response) => plugin_failure(response.code.as_deref()),
            _ => Failure::Other,
        }
    }

    impl Backend for DeviceKeychain {
        fn read(&self, account: &str) -> Result<Option<String>, Failure> {
            let args = Args { name: account, secret: None };
            let read: Read = self.0.run_mobile_plugin("read", args).map_err(refused)?;
            Ok(read.secret)
        }
        fn write(&self, account: &str, secret: &str) -> Result<(), Failure> {
            let args = Args { name: account, secret: Some(secret) };
            self.0.run_mobile_plugin::<()>("write", args).map_err(refused)
        }
        fn remove(&self, account: &str) -> Result<(), Failure> {
            let args = Args { name: account, secret: None };
            self.0.run_mobile_plugin::<()>("remove", args).map_err(refused)
        }
    }

    /// rustls-platform-verifier asks Android's own trust manager, through the JVM, about
    /// each certificate; it needs the app's context once, before the first HTTPS request.
    pub fn certificate_checks() -> Result<(), String> {
        static READY: OnceLock<bool> = OnceLock::new();
        let ready = *READY.get_or_init(|| {
            let android = ndk_context::android_context();
            // SAFETY: tao set both pointers up in the activity's onCreate, before Rust ran;
            // the VM and the application context live as long as the process.
            let vm = unsafe { jni::JavaVM::from_raw(android.vm().cast()) };
            vm.attach_current_thread(|env| -> Result<(), jni::errors::Error> {
                let context = unsafe { jni::objects::JObject::from_raw(env, android.context().cast()) };
                rustls_platform_verifier::android::init_with_env(env, context)
            })
            .is_ok()
        });
        if ready {
            Ok(())
        } else {
            Err("The provider could not be reached.".into())
        }
    }
}
