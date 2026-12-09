use std::path::PathBuf;

use serde::Deserialize;

const DEFAULT_POLL_INTERVAL_MS: u64 = 2000;
const DEFAULT_MAX_CONNECTIONS: usize = 1024;
const DEFAULT_KEEPALIVE_IDLE_MS: u64 = 30_000;
const DEFAULT_UPSTREAM_TIMEOUT_MS: u64 = 5000;

#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct Config {
    #[serde(default)]
    pub watch: WatchConfig,
    #[serde(default)]
    pub limits: LimitsConfig,
    #[serde(default)]
    pub listeners: Vec<ListenerConfig>,
    #[serde(default)]
    pub tls: Option<TlsConfig>,
    #[serde(default)]
    pub hosts: Vec<HostConfig>,
    #[serde(default)]
    pub edge: Option<EdgeConfig>,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct EdgeConfig {
    pub country: String,
    pub colo: String,
    #[serde(default)]
    pub city: Option<String>,
    #[serde(default)]
    pub latitude: Option<String>,
    #[serde(default)]
    pub longitude: Option<String>,
    #[serde(default)]
    pub timezone: Option<String>,
    #[serde(default)]
    pub continent: Option<String>,
    #[serde(default)]
    pub region: Option<String>,
    #[serde(default)]
    pub region_code: Option<String>,
    #[serde(default)]
    pub metro_code: Option<String>,
    #[serde(default)]
    pub postal_code: Option<String>,
}

#[derive(Deserialize, Debug, Clone, Default)]
#[serde(deny_unknown_fields)]
pub struct WatchConfig {
    pub poll_interval_ms: Option<u64>,
}

#[derive(Deserialize, Debug, Clone, Default)]
#[serde(deny_unknown_fields)]
pub struct LimitsConfig {
    pub max_connections: Option<usize>,
    pub keepalive_idle_ms: Option<u64>,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct ListenerConfig {
    pub name: String,
    pub addr: String,
    #[serde(default = "default_true")]
    pub tls: bool,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct TlsConfig {
    #[serde(default)]
    pub default: Option<CertPair>,
    #[serde(default)]
    pub certs: Vec<CertEntry>,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct CertPair {
    pub cert: PathBuf,
    pub key: PathBuf,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct CertEntry {
    pub domains: Vec<String>,
    pub cert: PathBuf,
    pub key: PathBuf,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct HostConfig {
    pub host: String,
    pub upstreams: UpstreamsConfig,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct UpstreamsConfig {
    pub latest: Option<UpstreamConfig>,
    pub dev: Option<UpstreamConfig>,
}

#[derive(Deserialize, Debug, Clone)]
#[serde(deny_unknown_fields)]
pub struct UpstreamConfig {
    pub addr: String,
    #[serde(default = "default_upstream_timeout_ms")]
    pub timeout_ms: u64,
}

fn default_true() -> bool {
    true
}

fn default_upstream_timeout_ms() -> u64 {
    DEFAULT_UPSTREAM_TIMEOUT_MS
}

impl Config {
    pub fn poll_interval(&self) -> std::time::Duration {
        std::time::Duration::from_millis(
            self.watch
                .poll_interval_ms
                .unwrap_or(DEFAULT_POLL_INTERVAL_MS),
        )
    }

    pub fn max_connections(&self) -> usize {
        self.limits
            .max_connections
            .unwrap_or(DEFAULT_MAX_CONNECTIONS)
    }

    pub fn keepalive_idle(&self) -> std::time::Duration {
        std::time::Duration::from_millis(
            self.limits
                .keepalive_idle_ms
                .unwrap_or(DEFAULT_KEEPALIVE_IDLE_MS),
        )
    }
}

pub fn validate_upstream_addr(addr: &str) -> Result<(), String> {
    let Some((host, port)) = addr.rsplit_once(':') else {
        return Err(format!("invalid addr '{addr}': host:port required"));
    };
    if host.is_empty() || host.contains(['/', ' ', '@']) {
        return Err(format!("invalid addr '{addr}': invalid host"));
    }
    port.parse::<u16>()
        .map_err(|_| format!("invalid addr '{addr}': invalid port"))?;
    Ok(())
}

pub fn parse_config(yaml: &str) -> Result<Config, String> {
    serde_yaml::from_str(yaml).map_err(|e| e.to_string())
}

pub fn validate_config(config: &Config) -> Result<(), String> {
    if config.listeners.is_empty() {
        return Err("at least one listener is required".into());
    }
    if let Some(edge) = &config.edge {
        if edge.country.len() != 2 || !edge.country.chars().all(|c| c.is_ascii_uppercase()) {
            return Err("edge.country must be a two-letter uppercase country code".into());
        }
        if edge.colo.len() != 3 || !edge.colo.chars().all(|c| c.is_ascii_uppercase()) {
            return Err("edge.colo must be a three-letter uppercase data center code".into());
        }
        if let Some(continent) = &edge.continent {
            if continent.len() != 2 || !continent.chars().all(|c| c.is_ascii_uppercase()) {
                return Err("edge.continent must be a two-letter uppercase continent code".into());
            }
        }
        for (name, value) in [
            ("city", &edge.city),
            ("latitude", &edge.latitude),
            ("longitude", &edge.longitude),
            ("timezone", &edge.timezone),
            ("region", &edge.region),
            ("region_code", &edge.region_code),
            ("metro_code", &edge.metro_code),
            ("postal_code", &edge.postal_code),
        ] {
            if let Some(v) = value {
                if v.trim().is_empty() {
                    return Err(format!("edge.{name} must not be empty"));
                }
            }
        }
    }
    let mut names = std::collections::HashSet::new();
    let mut addrs = std::collections::HashSet::new();
    for l in &config.listeners {
        if l.name.is_empty() {
            return Err("listener name must not be empty".into());
        }
        if !names.insert(l.name.as_str()) {
            return Err(format!("duplicate listener name '{}'", l.name));
        }
        let addr: std::net::SocketAddr = l
            .addr
            .parse()
            .map_err(|_| format!("listener '{}': invalid addr '{}'", l.name, l.addr))?;
        if !addrs.insert(addr) {
            return Err(format!("duplicate listener addr '{}'", l.addr));
        }
    }
    let tls_enabled = config.listeners.iter().any(|l| l.tls);
    let tls = match (&config.tls, tls_enabled) {
        (None, true) => return Err("tls certificates are required for tls listeners".into()),
        (None, false) => return Ok(()),
        (Some(t), _) => t,
    };
    if tls.default.is_none() && tls.certs.is_empty() {
        return Err("tls section requires 'default' or at least one 'certs' entry".into());
    }
    let mut seen_domains = std::collections::HashSet::new();
    if let Some(d) = &tls.default {
        validate_cert_pair(d, "tls.default")?;
    }
    for (i, entry) in tls.certs.iter().enumerate() {
        validate_cert_paths(&entry.cert, &entry.key, &format!("tls.certs[{i}]"))?;
        if entry.domains.is_empty() {
            return Err(format!("tls.certs[{i}]: domains must not be empty"));
        }
        for dom in &entry.domains {
            let d = dom.to_ascii_lowercase();
            if !valid_domain_pattern(&d) {
                return Err(format!("tls.certs[{i}]: invalid domain '{dom}'"));
            }
            if !seen_domains.insert(d) {
                return Err(format!("tls.certs[{i}]: duplicate domain '{dom}'"));
            }
        }
    }
    if config.hosts.is_empty() {
        return Err("at least one host is required".into());
    }
    let mut seen_hosts = std::collections::HashSet::new();
    for h in &config.hosts {
        let host = h.host.to_ascii_lowercase();
        if !valid_domain_pattern(&host) {
            return Err(format!("host '{}': invalid host pattern", h.host));
        }
        if !seen_hosts.insert(host) {
            return Err(format!("duplicate host '{}'", h.host));
        }
        if h.upstreams.latest.is_none() && h.upstreams.dev.is_none() {
            return Err(format!(
                "host '{}': at least one upstream is required",
                h.host
            ));
        }
        for (label, u) in [("latest", &h.upstreams.latest), ("dev", &h.upstreams.dev)] {
            if let Some(u) = u {
                validate_upstream_addr(&u.addr)
                    .map_err(|e| format!("host '{}' upstream {label}: {e}", h.host))?;
                if u.timeout_ms == 0 || u.timeout_ms > 600_000 {
                    return Err(format!(
                        "host '{}' upstream {label}: timeout_ms must be in 1..=600000",
                        h.host
                    ));
                }
            }
        }
    }
    let w = &config.watch;
    if let Some(ms) = w.poll_interval_ms {
        if !(50..=600_000).contains(&ms) {
            return Err("watch.poll_interval_ms must be in 50..=600000".into());
        }
    }
    let l = &config.limits;
    if let Some(n) = l.max_connections {
        if n == 0 || n > 100_000 {
            return Err("limits.max_connections must be in 1..=100000".into());
        }
    }
    if let Some(ms) = l.keepalive_idle_ms {
        if !(50..=600_000).contains(&ms) {
            return Err("limits.keepalive_idle_ms must be in 50..=600000".into());
        }
    }
    Ok(())
}

fn validate_cert_pair(pair: &CertPair, what: &str) -> Result<(), String> {
    validate_cert_paths(&pair.cert, &pair.key, what)
}

fn validate_cert_paths(
    cert: &std::path::Path,
    key: &std::path::Path,
    what: &str,
) -> Result<(), String> {
    if !cert.is_file() {
        return Err(format!("{what}: cert file not found"));
    }
    if !key.is_file() {
        return Err(format!("{what}: key file not found"));
    }
    Ok(())
}

pub fn valid_domain_pattern(domain: &str) -> bool {
    if domain.is_empty() {
        return false;
    }
    if let Some(rest) = domain.strip_prefix("*.") {
        !rest.is_empty() && !rest.contains('*')
    } else {
        !domain.contains('*')
    }
}
