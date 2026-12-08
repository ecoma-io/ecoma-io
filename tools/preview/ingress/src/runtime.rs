use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};
use std::time::Duration;

use crate::config::{self, Config, HostConfig};
use crate::tls::{self, DomainCertResolver};

#[derive(Debug)]
pub struct Upstream {
    pub addr: SocketAddr,
    pub timeout: Duration,
}

#[derive(Debug)]
pub struct HostRoute {
    pub host: String,
    pub latest: Option<Arc<Upstream>>,
    pub dev: Option<Arc<Upstream>>,
    round_robin: AtomicU64,
}

#[derive(Debug, Default)]
pub struct RouteTable {
    exact: HashMap<String, Arc<HostRoute>>,
    wildcards: Vec<(String, Arc<HostRoute>)>,
}

impl RouteTable {
    pub fn lookup(&self, host: &str) -> Option<Arc<HostRoute>> {
        if let Some(r) = self.exact.get(host) {
            return Some(r.clone());
        }
        self.wildcards
            .iter()
            .find(|(p, _)| tls::wildcard_matches(host, p))
            .map(|(_, r)| r.clone())
    }
}

#[derive(Debug)]
pub struct ListenerPlan {
    pub name: String,
    pub addr: SocketAddr,
    pub tls: bool,
    pub tls_cfg: Option<Arc<rustls::ServerConfig>>,
}

#[derive(Debug)]
pub struct EdgePlan {
    pub country: String,
    pub colo: String,
    pub city: Option<String>,
    pub latitude: Option<String>,
    pub longitude: Option<String>,
    pub timezone: Option<String>,
    pub continent: Option<String>,
    pub region: Option<String>,
    pub region_code: Option<String>,
    pub metro_code: Option<String>,
    pub postal_code: Option<String>,
}

#[derive(Debug)]
pub struct RuntimeConfig {
    pub rev: u64,
    pub listeners: Vec<ListenerPlan>,
    pub routes: RouteTable,
    pub edge: Option<Arc<EdgePlan>>,
}

impl RuntimeConfig {
    pub fn listener_by_name(&self, name: &str) -> Option<&ListenerPlan> {
        self.listeners.iter().find(|l| l.name == name)
    }
}

#[derive(Clone)]
pub struct Shared {
    inner: Arc<RwLock<Arc<RuntimeConfig>>>,
}

impl Shared {
    pub fn new(initial: RuntimeConfig) -> Self {
        Self {
            inner: Arc::new(RwLock::new(Arc::new(initial))),
        }
    }

    pub fn snapshot(&self) -> Arc<RuntimeConfig> {
        self.inner.read().expect("config lock").clone()
    }

    pub fn replace(&self, next: RuntimeConfig) {
        *self.inner.write().expect("config lock") = Arc::new(next);
    }
}

pub fn build_runtime(config: &Config, rev: u64) -> Result<RuntimeConfig, String> {
    // Suppression: rustls-deprecated ring provider
    // Why: chọn ring thay vì aws-lc-rs để binary tĩnh không phụ thuộc C toolchain.
    // Safety: ring vẫn là provider TLS 1.3 được bảo trì và audit; PQ key exchange ngoài phạm vi.
    // Scope: chỉ đúng call site này nạp private keys qua ring key provider.
    #[allow(deprecated)]
    let provider = Arc::new(rustls::crypto::ring::default_provider());
    let mut cert_entries: Vec<(Vec<String>, Arc<rustls::sign::CertifiedKey>)> = Vec::new();
    let mut default_cert = None;
    if let Some(tls_config) = &config.tls {
        if let Some(d) = &tls_config.default {
            default_cert = Some(
                tls::load_certified_key(&d.cert, &d.key, &provider)
                    .map_err(|e| format!("tls.default: {e}"))?,
            );
        }
        for (i, entry) in tls_config.certs.iter().enumerate() {
            let key = tls::load_certified_key(&entry.cert, &entry.key, &provider)
                .map_err(|e| format!("tls.certs[{i}]: {e}"))?;
            cert_entries.push((
                entry
                    .domains
                    .iter()
                    .map(|d| d.to_ascii_lowercase())
                    .collect(),
                key,
            ));
        }
    }
    let resolver: Arc<dyn rustls::server::ResolvesServerCert> =
        Arc::new(DomainCertResolver::new(cert_entries, default_cert));

    let mut listeners = Vec::new();
    for l in &config.listeners {
        let addr: SocketAddr = l
            .addr
            .parse()
            .map_err(|_| format!("listener '{}': invalid addr", l.name))?;
        let tls_cfg = if l.tls {
            Some(
                tls::build_server_config(&[b"h2", b"http/1.1"], resolver.clone())
                    .map_err(|e| format!("listener '{}': {e}", l.name))?,
            )
        } else {
            None
        };
        listeners.push(ListenerPlan {
            name: l.name.clone(),
            addr,
            tls: l.tls,
            tls_cfg,
        });
    }

    let mut exact = HashMap::new();
    let mut wildcards = Vec::new();
    for h in &config.hosts {
        let route = build_route(h)?;
        let host = h.host.to_ascii_lowercase();
        if host.starts_with("*.") {
            wildcards.push((host, route));
        } else {
            exact.insert(host, route);
        }
    }

    let edge = config.edge.as_ref().map(|e| {
        Arc::new(EdgePlan {
            country: e.country.clone(),
            colo: e.colo.clone(),
            city: e.city.clone(),
            latitude: e.latitude.clone(),
            longitude: e.longitude.clone(),
            timezone: e.timezone.clone(),
            continent: e.continent.clone(),
            region: e.region.clone(),
            region_code: e.region_code.clone(),
            metro_code: e.metro_code.clone(),
            postal_code: e.postal_code.clone(),
        })
    });

    Ok(RuntimeConfig {
        rev,
        listeners,
        routes: RouteTable { exact, wildcards },
        edge,
    })
}

fn build_route(h: &HostConfig) -> Result<Arc<HostRoute>, String> {
    let build = |u: &Option<config::UpstreamConfig>| -> Result<Option<Arc<Upstream>>, String> {
        u.as_ref()
            .map(|u| {
                let addr: SocketAddr = u.addr.parse().map_err(|_| {
                    format!("host '{}': invalid upstream addr '{}'", h.host, u.addr)
                })?;
                Ok(Arc::new(Upstream {
                    addr,
                    timeout: Duration::from_millis(u.timeout_ms),
                }))
            })
            .transpose()
    };
    Ok(Arc::new(HostRoute {
        host: h.host.to_ascii_lowercase(),
        latest: build(&h.upstreams.latest)?,
        dev: build(&h.upstreams.dev)?,
        round_robin: AtomicU64::new(0),
    }))
}

impl HostRoute {
    pub fn select(&self, requested: Option<&str>) -> Result<Arc<Upstream>, SelectError> {
        let pick = |u: &Option<Arc<Upstream>>| u.clone().ok_or(SelectError::Invalid);
        match requested {
            None => match (&self.latest, &self.dev) {
                (Some(l), Some(d)) => {
                    let n = self.round_robin.fetch_add(1, Ordering::Relaxed);
                    if n.is_multiple_of(2) {
                        Ok(l.clone())
                    } else {
                        Ok(d.clone())
                    }
                }
                (Some(l), None) => Ok(l.clone()),
                (None, Some(d)) => Ok(d.clone()),
                (None, None) => Err(SelectError::Invalid),
            },
            Some("latest") => pick(&self.latest),
            Some("dev") => pick(&self.dev),
            Some(_) => Err(SelectError::Invalid),
        }
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum SelectError {
    Invalid,
}
