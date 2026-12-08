pub mod config;
pub mod proxy;
pub mod runtime;
pub mod server_tcp;
pub mod tls;
pub mod watcher;

use std::collections::HashMap;
use std::net::SocketAddr;
use std::path::PathBuf;
use std::sync::Arc;

use tokio::sync::{oneshot, Semaphore};

pub use proxy::Proxy;
pub use runtime::{RuntimeConfig, Shared};

pub type BoxError = Box<dyn std::error::Error + Send + Sync>;

#[derive(Debug, Clone)]
pub struct Ready {
    pub tcp: HashMap<String, SocketAddr>,
}

pub fn install_crypto() {
    // Suppression: rustls-deprecated ring provider
    // Why: chọn ring thay vì aws-lc-rs để binary tĩnh không phụ thuộc C toolchain.
    // Safety: ring vẫn là provider TLS 1.3 được bảo trì và audit; PQ key exchange ngoài phạm vi.
    // Scope: chỉ đúng call site này cài crypto provider toàn process.
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
}

pub async fn run(config_path: PathBuf, ready: oneshot::Sender<Ready>) -> Result<(), BoxError> {
    install_crypto();
    let yaml = tokio::fs::read_to_string(&config_path)
        .await
        .map_err(|e| format!("cannot read {}: {e}", config_path.display()))?;
    let parsed = config::parse_config(&yaml).map_err(|e| format!("invalid config: {e}"))?;
    config::validate_config(&parsed).map_err(|e| format!("invalid config: {e}"))?;
    let runtime_config =
        runtime::build_runtime(&parsed, 1).map_err(|e| format!("invalid config: {e}"))?;
    let shared = Shared::new(runtime_config);
    let proxy = Proxy::new(shared.clone());
    let slots = Arc::new(Semaphore::new(parsed.max_connections()));
    let registry = Arc::new(watcher::Registry::default());
    watcher::apply_initial(
        &registry,
        &shared.snapshot(),
        &proxy,
        &slots,
        parsed.keepalive_idle(),
    )
    .await?;
    let mut ready_msg = Ready {
        tcp: HashMap::new(),
    };
    {
        let tcp = registry.tcp.lock().await;
        for (name, handle) in tcp.iter() {
            ready_msg.tcp.insert(name.clone(), handle.addr);
        }
    }
    let _ = ready.send(ready_msg);
    watcher::watch_config(
        config_path,
        parsed.poll_interval(),
        shared,
        registry,
        proxy,
        slots,
        parsed.keepalive_idle(),
    )
    .await;
    Ok(())
}
