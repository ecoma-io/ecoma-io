mod common;

use bytes::Bytes;
use common::*;
use http_body_util::{BodyExt, Full};

fn config_for(latest: &str, dev: &str) -> String {
    format!(
        "listeners:
  - name: main
    addr: \"0.0.0.0:0\"
    tls: false
hosts:
  - host: \"app.test\"
    upstreams:
      latest:
        addr: \"{latest}\"
        timeout_ms: 2000
      dev:
        addr: \"{dev}\"
        timeout_ms: 2000
  - host: \"only-latest.test\"
    upstreams:
      latest:
        addr: \"{latest}\"
  - host: \"*.preview.test\"
    upstreams:
      latest:
        addr: \"{latest}\"
"
    )
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn routes_by_x_upstream_header_to_latest_and_dev_upstreams() {
    let latest = spawn_upstream("latest", 0, http::StatusCode::OK).await;
    let dev = spawn_upstream("dev", 0, http::StatusCode::OK).await;
    let proxy = spawn_proxy(
        "routing-explicit",
        &config_for(&latest.addr.to_string(), &dev.addr.to_string()),
    )
    .await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    let r = get(&client, addr, "app.test", "/", Some("latest")).await;
    assert_eq!(r.status, http::StatusCode::OK);
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "latest");

    let r = get(&client, addr, "app.test", "/", Some("dev")).await;
    assert_eq!(r.status, http::StatusCode::OK);
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "dev");

    let r = get(&client, addr, "app.test", "/", Some("dev")).await;
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "dev");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn round_robins_between_both_upstreams_without_header() {
    let latest = spawn_upstream("latest", 0, http::StatusCode::OK).await;
    let dev = spawn_upstream("dev", 0, http::StatusCode::OK).await;
    let proxy = spawn_proxy(
        "routing-rr",
        &config_for(&latest.addr.to_string(), &dev.addr.to_string()),
    )
    .await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    let mut tags = Vec::new();
    for _ in 0..4 {
        let r = get(&client, addr, "app.test", "/", None).await;
        tags.push(
            r.headers
                .get("x-upstream-tag")
                .unwrap()
                .to_str()
                .unwrap()
                .to_string(),
        );
    }
    assert_eq!(tags, vec!["latest", "dev", "latest", "dev"]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn single_upstream_hosts_always_use_that_upstream_without_header() {
    let latest = spawn_upstream("latest", 0, http::StatusCode::OK).await;
    let dev = spawn_upstream("dev", 0, http::StatusCode::OK).await;
    let proxy = spawn_proxy(
        "routing-single",
        &config_for(&latest.addr.to_string(), &dev.addr.to_string()),
    )
    .await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    for _ in 0..3 {
        let r = get(&client, addr, "only-latest.test", "/", None).await;
        assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "latest");
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn rejects_invalid_x_upstream_value_with_400() {
    let latest = spawn_upstream("latest", 0, http::StatusCode::OK).await;
    let dev = spawn_upstream("dev", 0, http::StatusCode::OK).await;
    let proxy = spawn_proxy(
        "routing-invalid",
        &config_for(&latest.addr.to_string(), &dev.addr.to_string()),
    )
    .await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    for value in ["staging", "", "Latests"] {
        let r = get(&client, addr, "app.test", "/", Some(value)).await;
        assert_eq!(r.status, http::StatusCode::BAD_REQUEST, "value {value:?}");
    }
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn rejects_dev_selection_on_host_without_dev_upstream() {
    let latest = spawn_upstream("latest", 0, http::StatusCode::OK).await;
    let dev = spawn_upstream("dev", 0, http::StatusCode::OK).await;
    let proxy = spawn_proxy(
        "routing-nodev",
        &config_for(&latest.addr.to_string(), &dev.addr.to_string()),
    )
    .await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    let r = get(&client, addr, "only-latest.test", "/", Some("dev")).await;
    assert_eq!(r.status, http::StatusCode::BAD_REQUEST);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn returns_404_for_unknown_host() {
    let latest = spawn_upstream("latest", 0, http::StatusCode::OK).await;
    let dev = spawn_upstream("dev", 0, http::StatusCode::OK).await;
    let proxy = spawn_proxy(
        "routing-404",
        &config_for(&latest.addr.to_string(), &dev.addr.to_string()),
    )
    .await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    let r = get(&client, addr, "unheard.test", "/", None).await;
    assert_eq!(r.status, http::StatusCode::NOT_FOUND);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn returns_400_when_host_header_missing() {
    let latest = spawn_upstream("latest", 0, http::StatusCode::OK).await;
    let dev = spawn_upstream("dev", 0, http::StatusCode::OK).await;
    let proxy = spawn_proxy(
        "routing-nohost",
        &config_for(&latest.addr.to_string(), &dev.addr.to_string()),
    )
    .await;
    let addr = listener_addr(&proxy.ready, "main");

    let response = raw_request(addr, "GET / HTTP/1.1\r\n\r\n").await;
    assert!(response.starts_with("HTTP/1.1 400"), "got: {response}");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn matches_wildcard_host_patterns_single_level_only() {
    let latest = spawn_upstream("latest", 0, http::StatusCode::OK).await;
    let dev = spawn_upstream("dev", 0, http::StatusCode::OK).await;
    let proxy = spawn_proxy(
        "routing-wildcard",
        &config_for(&latest.addr.to_string(), &dev.addr.to_string()),
    )
    .await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    let r = get(&client, addr, "a.preview.test", "/", None).await;
    assert_eq!(r.status, http::StatusCode::OK);
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "latest");

    let r = get(&client, addr, "x.y.preview.test", "/", None).await;
    assert_eq!(r.status, http::StatusCode::NOT_FOUND);

    let r = get(&client, addr, "preview.test", "/", None).await;
    assert_eq!(r.status, http::StatusCode::NOT_FOUND);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn preserves_upstream_error_responses_as_is() {
    let latest = spawn_upstream("latest", 0, http::StatusCode::INTERNAL_SERVER_ERROR).await;
    let dev = spawn_upstream("dev", 0, http::StatusCode::OK).await;
    let proxy = spawn_proxy(
        "routing-error",
        &config_for(&latest.addr.to_string(), &dev.addr.to_string()),
    )
    .await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    let r = get(&client, addr, "app.test", "/", Some("latest")).await;
    assert_eq!(r.status, http::StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "latest");
    assert_eq!(&r.body[..], b"latest");

    let r = get(&client, addr, "app.test", "/some/path?x=1", Some("dev")).await;
    assert_eq!(r.status, http::StatusCode::OK);
    assert_eq!(r.headers.get("x-path").unwrap(), "/some/path?x=1");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn never_falls_back_to_other_upstream_when_selected_upstream_is_down() {
    let latest = spawn_upstream("latest", 0, http::StatusCode::OK).await;
    let dev = spawn_upstream("dev", 0, http::StatusCode::OK).await;
    let config = config_for(&latest.addr.to_string(), &dev.addr.to_string());
    let proxy = spawn_proxy("routing-down", &config).await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    drop(dev);

    for _ in 0..3 {
        let r = get(&client, addr, "app.test", "/", Some("dev")).await;
        assert_eq!(r.status, http::StatusCode::BAD_GATEWAY);
    }

    let r = get(&client, addr, "app.test", "/", Some("latest")).await;
    assert_eq!(r.status, http::StatusCode::OK);
    assert_eq!(r.headers.get("x-upstream-tag").unwrap(), "latest");
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn reports_504_when_upstream_exceeds_timeout() {
    let latest = spawn_upstream("latest", 800, http::StatusCode::OK).await;
    let dev = spawn_upstream("dev", 0, http::StatusCode::OK).await;
    let yaml = format!(
        "listeners:
  - name: main
    addr: \"0.0.0.0:0\"
    tls: false
hosts:
  - host: \"app.test\"
    upstreams:
      latest:
        addr: \"{}\"
        timeout_ms: 200
      dev:
        addr: \"{}\"
        timeout_ms: 2000
",
        latest.addr, dev.addr
    );
    let proxy = spawn_proxy("routing-timeout", &yaml).await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    let r = get(&client, addr, "app.test", "/", Some("latest")).await;
    assert_eq!(r.status, http::StatusCode::GATEWAY_TIMEOUT);

    let r = get(&client, addr, "app.test", "/", Some("dev")).await;
    assert_eq!(r.status, http::StatusCode::OK);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn streams_large_request_and_response_bodies() {
    let echo = spawn_echo_upstream("echo").await;
    let yaml = format!(
        "listeners:
  - name: main
    addr: \"0.0.0.0:0\"
    tls: false
hosts:
  - host: \"app.test\"
    upstreams:
      latest:
        addr: \"{}\"
        timeout_ms: 30000
",
        echo.addr
    );
    let proxy = spawn_proxy("routing-stream", &yaml).await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    let mut payload = Vec::with_capacity(5 * 1024 * 1024);
    let mut state: u64 = 0x243f_6a88_85a3_08d3;
    for _ in 0..5 * 1024 * 1024 {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        payload.push(state as u8);
    }
    let req = http::Request::builder()
        .method(http::Method::POST)
        .uri(format!("http://{addr}/upload"))
        .header("host", "app.test")
        .body(Full::new(Bytes::from(payload.clone())))
        .expect("request builds");
    let response = client.request(req).await.expect("proxy responds");
    assert_eq!(response.status(), http::StatusCode::OK);
    let body = response
        .into_body()
        .collect()
        .await
        .expect("body")
        .to_bytes();
    assert_eq!(body.len(), payload.len());
    assert_eq!(&body[..], &payload[..]);
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn queues_connections_beyond_max_connections_without_errors() {
    let latest = spawn_upstream("latest", 150, http::StatusCode::OK).await;
    let yaml = format!(
        "listeners:
  - name: main
    addr: \"0.0.0.0:0\"
    tls: false
limits:
  max_connections: 4
  keepalive_idle_ms: 300
hosts:
  - host: \"app.test\"
    upstreams:
      latest:
        addr: \"{}\"
        timeout_ms: 20000
",
        latest.addr
    );
    let proxy = spawn_proxy("routing-limits", &yaml).await;
    let addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    let mut tasks = Vec::new();
    for i in 0..16 {
        let client = client.clone();
        tasks.push(tokio::spawn(async move {
            get(&client, addr, "app.test", &format!("/{i}"), None)
                .await
                .status
        }));
    }
    for task in tasks {
        assert_eq!(task.await.expect("task"), http::StatusCode::OK);
    }
}
