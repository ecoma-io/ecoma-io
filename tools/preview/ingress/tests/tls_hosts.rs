mod common;

use common::*;
use http::StatusCode;

fn base_yaml(latest: &str, dev: Option<&str>) -> String {
    let dev_block = match dev {
        Some(d) => format!("      dev:\n        addr: \"{d}\"\n        timeout_ms: 2000\n"),
        None => String::new(),
    };
    format!(
        "watch:
  poll_interval_ms: 100
listeners:
  - name: edge
    addr: \"0.0.0.0:0\"
    tls: true
hosts:
  - host: \"app.test\"
    upstreams:
      latest:
        addr: \"{latest}\"
        timeout_ms: 2000
{dev_block}  - host: \"*.preview.test\"
    upstreams:
      latest:
        addr: \"{latest}\"
        timeout_ms: 2000
"
    )
}

fn cert_entry(domains: &[&str], cert: &std::path::Path, key: &std::path::Path) -> String {
    let listed = domains
        .iter()
        .map(|d| format!("        - \"{d}\"\n"))
        .collect::<String>();
    format!(
        "    - domains:\n{listed}      cert: \"{}\"\n      key: \"{}\"\n",
        cert.display(),
        key.display()
    )
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn serves_exact_domain_certificate_and_routes_over_tls() {
    let latest = spawn_upstream("latest", 0, StatusCode::OK).await;
    let dev = spawn_upstream("dev", 0, StatusCode::OK).await;
    let config = TempConfig::new("tls-exact", "pending");
    let dir = config.path.parent().expect("dir").to_path_buf();
    let (cert, key, leaf) = cert_paths(&dir, &["app.test"]);
    let yaml = format!(
        "{}tls:\n  certs:\n{}",
        base_yaml(&latest.addr.to_string(), Some(&dev.addr.to_string())),
        cert_entry(&["app.test"], &cert, &key)
    );
    config.write(&yaml);
    let proxy = spawn_proxy_config(config).await;
    let addr = listener_addr(&proxy.ready, "edge");
    let client = tls_client(addr, "app.test", tls_client_config(&[b"http/1.1"], &leaf));

    let r = get(&client, addr, "app.test", "/", Some("latest")).await;
    assert_eq!(r.status, StatusCode::OK);
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "latest");

    let r = get(&client, addr, "app.test", "/", Some("dev")).await;
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "dev");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn serves_wildcard_certificate_per_hostname_by_sni() {
    let latest = spawn_upstream("latest", 0, StatusCode::OK).await;
    let config = TempConfig::new("tls-wildcard", "pending");
    let dir = config.path.parent().expect("dir").to_path_buf();
    let (exact_cert, exact_key, exact_leaf) = cert_paths(&dir, &["app.test"]);
    let (wild_cert, wild_key, wild_leaf) = cert_paths(&dir, &["*.preview.test"]);
    let yaml = format!(
        "{}tls:\n  certs:\n{}{}",
        base_yaml(&latest.addr.to_string(), None),
        cert_entry(&["app.test"], &exact_cert, &exact_key),
        cert_entry(&["*.preview.test"], &wild_cert, &wild_key)
    );
    config.write(&yaml);
    let proxy = spawn_proxy_config(config).await;
    let addr = listener_addr(&proxy.ready, "edge");

    let a = tls_client(
        addr,
        "a.preview.test",
        tls_client_config(&[b"http/1.1"], &wild_leaf),
    );
    let r = get(&a, addr, "a.preview.test", "/", None).await;
    assert_eq!(r.status, StatusCode::OK);

    let b = tls_client(
        addr,
        "b.preview.test",
        tls_client_config(&[b"http/1.1"], &wild_leaf),
    );
    let r = get(&b, addr, "b.preview.test", "/", None).await;
    assert_eq!(r.status, StatusCode::OK);

    let exact = tls_client(
        addr,
        "app.test",
        tls_client_config(&[b"http/1.1"], &exact_leaf),
    );
    let r = get(&exact, addr, "app.test", "/", None).await;
    assert_eq!(r.status, StatusCode::OK);

    let wrong_trust = tls_client(
        addr,
        "a.preview.test",
        tls_client_config(&[b"http/1.1"], &exact_leaf),
    );
    let r = try_get(&wrong_trust, addr, "a.preview.test", "/", None).await;
    assert!(
        r.is_err(),
        "exact cert must not be served for wildcard hostname"
    );

    let other_trust = tls_client(
        addr,
        "app.test",
        tls_client_config(&[b"http/1.1"], &wild_leaf),
    );
    let r = try_get(&other_trust, addr, "app.test", "/", None).await;
    assert!(
        r.is_err(),
        "wildcard cert must not be served for exact hostname"
    );
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn serves_default_certificate_for_unknown_sni_and_returns_404() {
    let latest = spawn_upstream("latest", 0, StatusCode::OK).await;
    let config = TempConfig::new("tls-default", "pending");
    let dir = config.path.parent().expect("dir").to_path_buf();
    let (app_cert, app_key, app_leaf) = cert_paths(&dir, &["app.test"]);
    let (dflt_cert, dflt_key, dflt_leaf) = cert_paths(&dir, &["fallback.internal"]);
    let yaml = format!(
        "{}tls:\n  default:\n    cert: \"{}\"\n    key: \"{}\"\n  certs:\n{}",
        base_yaml(&latest.addr.to_string(), None),
        dflt_cert.display(),
        dflt_key.display(),
        cert_entry(&["app.test"], &app_cert, &app_key)
    );
    config.write(&yaml);
    let proxy = spawn_proxy_config(config).await;
    let addr = listener_addr(&proxy.ready, "edge");

    let unknown = tls_client(
        addr,
        "unheard.test",
        tls_client_config_fixed_name(&[b"http/1.1"], &dflt_leaf, "fallback.internal"),
    );
    let r = get(&unknown, addr, "unheard.test", "/", None).await;
    assert_eq!(r.status, StatusCode::NOT_FOUND);

    let known = tls_client(
        addr,
        "app.test",
        tls_client_config(&[b"http/1.1"], &app_leaf),
    );
    let r = get(&known, addr, "app.test", "/", None).await;
    assert_eq!(r.status, StatusCode::OK);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn negotiates_http2_over_alpn() {
    let latest = spawn_upstream("latest", 0, StatusCode::OK).await;
    let config = TempConfig::new("tls-h2", "pending");
    let dir = config.path.parent().expect("dir").to_path_buf();
    let (cert, key, leaf) = cert_paths(&dir, &["app.test"]);
    let yaml = format!(
        "{}tls:\n  certs:\n{}",
        base_yaml(&latest.addr.to_string(), None),
        cert_entry(&["app.test"], &cert, &key)
    );
    config.write(&yaml);
    let proxy = spawn_proxy_config(config).await;
    let addr = listener_addr(&proxy.ready, "edge");

    let client = tls_client_h2(addr, "app.test", tls_client_config(&[b"h2"], &leaf));
    let r = try_get_uri(&client, "https://app.test/", "app.test", None)
        .await
        .expect("proxy responds");
    assert_eq!(r.status, StatusCode::OK);
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "latest");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn rejects_wildcard_hostname_outside_single_level() {
    let latest = spawn_upstream("latest", 0, StatusCode::OK).await;
    let config = TempConfig::new("tls-deep", "pending");
    let dir = config.path.parent().expect("dir").to_path_buf();
    let (wild_cert, wild_key, wild_leaf) = cert_paths(&dir, &["*.preview.test"]);
    let yaml = format!(
        "{}tls:\n  certs:\n{}",
        base_yaml(&latest.addr.to_string(), None),
        cert_entry(&["*.preview.test"], &wild_cert, &wild_key)
    );
    config.write(&yaml);
    let proxy = spawn_proxy_config(config).await;
    let addr = listener_addr(&proxy.ready, "edge");

    let deep = tls_client(
        addr,
        "x.y.preview.test",
        tls_client_config(&[b"http/1.1"], &wild_leaf),
    );
    let r = try_get(&deep, addr, "x.y.preview.test", "/", None).await;
    assert!(r.is_err(), "no certificate covers two-level subdomain");

    let apex = tls_client(
        addr,
        "preview.test",
        tls_client_config(&[b"http/1.1"], &wild_leaf),
    );
    let r = try_get(&apex, addr, "preview.test", "/", None).await;
    assert!(r.is_err(), "no certificate covers the apex domain");
}
