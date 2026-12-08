mod common;

use common::*;
use http_body_util::BodyExt;
use tokio::task::JoinHandle;

fn config_with_edge(country: &str, colo: &str, latest: &str) -> String {
    format!(
        "listeners:
  - name: main
    addr: \"0.0.0.0:0\"
    tls: false
edge:
  country: \"{country}\"
  colo: \"{colo}\"
  city: \"Ho Chi Minh City\"
  latitude: \"10.75\"
  longitude: \"106.67\"
  timezone: \"Asia/Ho_Chi_Minh\"
  continent: \"AS\"
  region: \"Ho Chi Minh\"
  region_code: \"SG\"
  metro_code: \"743\"
  postal_code: \"700000\"
hosts:
  - host: \"app.test\"
    upstreams:
      latest:
        addr: \"{latest}\"
        timeout_ms: 2000
"
    )
}

async fn spawn_header_echo_upstream() -> (std::net::SocketAddr, JoinHandle<()>) {
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
        .await
        .expect("bind");
    let addr = listener.local_addr().expect("local addr");
    let task = tokio::spawn(async move {
        loop {
            let Ok((tcp, _)) = listener.accept().await else {
                break;
            };
            tokio::spawn(async move {
                let svc = hyper::service::service_fn(
                    |req: hyper::Request<hyper::body::Incoming>| async move {
                        let mut builder = hyper::Response::builder().status(200);
                        for (name, value) in req.headers() {
                            if let (Ok(name), Ok(value)) = (
                                hyper::header::HeaderName::try_from(format!("x-echo-{name}")),
                                value.to_str(),
                            ) {
                                builder = builder.header(name, value);
                            }
                        }
                        let resp = builder
                            .body(http_body_util::Full::new(bytes::Bytes::new()).boxed())
                            .expect("response builds");
                        Ok::<_, std::convert::Infallible>(resp)
                    },
                );
                let _ = hyper_util::server::conn::auto::Builder::new(
                    hyper_util::rt::TokioExecutor::new(),
                )
                .serve_connection_with_upgrades(hyper_util::rt::TokioIo::new(tcp), svc)
                .await;
            });
        }
    });
    (addr, task)
}

fn echoed(resp: &PlainResponse, name: &str) -> String {
    resp.headers
        .get(format!("x-echo-{name}"))
        .and_then(|v| v.to_str().ok())
        .expect("echoed header present")
        .to_owned()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn injects_cf_header_set_with_unique_ray_per_request() {
    let (addr, upstream) = spawn_header_echo_upstream().await;
    let proxy = spawn_proxy(
        "edge-headers",
        &config_with_edge("VN", "SGN", &addr.to_string()),
    )
    .await;
    let proxy_addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    let r1 = get(&client, proxy_addr, "app.test", "/first", None).await;
    let r2 = get(&client, proxy_addr, "app.test", "/second", None).await;

    assert_eq!(echoed(&r1, "cf-ipcountry"), "VN");
    assert_eq!(echoed(&r1, "cdn-loop"), "cloudflare");
    assert_eq!(echoed(&r1, "x-forwarded-proto"), "http");
    assert_eq!(echoed(&r1, "cf-visitor"), "{\"scheme\":\"http\"}");
    assert_eq!(echoed(&r1, "cf-connecting-ip"), "127.0.0.1");

    let ray1 = echoed(&r1, "cf-ray");
    let ray2 = echoed(&r2, "cf-ray");
    let (hex1, colo1) = ray1.split_once('-').expect("ray has colo suffix");
    assert_eq!(hex1.len(), 16, "ray id is 16 hex chars: {ray1}");
    assert!(
        hex1.chars().all(|c| c.is_ascii_hexdigit()),
        "ray hex: {ray1}"
    );
    assert_eq!(colo1, "SGN");
    assert_ne!(ray1, ray2, "each request carries a unique ray id");

    assert_eq!(echoed(&r1, "cf-ipcity"), "Ho Chi Minh City");
    assert_eq!(echoed(&r1, "cf-ipcontinent"), "AS");
    assert_eq!(echoed(&r1, "cf-iplatitude"), "10.75");
    assert_eq!(echoed(&r1, "cf-iplongitude"), "106.67");
    assert_eq!(echoed(&r1, "cf-timezone"), "Asia/Ho_Chi_Minh");
    assert_eq!(echoed(&r1, "cf-region"), "Ho Chi Minh");
    assert_eq!(echoed(&r1, "cf-region-code"), "SG");
    assert_eq!(echoed(&r1, "cf-metro-code"), "743");
    assert_eq!(echoed(&r1, "cf-postal-code"), "700000");

    upstream.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn client_location_headers_win_but_always_on_headers_stay_authoritative() {
    let (addr, upstream) = spawn_header_echo_upstream().await;
    let proxy = spawn_proxy(
        "edge-override",
        &config_with_edge("VN", "SGN", &addr.to_string()),
    )
    .await;
    let proxy_addr = listener_addr(&proxy.ready, "main");
    let client = plain_client();

    let req = http::Request::builder()
        .uri(format!("http://{proxy_addr}/override"))
        .header("host", "app.test")
        .header("cf-ipcountry", "US")
        .header("cf-ipcity", "New York")
        .header("cf-ray", "deadbeefdeadbeef-SJC")
        .body(http_body_util::Full::new(bytes::Bytes::new()))
        .expect("request builds");
    let resp = client.request(req).await.expect("proxy responds");
    let headers = resp.headers();

    let pick = |name: &str| {
        headers
            .get(format!("x-echo-{name}"))
            .and_then(|v| v.to_str().ok())
            .expect("echoed header present")
    };
    assert_eq!(pick("cf-ipcountry"), "US", "client override wins for geo");
    assert_eq!(
        pick("cf-ipcity"),
        "New York",
        "client override wins for city"
    );
    assert_eq!(
        pick("cf-ipcontinent"),
        "AS",
        "unset location header falls back to config default"
    );
    let ray = pick("cf-ray");
    assert_ne!(
        ray, "deadbeefdeadbeef-SJC",
        "client-provided ray must be replaced"
    );
    let (hex, colo) = ray.split_once('-').expect("ray has colo suffix");
    assert_eq!(hex.len(), 16);
    assert!(hex.chars().all(|c| c.is_ascii_hexdigit()));
    assert_eq!(colo, "SGN");
    assert_eq!(
        pick("cf-connecting-ip"),
        "127.0.0.1",
        "connecting-ip always reflects the socket peer"
    );

    upstream.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn location_headers_stay_absent_until_configured_like_optin_transforms() {
    let (addr, upstream) = spawn_header_echo_upstream().await;
    let yaml = format!(
        "listeners:
  - name: main
    addr: \"0.0.0.0:0\"
    tls: false
edge:
  country: \"VN\"
  colo: \"SGN\"
hosts:
  - host: \"app.test\"
    upstreams:
      latest:
        addr: \"{}\"
",
        addr
    );
    let proxy = spawn_proxy("edge-minimal", &yaml).await;
    let resp = get(
        &plain_client(),
        listener_addr(&proxy.ready, "main"),
        "app.test",
        "/",
        None,
    )
    .await;
    assert_eq!(echoed(&resp, "cf-ipcountry"), "VN");
    for absent in [
        "cf-ipcity",
        "cf-ipcontinent",
        "cf-iplatitude",
        "cf-iplongitude",
        "cf-timezone",
        "cf-region",
        "cf-region-code",
        "cf-metro-code",
        "cf-postal-code",
    ] {
        assert!(
            resp.headers.get(format!("x-echo-{absent}")).is_none(),
            "{absent} must stay absent until configured"
        );
    }
    upstream.abort();
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn without_edge_section_no_cf_headers_are_added() {
    let (addr, upstream) = spawn_header_echo_upstream().await;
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
",
        addr
    );
    let proxy = spawn_proxy("edge-absent", &yaml).await;
    let resp = get(
        &plain_client(),
        listener_addr(&proxy.ready, "main"),
        "app.test",
        "/",
        None,
    )
    .await;
    assert!(resp.headers.get("x-echo-cf-ipcountry").is_none());
    assert!(resp.headers.get("x-echo-cf-ray").is_none());
    upstream.abort();
}

#[test]
fn edge_config_validates_country_and_colo_format() {
    let yaml_ok = config_with_edge("VN", "SGN", "127.0.0.1:1");
    let parsed = preview_ingress::config::parse_config(&yaml_ok).expect("parses");
    preview_ingress::config::validate_config(&parsed).expect("valid edge config accepted");

    for (country, colo) in [("vn", "SGN"), ("VNM", "SGN"), ("VN", "sgn"), ("VN", "SI")] {
        let yaml_bad = config_with_edge(country, colo, "127.0.0.1:1");
        let parsed = preview_ingress::config::parse_config(&yaml_bad).expect("parses");
        assert!(
            preview_ingress::config::validate_config(&parsed).is_err(),
            "edge country={country} colo={colo} must be rejected"
        );
    }
}
