use std::collections::hash_map::DefaultHasher;
use std::collections::HashMap;
use std::hash::{Hash, Hasher};
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;

use tokio::net::TcpListener;
use tokio::sync::{watch, Mutex, Semaphore};

use crate::proxy::Proxy;
use crate::runtime::{RuntimeConfig, Shared};
use crate::server_tcp::serve_tcp;
use crate::{config, runtime};

#[derive(Default)]
pub struct Registry {
    pub tcp: Mutex<HashMap<String, TcpHandle>>,
}

pub struct TcpHandle {
    pub addr: SocketAddr,
    pub removed: watch::Sender<bool>,
}

pub async fn apply_initial(
    registry: &Registry,
    runtime_config: &RuntimeConfig,
    proxy: &Proxy,
    slots: &Arc<Semaphore>,
    keepalive_idle: Duration,
) -> Result<(), String> {
    let mut bound: Vec<(String, TcpListener)> = Vec::new();
    for plan in &runtime_config.listeners {
        if let Ok(listener) = TcpListener::bind(plan.addr).await {
            bound.push((plan.name.clone(), listener));
        } else {
            return Err(format!(
                "failed to bind listener '{}' on {}",
                plan.name, plan.addr
            ));
        }
    }
    let mut tcp_map = registry.tcp.lock().await;
    for (name, listener) in bound {
        let addr = listener.local_addr().map_err(|e| format!("{e}"))?;
        let (removed_tx, removed_rx) = watch::channel(false);
        let plan = runtime_config
            .listener_by_name(&name)
            .ok_or_else(|| "listener vanished".to_string())?;
        tokio::spawn(serve_tcp(
            listener,
            name.clone(),
            plan.tls,
            proxy.clone(),
            slots.clone(),
            keepalive_idle,
            removed_rx,
        ));
        tcp_map.insert(
            name.clone(),
            TcpHandle {
                addr,
                removed: removed_tx,
            },
        );
    }
    Ok(())
}

pub async fn apply_reload(
    registry: &Registry,
    runtime_config: &RuntimeConfig,
    proxy: &Proxy,
    slots: &Arc<Semaphore>,
    keepalive_idle: Duration,
) -> Result<(), String> {
    let mut bound: Vec<(String, TcpListener)> = Vec::new();
    for plan in &runtime_config.listeners {
        let existing = registry.tcp.lock().await.get(&plan.name).map(|h| h.addr);
        match existing {
            Some(addr) if addr == plan.addr => {}
            _ => match TcpListener::bind(plan.addr).await {
                Ok(listener) => bound.push((plan.name.clone(), listener)),
                Err(e) => {
                    for (_, listener) in bound {
                        drop(listener);
                    }
                    return Err(format!(
                        "failed to bind listener '{}' on {}: {e}",
                        plan.name, plan.addr
                    ));
                }
            },
        }
    }
    let mut tcp_map = registry.tcp.lock().await;
    for (name, listener) in bound {
        let addr = listener.local_addr().map_err(|e| format!("{e}"))?;
        let (removed_tx, removed_rx) = watch::channel(false);
        let plan = runtime_config
            .listener_by_name(&name)
            .ok_or_else(|| "listener vanished".to_string())?;
        tokio::spawn(serve_tcp(
            listener,
            name.clone(),
            plan.tls,
            proxy.clone(),
            slots.clone(),
            keepalive_idle,
            removed_rx,
        ));
        if let Some(old) = tcp_map.insert(
            name.clone(),
            TcpHandle {
                addr,
                removed: removed_tx,
            },
        ) {
            let _ = old.removed.send(true);
        }
    }
    let mut names_to_stop: Vec<String> = tcp_map
        .keys()
        .filter(|name| runtime_config.listener_by_name(name).is_none())
        .cloned()
        .collect();
    for name in names_to_stop.drain(..) {
        if let Some(old) = tcp_map.remove(&name) {
            let _ = old.removed.send(true);
        }
    }
    drop(tcp_map);
    Ok(())
}

pub async fn watch_config(
    path: PathBuf,
    interval: Duration,
    shared: Shared,
    registry: Arc<Registry>,
    proxy: Proxy,
    slots: Arc<Semaphore>,
    keepalive_idle: Duration,
) {
    let mut rev = shared.snapshot().rev;
    let mut last = content_hash(&path).await;
    loop {
        tokio::time::sleep(interval).await;
        let current = content_hash(&path).await;
        if current == last {
            continue;
        }
        last = current;
        let yaml = match tokio::fs::read_to_string(&path).await {
            Ok(y) => y,
            Err(e) => {
                eprintln!("[reload] cannot read {}: {e}", path.display());
                continue;
            }
        };
        let parsed = match config::parse_config(&yaml) {
            Ok(c) => c,
            Err(e) => {
                eprintln!("[reload] rejected config: {e}");
                continue;
            }
        };
        if let Err(e) = config::validate_config(&parsed) {
            eprintln!("[reload] rejected config: {e}");
            continue;
        }
        let next_rev = rev + 1;
        let runtime_config = match runtime::build_runtime(&parsed, next_rev) {
            Ok(r) => r,
            Err(e) => {
                eprintln!("[reload] rejected config: {e}");
                continue;
            }
        };
        if let Err(e) =
            apply_reload(&registry, &runtime_config, &proxy, &slots, keepalive_idle).await
        {
            eprintln!("[reload] failed to apply config: {e}; keeping previous config");
            continue;
        }
        rev = next_rev;
        shared.replace(runtime_config);
        eprintln!("[reload] applied config rev {rev}");
    }
}

async fn content_hash(path: &Path) -> Option<u64> {
    match tokio::fs::read(path).await {
        Ok(bytes) => {
            let mut hasher = DefaultHasher::new();
            bytes.hash(&mut hasher);
            Some(hasher.finish())
        }
        Err(_) => None,
    }
}
