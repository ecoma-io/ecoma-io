mod common;

use common::cert_paths;
use preview_ingress::config::{parse_config, validate_config, validate_upstream_addr};

#[test]
fn accepts_ip_literal_upstream_addrs() {
    assert_eq!(validate_upstream_addr("10.0.0.10:9000"), Ok(()));
}

#[test]
fn accepts_dns_hostname_upstream_addrs() {
    assert_eq!(validate_upstream_addr("app:8080"), Ok(()));
    assert_eq!(validate_upstream_addr("[::1]:8443"), Ok(()));
}

#[test]
fn rejects_addrs_without_valid_host_or_port() {
    assert!(validate_upstream_addr("app").is_err());
    assert!(validate_upstream_addr(":8080").is_err());
    assert!(validate_upstream_addr("app:http").is_err());
    assert!(validate_upstream_addr("app:99999").is_err());
    assert!(validate_upstream_addr("a/b:8080").is_err());
}

#[test]
fn validates_hostname_upstreams_through_full_config() {
    let dir = std::env::temp_dir().join("ecoma-ingress-upstream-addr-valid");
    std::fs::create_dir_all(&dir).expect("create temp dir");
    let (cert, key, _leaf) = cert_paths(&dir, &["app.localhost"]);
    let yaml = format!(
        "listeners:\n  - name: https\n    addr: 0.0.0.0:8443\n    tls: true\ntls:\n  default:\n    cert: '{}'\n    key: '{}'\nhosts:\n  - host: 'app.localhost'\n    upstreams:\n      latest:\n        addr: 'app:8080'\n        timeout_ms: 5000\nedge:\n  country: 'VN'\n  colo: 'SGN'\n",
        cert.display(),
        key.display(),
    );

    assert_eq!(
        validate_config(&parse_config(&yaml).expect("parses")),
        Ok(())
    );
}

#[test]
fn rejects_invalid_upstream_addrs_through_full_config() {
    let dir = std::env::temp_dir().join("ecoma-ingress-upstream-addr-invalid");
    std::fs::create_dir_all(&dir).expect("create temp dir");
    let (cert, key, _leaf) = cert_paths(&dir, &["app.localhost"]);
    let yaml = format!(
        "listeners:\n  - name: https\n    addr: 0.0.0.0:8443\n    tls: true\ntls:\n  default:\n    cert: '{}'\n    key: '{}'\nhosts:\n  - host: 'app.localhost'\n    upstreams:\n      latest:\n        addr: 'app:notaport'\n        timeout_ms: 5000\nedge:\n  country: 'VN'\n  colo: 'SGN'\n",
        cert.display(),
        key.display(),
    );

    assert!(validate_config(&parse_config(&yaml).expect("parses")).is_err());
}
