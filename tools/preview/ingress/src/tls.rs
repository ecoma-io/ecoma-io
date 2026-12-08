use std::fs::File;
use std::io::BufReader;
use std::sync::Arc;

use rustls::pki_types::{CertificateDer, PrivateKeyDer};
use rustls::server::{ClientHello, ResolvesServerCert};
use rustls::sign::CertifiedKey;
use rustls::ServerConfig;

pub type BoxError = Box<dyn std::error::Error + Send + Sync>;

pub fn wildcard_matches(host: &str, pattern: &str) -> bool {
    match pattern.strip_prefix("*.") {
        Some(suffix) => match host.strip_suffix(suffix) {
            Some(left) => match left.strip_suffix('.') {
                Some(label) => !label.is_empty() && !label.contains('.'),
                None => false,
            },
            None => false,
        },
        None => host == pattern,
    }
}

pub fn load_certified_key(
    cert_path: &std::path::Path,
    key_path: &std::path::Path,
    provider: &Arc<rustls::crypto::CryptoProvider>,
) -> Result<Arc<CertifiedKey>, BoxError> {
    let certs: Vec<CertificateDer<'static>> =
        rustls_pemfile::certs(&mut BufReader::new(File::open(cert_path)?))
            .collect::<Result<_, _>>()
            .map_err(|e| format!("{}: {e}", cert_path.display()))?;
    if certs.is_empty() {
        return Err(format!("{}: no certificates", cert_path.display()).into());
    }
    let key: PrivateKeyDer<'static> =
        rustls_pemfile::private_key(&mut BufReader::new(File::open(key_path)?))
            .map_err(|e| format!("{}: {e}", key_path.display()))?
            .ok_or_else(|| format!("{}: no private key", key_path.display()))?;
    let signing_key = provider
        .key_provider
        .load_private_key(key)
        .map_err(|e| format!("{}: {e}", key_path.display()))?;
    Ok(Arc::new(CertifiedKey::new(certs, signing_key)))
}

impl std::fmt::Debug for DomainCertResolver {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("DomainCertResolver").finish()
    }
}

pub struct DomainCertResolver {
    exact: std::collections::HashMap<String, Arc<CertifiedKey>>,
    wildcards: Vec<(String, Arc<CertifiedKey>)>,
    default: Option<Arc<CertifiedKey>>,
}

impl DomainCertResolver {
    pub fn new(
        entries: Vec<(Vec<String>, Arc<CertifiedKey>)>,
        default: Option<Arc<CertifiedKey>>,
    ) -> Self {
        let mut exact = std::collections::HashMap::new();
        let mut wildcards = Vec::new();
        for (domains, key) in entries {
            for d in domains {
                if d.starts_with("*.") {
                    wildcards.push((d, key.clone()));
                } else {
                    exact.insert(d, key.clone());
                }
            }
        }
        Self {
            exact,
            wildcards,
            default,
        }
    }

    fn lookup(&self, name: &str) -> Option<Arc<CertifiedKey>> {
        if let Some(k) = self.exact.get(name) {
            return Some(k.clone());
        }
        self.wildcards
            .iter()
            .find(|(p, _)| wildcard_matches(name, p))
            .map(|(_, k)| k.clone())
    }
}

impl ResolvesServerCert for DomainCertResolver {
    fn resolve(&self, hello: ClientHello<'_>) -> Option<Arc<CertifiedKey>> {
        let name = hello.server_name().map(|s| s.to_ascii_lowercase());
        match name.as_deref() {
            Some(n) => self.lookup(n).or_else(|| self.default.clone()),
            None => self.default.clone(),
        }
    }
}

pub fn build_server_config(
    alpn: &[&[u8]],
    resolver: Arc<dyn ResolvesServerCert>,
) -> Result<Arc<ServerConfig>, BoxError> {
    let mut cfg = ServerConfig::builder()
        .with_no_client_auth()
        .with_cert_resolver(resolver);
    cfg.alpn_protocols = alpn.iter().map(|p| p.to_vec()).collect();
    Ok(Arc::new(cfg))
}
