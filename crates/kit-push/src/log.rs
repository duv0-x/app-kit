//! Logs: the Workers console on wasm32, stderr elsewhere (wasm-bindgen imports panic off Wasm,
//! and the send loop runs natively in the tests).

pub(crate) fn info(msg: &str) {
    #[cfg(target_arch = "wasm32")]
    worker::console_log!("{msg}");
    #[cfg(not(target_arch = "wasm32"))]
    eprintln!("{msg}");
}

pub(crate) fn error(msg: &str) {
    #[cfg(target_arch = "wasm32")]
    worker::console_error!("{msg}");
    #[cfg(not(target_arch = "wasm32"))]
    eprintln!("{msg}");
}
