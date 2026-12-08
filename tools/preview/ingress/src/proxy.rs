use std::net::SocketAddr;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{SystemTime, UNIX_EPOCH};

use bytes::Bytes;
use http::header::{self, HeaderMap, HeaderName, HeaderValue};
use http::{Request, Response, StatusCode, Uri};
use http_body_util::combinators::BoxBody as HttpBoxBody;
use http_body_util::{BodyExt, Full};
use hyper::body::Incoming;
use hyper_util::client::legacy::connect::HttpConnector;
use hyper_util::client::legacy::Client;
use hyper_util::rt::TokioExecutor;
use tokio::io::{AsyncRead, AsyncWrite};

use crate::runtime::{EdgePlan, HostRoute, SelectError, Shared};

pub type BoxError = Box<dyn std::error::Error + Send + Sync>;
pub type BoxBody = HttpBoxBody<Bytes, BoxError>;
pub type TcpClient = Client<HttpConnector, Incoming>;

pub trait Transport: AsyncRead + AsyncWrite + Unpin + Send {}
impl<T: AsyncRead + AsyncWrite + Unpin + Send> Transport for T {}
pub type TransportIo = Box<dyn Transport>;

const HOP_BY_HOP: &[&str] = &[
    "connection",
    "keep-alive",
    "proxy-connection",
    "te",
    "trailer",
    "transfer-encoding",
    "upgrade",
];

#[derive(Clone)]
pub struct Proxy {
    pub shared: Shared,
    pub tcp_client: TcpClient,
}

impl Proxy {
    pub fn new(shared: Shared) -> Self {
        let tcp_client = Client::builder(TokioExecutor::new())
            .pool_idle_timeout(std::time::Duration::from_secs(30))
            .pool_max_idle_per_host(16)
            .build(HttpConnector::new());
        Self { shared, tcp_client }
    }
}

pub fn error_response(status: StatusCode, message: &'static str) -> Response<BoxBody> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .header(header::CACHE_CONTROL, "no-store")
        .body(
            Full::new(Bytes::from_static(message.as_bytes()))
                .map_err(|e| match e {})
                .boxed(),
        )
        .expect("static response builds")
}

pub fn normalize_host(raw: &str) -> String {
    let lower = raw.to_ascii_lowercase();
    if lower.starts_with('[') {
        match lower.find(']') {
            Some(end) => return lower[..=end].to_string(),
            None => return lower,
        }
    }
    match lower.rsplit_once(':') {
        Some((host, port))
            if !host.is_empty() && !port.is_empty() && port.chars().all(|c| c.is_ascii_digit()) =>
        {
            host.to_string()
        }
        _ => lower,
    }
}

pub fn authority_from_parts(uri: &Uri, headers: &HeaderMap) -> Option<String> {
    let raw = match uri.authority() {
        Some(a) => a.as_str().to_string(),
        None => headers
            .get(header::HOST)
            .and_then(|v| v.to_str().ok())
            .map(|s| s.to_string())?,
    };
    Some(normalize_host(&raw))
}

fn strip_hop_by_hop(headers: &mut HeaderMap) {
    for name in HOP_BY_HOP {
        headers.remove(*name);
    }
    if let Some(related) = headers
        .get(header::CONNECTION)
        .and_then(|v| v.to_str().ok())
    {
        let names: Vec<HeaderName> = related
            .split(',')
            .filter_map(|t| HeaderName::try_from(t.trim()).ok())
            .collect();
        for n in names {
            headers.remove(&n);
        }
    }
}

fn set_header(headers: &mut HeaderMap, name: &'static str, value: String) {
    if let Ok(v) = HeaderValue::from_str(&value) {
        headers.insert(name, v);
    }
}

fn default_header(headers: &mut HeaderMap, name: &'static str, value: String) {
    if !headers.contains_key(name) {
        if let Ok(v) = HeaderValue::from_str(&value) {
            headers.insert(name, v);
        }
    }
}

pub fn ray_id(colo: &str, peer: SocketAddr) -> String {
    static COUNTER: AtomicU64 = AtomicU64::new(0);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0);
    let n = COUNTER.fetch_add(1, Ordering::Relaxed);
    let mut h =
        nanos ^ u64::from(peer.port()).rotate_left(32) ^ n.wrapping_mul(0x9e37_79b9_7f4a_7c15);
    h ^= h >> 33;
    h = h.wrapping_mul(0xff51_afd7_ed55_8ccd);
    h ^= h >> 33;
    format!("{h:016x}-{colo}")
}

pub fn inject_edge_headers(
    headers: &mut HeaderMap,
    scheme: &'static str,
    peer: SocketAddr,
    edge: &EdgePlan,
) {
    set_header(headers, "cf-connecting-ip", peer.ip().to_string());
    set_header(headers, "cf-ray", ray_id(&edge.colo, peer));
    set_header(
        headers,
        "cf-visitor",
        format!("{{\"scheme\":\"{scheme}\"}}"),
    );
    set_header(headers, "x-forwarded-proto", scheme.to_owned());
    set_header(headers, "cdn-loop", "cloudflare".to_owned());
    default_header(headers, "cf-ipcountry", edge.country.clone());
    if let Some(v) = &edge.city {
        default_header(headers, "cf-ipcity", v.clone());
    }
    if let Some(v) = &edge.continent {
        default_header(headers, "cf-ipcontinent", v.clone());
    }
    if let Some(v) = &edge.latitude {
        default_header(headers, "cf-iplatitude", v.clone());
    }
    if let Some(v) = &edge.longitude {
        default_header(headers, "cf-iplongitude", v.clone());
    }
    if let Some(v) = &edge.region {
        default_header(headers, "cf-region", v.clone());
    }
    if let Some(v) = &edge.region_code {
        default_header(headers, "cf-region-code", v.clone());
    }
    if let Some(v) = &edge.metro_code {
        default_header(headers, "cf-metro-code", v.clone());
    }
    if let Some(v) = &edge.postal_code {
        default_header(headers, "cf-postal-code", v.clone());
    }
    if let Some(v) = &edge.timezone {
        default_header(headers, "cf-timezone", v.clone());
    }
}

fn upstream_uri(upstream_addr: std::net::SocketAddr, original: &Uri) -> Result<Uri, BoxError> {
    let path = original
        .path_and_query()
        .map(|pq| pq.as_str().to_string())
        .unwrap_or_else(|| "/".to_string());
    Uri::builder()
        .scheme("http")
        .authority(upstream_addr.to_string())
        .path_and_query(path)
        .build()
        .map_err(|e| e.into())
}

async fn forward<B>(
    client: &Client<HttpConnector, B>,
    route: Arc<HostRoute>,
    authority: Option<String>,
    req: Request<B>,
) -> Response<BoxBody>
where
    B: hyper::body::Body<Data = Bytes> + Unpin + Send + 'static,
    B::Error: Into<BoxError>,
{
    let x_upstream = req
        .headers()
        .get("x-upstream")
        .and_then(|v| v.to_str().ok())
        .map(|s| s.trim().to_ascii_lowercase());
    let upstream = match route.select(x_upstream.as_deref()) {
        Ok(u) => u,
        Err(SelectError::Invalid) => {
            return error_response(StatusCode::BAD_REQUEST, "invalid x-upstream header")
        }
    };
    let (mut parts, body) = req.into_parts();
    strip_hop_by_hop(&mut parts.headers);
    parts.version = http::Version::HTTP_11;
    let uri = match upstream_uri(upstream.addr, &parts.uri) {
        Ok(u) => u,
        Err(_) => return error_response(StatusCode::BAD_REQUEST, "invalid request target"),
    };
    parts.uri = uri;
    if let Some(authority) = authority {
        if let Ok(v) = HeaderValue::from_str(&authority) {
            parts.headers.insert(header::HOST, v);
        }
    }
    let upstream_req = Request::from_parts(parts, body);
    match tokio::time::timeout(upstream.timeout, client.request(upstream_req)).await {
        Err(_elapsed) => error_response(StatusCode::GATEWAY_TIMEOUT, "upstream timeout"),
        Ok(Err(_e)) => error_response(StatusCode::BAD_GATEWAY, "upstream connection failure"),
        Ok(Ok(resp)) => {
            let (mut head, body) = resp.into_parts();
            strip_hop_by_hop(&mut head.headers);
            Response::from_parts(head, body.map_err(Into::into).boxed())
        }
    }
}

pub async fn handle_tcp(
    proxy: &Proxy,
    mut req: Request<Incoming>,
    scheme: &'static str,
    peer: SocketAddr,
) -> Response<BoxBody> {
    let host = authority_from_parts(req.uri(), req.headers());
    let Some(host) = host else {
        return error_response(StatusCode::BAD_REQUEST, "missing host");
    };
    let snapshot = proxy.shared.snapshot();
    let Some(route) = snapshot.routes.lookup(&host) else {
        return error_response(StatusCode::NOT_FOUND, "host not found");
    };
    if let Some(edge) = &snapshot.edge {
        inject_edge_headers(req.headers_mut(), scheme, peer, edge);
    }
    forward(&proxy.tcp_client, route, Some(host), req).await
}
