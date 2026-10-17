// SPDX-License-Identifier: Apache-2.0
//! Remembered AI settings in the operating system's keychain (docs/spec/ai.md, In-app
//! agent: macOS Keychain, Windows Credential Manager, the Secret Service on Linux) instead
//! of the webview's IndexedDB. The webview reaches only GladOffice's own service and only
//! the entries named in `ENTRIES`. Errors are fixed text: a secret never appears in one.
#[cfg(test)]
use std::collections::HashMap;
#[cfg(test)]
use std::sync::Mutex;

use keyring::{Entry, Error};

/// Every entry belongs to this service, the app's identifier.
pub const SERVICE: &str = "com.gladoffice.app";
/// The entries the webview may use: the remembered AI configuration (provider, model and
/// both keys) as one JSON text, so it is replaced or forgotten as a whole.
pub const ENTRIES: [&str; 1] = ["ai-configuration"];
/// UTF-16 units: more than any configuration needs, and within Windows' 2,560-byte
/// credential blob.
pub const MAX_SECRET_UNITS: usize = 1200;

/// Where entries live: the system keychain, or a mock in tests.
pub trait Backend: Send + Sync {
    fn with_entry<R>(
        &self,
        account: &str,
        use_entry: impl FnOnce(&Entry) -> keyring::Result<R>,
    ) -> keyring::Result<R>;
}

pub struct SystemKeychain;

impl Backend for SystemKeychain {
    fn with_entry<R>(
        &self,
        account: &str,
        use_entry: impl FnOnce(&Entry) -> keyring::Result<R>,
    ) -> keyring::Result<R> {
        use_entry(&Entry::new(SERVICE, account)?)
    }
}

fn entry_name(name: &str) -> Result<&'static str, String> {
    ENTRIES
        .iter()
        .find(|entry| **entry == name)
        .copied()
        .ok_or_else(|| "GladOffice keeps no such entry in the system keychain.".into())
}

fn failure(error: Error) -> String {
    match error {
        Error::NoStorageAccess(_) | Error::PlatformFailure(_) => {
            "The system keychain is unavailable or locked.".into()
        }
        Error::TooLong(..) => "The settings are too long for the system keychain.".into(),
        _ => "The system keychain could not be used.".into(),
    }
}

/// The entry's text, or none.
pub fn get(backend: &impl Backend, name: &str) -> Result<Option<String>, String> {
    let account = entry_name(name)?;
    match backend.with_entry(account, |entry| entry.get_password()) {
        Ok(secret) => Ok(Some(secret)),
        Err(Error::NoEntry) => Ok(None),
        Err(error) => Err(failure(error)),
    }
}

/// Store the text, replacing what the entry held.
pub fn set(backend: &impl Backend, name: &str, secret: &str) -> Result<(), String> {
    let account = entry_name(name)?;
    if secret.is_empty() || secret.encode_utf16().count() > MAX_SECRET_UNITS {
        return Err(failure(Error::TooLong(
            account.into(),
            MAX_SECRET_UNITS as u32,
        )));
    }
    backend
        .with_entry(account, |entry| entry.set_password(secret))
        .map_err(failure)
}

/// Remove the entry; one that does not exist is already forgotten.
pub fn delete(backend: &impl Backend, name: &str) -> Result<(), String> {
    let account = entry_name(name)?;
    match backend.with_entry(account, |entry| entry.delete_credential()) {
        Ok(()) | Err(Error::NoEntry) => Ok(()),
        Err(error) => Err(failure(error)),
    }
}

/// keyring's mock credentials, kept per account (a mock entry alone forgets on drop).
#[cfg(test)]
#[derive(Default)]
pub struct MockKeychain(Mutex<HashMap<String, Entry>>);

#[cfg(test)]
impl Backend for MockKeychain {
    fn with_entry<R>(
        &self,
        account: &str,
        use_entry: impl FnOnce(&Entry) -> keyring::Result<R>,
    ) -> keyring::Result<R> {
        let mut entries = self.0.lock().unwrap();
        let entry = entries.entry(account.into()).or_insert_with(|| {
            Entry::new_with_credential(Box::new(keyring::mock::MockCredential::default()))
        });
        use_entry(entry)
    }
}

#[cfg(test)]
impl MockKeychain {
    /// The next call on `account` fails with `error`.
    pub fn fail_next(&self, account: &str, error: Error) {
        self.with_entry(account, |entry| {
            let mock: &keyring::mock::MockCredential =
                entry.get_credential().downcast_ref().unwrap();
            mock.set_error(error);
            Ok(())
        })
        .unwrap();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keychain_entries_round_trip_and_forgetting_twice_is_fine() {
        let keychain = MockKeychain::default();
        assert_eq!(get(&keychain, "ai-configuration"), Ok(None));
        set(&keychain, "ai-configuration", r#"{"apiKey":"k1"}"#).unwrap();
        assert_eq!(
            get(&keychain, "ai-configuration").unwrap().as_deref(),
            Some(r#"{"apiKey":"k1"}"#)
        );
        set(&keychain, "ai-configuration", r#"{"apiKey":"k2"}"#).unwrap();
        assert_eq!(
            get(&keychain, "ai-configuration").unwrap().as_deref(),
            Some(r#"{"apiKey":"k2"}"#)
        );
        delete(&keychain, "ai-configuration").unwrap();
        assert_eq!(get(&keychain, "ai-configuration"), Ok(None));
        delete(&keychain, "ai-configuration").unwrap();
    }

    #[test]
    fn keychain_refuses_entries_it_does_not_keep() {
        let keychain = MockKeychain::default();
        for name in ["", "other", "ai-configuration ", "../ai-configuration"] {
            assert!(get(&keychain, name).is_err());
            assert!(set(&keychain, name, "x").is_err());
            assert!(delete(&keychain, name).is_err());
        }
        assert!(keychain.0.lock().unwrap().is_empty());
    }

    #[test]
    fn keychain_refuses_empty_and_overlong_text() {
        let keychain = MockKeychain::default();
        assert!(set(&keychain, "ai-configuration", "").is_err());
        let long = "é".repeat(MAX_SECRET_UNITS + 1);
        assert_eq!(
            set(&keychain, "ai-configuration", &long),
            Err("The settings are too long for the system keychain.".into())
        );
        set(&keychain, "ai-configuration", &"é".repeat(MAX_SECRET_UNITS)).unwrap();
    }

    #[test]
    fn keychain_failures_are_fixed_text_without_the_secret() {
        let keychain = MockKeychain::default();
        keychain.fail_next(
            "ai-configuration",
            Error::NoStorageAccess("locked: sk-secret".into()),
        );
        let error = set(&keychain, "ai-configuration", "sk-secret").unwrap_err();
        assert_eq!(error, "The system keychain is unavailable or locked.");
        keychain.fail_next(
            "ai-configuration",
            Error::PlatformFailure("dbus sk-secret".into()),
        );
        assert!(!get(&keychain, "ai-configuration")
            .unwrap_err()
            .contains("sk-secret"));
        keychain.fail_next(
            "ai-configuration",
            Error::Invalid("x".into(), "sk-secret".into()),
        );
        assert_eq!(
            delete(&keychain, "ai-configuration").unwrap_err(),
            "The system keychain could not be used."
        );
        // the error was used up: the entry works again
        set(&keychain, "ai-configuration", "ok").unwrap();
    }
}
