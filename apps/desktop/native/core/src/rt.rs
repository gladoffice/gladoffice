// SPDX-License-Identifier: Apache-2.0
//! The app's one async runtime: the bridge endpoint, AI requests, local agents and the
//! blocking pool native work runs on. The Tauri shell hands it to Tauri at start, so both
//! use the same threads, as they did when it was Tauri's own.
use std::future::Future;
use std::sync::OnceLock;

use tokio::runtime::{Handle, Runtime};
use tokio::task::JoinHandle;

pub fn handle() -> &'static Handle {
    static RUNTIME: OnceLock<Runtime> = OnceLock::new();
    RUNTIME
        .get_or_init(|| {
            tokio::runtime::Builder::new_multi_thread()
                .enable_all()
                .build()
                .expect("the async runtime could not start")
        })
        .handle()
}

pub fn spawn<F: Future<Output: Send + 'static> + Send + 'static>(task: F) -> JoinHandle<F::Output> {
    handle().spawn(task)
}

pub fn spawn_blocking<T: Send + 'static>(work: impl FnOnce() -> T + Send + 'static) -> JoinHandle<T> {
    handle().spawn_blocking(work)
}

/// Not from inside the runtime's own threads, as Tauri's `block_on`.
pub fn block_on<F: Future>(task: F) -> F::Output {
    handle().block_on(task)
}
