//! The runtime pieces of a Worker: [`FetchTransport`] (`fetch`) and [`crypto_random`]
//! (`crypto.getRandomValues`, so no `getrandom` in the Wasm build).

use worker::wasm_bindgen::JsCast;
use worker::{Fetch, Headers, Method, Request, RequestInit, js_sys};

use crate::send::{MAX_ERROR_LEN, PushRequest, PushTransport};

/// POSTs with the runtime's `fetch`.
pub struct FetchTransport;

impl PushTransport for FetchTransport {
    async fn post(&self, request: PushRequest) -> Result<(u16, String), String> {
        let headers = Headers::new();
        for (k, v) in &request.headers {
            headers.set(k, v).map_err(|e| e.to_string())?;
        }
        let mut init = RequestInit::new();
        init.with_method(Method::Post)
            .with_headers(headers)
            .with_body(Some(
                js_sys::Uint8Array::from(request.body.as_slice()).into(),
            ));
        let req =
            Request::new_with_init(request.endpoint.as_str(), &init).map_err(|e| e.to_string())?;
        let mut resp = Fetch::Request(req)
            .send()
            .await
            .map_err(|e| e.to_string())?;
        let status = resp.status_code();
        let text = if (200..300).contains(&status) {
            String::new()
        } else {
            let t = resp.text().await.unwrap_or_default();
            t.chars().take(MAX_ERROR_LEN).collect()
        };
        Ok((status, text))
    }
}

/// Fills `buf` with `crypto.getRandomValues` of the runtime.
pub fn crypto_random(buf: &mut [u8]) -> Result<(), String> {
    let err = |e: worker::wasm_bindgen::JsValue| format!("crypto.getRandomValues: {e:?}");
    let crypto = js_sys::Reflect::get(&js_sys::global(), &"crypto".into()).map_err(err)?;
    let f: js_sys::Function = js_sys::Reflect::get(&crypto, &"getRandomValues".into())
        .map_err(err)?
        .dyn_into()
        .map_err(err)?;
    let len = u32::try_from(buf.len()).map_err(|_| "crypto_random: length".to_string())?;
    let arr = js_sys::Uint8Array::new_with_length(len);
    f.call1(&crypto, &arr).map_err(err)?;
    arr.copy_to(buf);
    Ok(())
}
