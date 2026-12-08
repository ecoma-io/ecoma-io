mod common;

use std::time::Duration;

use bytes::Bytes;
use common::*;
use http::StatusCode;
use http_body_util::Full;

fn yaml(port: u16, latest: &str) -> String {
    format!(
        "watch:
  poll_interval_ms: 100
listeners:
  - name: main
    addr: \"127.0.0.1:{port}\"
    tls: false
hosts:
  - host: \"app.test\"
    upstreams:
      latest:
        addr: \"{latest}\"
        timeout_ms: 2000
"
    )
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn applies_upstream_changes_without_restart() {
    let port = free_port();
    let first = spawn_upstream("first", 0, StatusCode::OK).await;
    let second = spawn_upstream("second", 0, StatusCode::OK).await;
    let proxy = spawn_proxy("reload-upstream", &yaml(port, &first.addr.to_string())).await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    let r = get(&client, addr, "app.test", "/", None).await;
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "first");

    proxy.config.write(&yaml(port, &second.addr.to_string()));
    tokio::time::sleep(Duration::from_millis(500)).await;

    let r = get(&client, addr, "app.test", "/", None).await;
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "second");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn picks_up_newly_added_hosts() {
    let port = free_port();
    let latest = spawn_upstream("latest", 0, StatusCode::OK).await;
    let proxy = spawn_proxy("reload-newhost", &yaml(port, &latest.addr.to_string())).await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    let r = get(&client, addr, "added.test", "/", None).await;
    assert_eq!(r.status, StatusCode::NOT_FOUND);

    let grown = yaml(port, &latest.addr.to_string())
        + &format!(
            "  - host: \"added.test\"
    upstreams:
      latest:
        addr: \"{}\"
        timeout_ms: 2000
",
            latest.addr
        );
    proxy.config.write(&grown);
    tokio::time::sleep(Duration::from_millis(500)).await;

    let r = get(&client, addr, "added.test", "/", None).await;
    assert_eq!(r.status, StatusCode::OK);
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "latest");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn keeps_running_config_when_reloaded_yaml_is_invalid() {
    let port = free_port();
    let first = spawn_upstream("first", 0, StatusCode::OK).await;
    let second = spawn_upstream("second", 0, StatusCode::OK).await;
    let proxy = spawn_proxy("reload-invalid", &yaml(port, &first.addr.to_string())).await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    proxy.config.write("listeners: [this is: not: valid");
    tokio::time::sleep(Duration::from_millis(500)).await;

    let r = get(&client, addr, "app.test", "/", None).await;
    assert_eq!(r.status, StatusCode::OK);
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "first");

    proxy.config.write(&yaml(port, &second.addr.to_string()));
    tokio::time::sleep(Duration::from_millis(500)).await;
    let r = get(&client, addr, "app.test", "/", None).await;
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "second");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn keeps_running_config_when_certificate_cannot_be_loaded() {
    let port = free_port();
    let extra_port = free_port();
    let first = spawn_upstream("first", 0, StatusCode::OK).await;
    let second = spawn_upstream("second", 0, StatusCode::OK).await;
    let proxy = spawn_proxy("reload-badcert", &yaml(port, &first.addr.to_string())).await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();
    let dir = proxy.config.path.parent().expect("dir").to_path_buf();
    let garbage = dir.join("garbage.pem");
    std::fs::write(&garbage, "not a pem file").expect("write garbage");

    let broken = format!(
        "watch:
  poll_interval_ms: 100
listeners:
  - name: main
    addr: \"127.0.0.1:{port}\"
    tls: false
  - name: extra
    addr: \"127.0.0.1:{extra_port}\"
    tls: true
hosts:
  - host: \"app.test\"
    upstreams:
      latest:
        addr: \"{}\"
        timeout_ms: 2000
tls:
  certs:
    - domains:
        - \"extra.test\"
      cert: \"{}\"
      key: \"{}\"
",
        first.addr,
        garbage.display(),
        garbage.display()
    );
    proxy.config.write(&broken);
    tokio::time::sleep(Duration::from_millis(500)).await;

    let r = get(&client, addr, "app.test", "/", None).await;
    assert_eq!(r.status, StatusCode::OK);
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "first");

    proxy.config.write(&yaml(port, &second.addr.to_string()));
    tokio::time::sleep(Duration::from_millis(500)).await;
    let r = get(&client, addr, "app.test", "/", None).await;
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "second");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn completes_in_flight_requests_across_reload() {
    let port = free_port();
    let slow = spawn_upstream("slow", 800, StatusCode::OK).await;
    let fast = spawn_upstream("fast", 0, StatusCode::OK).await;
    let proxy = spawn_proxy("reload-inflight", &yaml(port, &slow.addr.to_string())).await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    let in_flight = {
        let client = client.clone();
        tokio::spawn(async move {
            let req = http::Request::builder()
                .method(http::Method::GET)
                .uri(format!("http://{addr}/"))
                .header("host", "app.test")
                .header("x-upstream", "latest")
                .body(Full::new(Bytes::new()))
                .expect("request builds");
            client.request(req).await.expect("proxy responds")
        })
    };
    tokio::time::sleep(Duration::from_millis(150)).await;

    proxy.config.write(&yaml(port, &fast.addr.to_string()));
    tokio::time::sleep(Duration::from_millis(600)).await;

    let response = in_flight.await.expect("in-flight task");
    assert_eq!(response.status(), StatusCode::OK);

    let r = get(&client, addr, "app.test", "/", None).await;
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "fast");
}
