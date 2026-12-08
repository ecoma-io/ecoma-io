#![allow(dead_code)]

use std::net::SocketAddr;
use std::path::PathBuf;
use std::pin::Pin;
use std::task::{Context, Poll};
use std::time::Duration;

use bytes::Bytes;
use http::header::HeaderMap;
use http::{Request, Response, StatusCode, Uri};
use http_body_util::{BodyExt, Full};
use hyper::body::Incoming;
use hyper::service::service_fn;
use hyper_util::client::legacy::connect::HttpConnector;
use hyper_util::client::legacy::Client;
use hyper_util::rt::{TokioExecutor, TokioIo};
use rustls::pki_types::CertificateDer;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;

pub type BoxError = Box<dyn std::error::Error + Send + Sync>;

pub struct TempConfig {
    pub path: PathBuf,
}

impl TempConfig {
    pub fn new(name: &str, yaml: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("lrp-test-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("create temp dir");
        let path = dir.join("config.yaml");
        std::fs::write(&path, yaml).expect("write config");
        Self { path }
    }

    pub fn write(&self, yaml: &str) {
        std::fs::write(&self.path, yaml).expect("rewrite config");
    }
}

impl Drop for TempConfig {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(self.path.parent().expect("parent"));
    }
}

pub struct ProxyHandle {
    pub config: TempConfig,
    pub ready: preview_ingress::Ready,
    run: JoinHandle<Result<(), preview_ingress::BoxError>>,
}

impl Drop for ProxyHandle {
    fn drop(&mut self) {
        self.run.abort();
    }
}

pub async fn spawn_proxy(name: &str, yaml: &str) -> ProxyHandle {
    spawn_proxy_config(TempConfig::new(name, yaml)).await
}

pub async fn spawn_proxy_config(config: TempConfig) -> ProxyHandle {
    let (tx, rx) = oneshot::channel();
    let run = tokio::spawn(preview_ingress::run(config.path.clone(), tx));
    let ready = match rx.await {
        Ok(r) => r,
        Err(_) => {
            let outcome = run.await.expect("proxy task does not panic");
            panic!("proxy failed to start: {outcome:?}");
        }
    };
    ProxyHandle { config, ready, run }
}

pub fn listener_addr(ready: &preview_ingress::Ready, name: &str) -> SocketAddr {
    *ready
        .tcp
        .get(name)
        .unwrap_or_else(|| panic!("listener {name} missing"))
}

pub fn free_port() -> u16 {
    std::net::TcpListener::bind("127.0.0.1:0")
        .expect("bind probe")
        .local_addr()
        .expect("probe addr")
        .port()
}

pub struct Upstream {
    pub addr: SocketAddr,
    task: JoinHandle<()>,
}

impl Drop for Upstream {
    fn drop(&mut self) {
        self.task.abort();
    }
}

pub async fn spawn_upstream(tag: &'static str, delay_ms: u64, status: StatusCode) -> Upstream {
    spawn_upstream_with(tag, delay_ms, status, None).await
}

pub async fn spawn_echo_upstream(tag: &'static str) -> Upstream {
    spawn_upstream_with(tag, 0, StatusCode::OK, Some(true)).await
}

async fn spawn_upstream_with(
    tag: &'static str,
    delay_ms: u64,
    status: StatusCode,
    echo: Option<bool>,
) -> Upstream {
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
                let svc = service_fn(move |req: Request<Incoming>| {
                    let tag = tag;
                    let delay_ms = delay_ms;
                    let status = status;
                    let echo = echo;
                    async move {
                        if delay_ms > 0 {
                            tokio::time::sleep(Duration::from_millis(delay_ms)).await;
                        }
                        let path = req
                            .uri()
                            .path_and_query()
                            .map(|p| p.as_str())
                            .unwrap_or("/")
                            .to_string();
                        let body = if echo == Some(true) {
                            let collected = req.into_body().collect().await;
                            match collected {
                                Ok(c) => c.to_bytes(),
                                Err(_) => Bytes::new(),
                            }
                        } else {
                            Bytes::from_static(tag.as_bytes())
                        };
                        Ok::<_, std::convert::Infallible>(
                            Response::builder()
                                .status(status)
                                .header("x-upstream-tag", tag)
                                .header("x-path", path)
                                .body(Full::new(body).boxed())
                                .expect("response builds"),
                        )
                    }
                });
                let _ = hyper_util::server::conn::auto::Builder::new(TokioExecutor::new())
                    .serve_connection_with_upgrades(TokioIo::new(tcp), svc)
                    .await;
            });
        }
    });
    Upstream { addr, task }
}

pub type TestClient = Client<HttpConnector, Full<Bytes>>;

pub fn plain_client() -> TestClient {
    Client::builder(TokioExecutor::new()).build_http()
}

pub struct PlainResponse {
    pub status: StatusCode,
    pub headers: HeaderMap,
    pub body: Bytes,
}

pub async fn get<C>(
    client: &Client<C, Full<Bytes>>,
    proxy: SocketAddr,
    host: &str,
    path: &str,
    x_upstream: Option<&str>,
) -> PlainResponse
where
    C: hyper_util::client::legacy::connect::Connect + Clone + Send + Sync + 'static,
{
    try_get(client, proxy, host, path, x_upstream)
        .await
        .expect("proxy responds")
}

pub async fn try_get<C>(
    client: &Client<C, Full<Bytes>>,
    proxy: SocketAddr,
    host: &str,
    path: &str,
    x_upstream: Option<&str>,
) -> Result<PlainResponse, BoxError>
where
    C: hyper_util::client::legacy::connect::Connect + Clone + Send + Sync + 'static,
{
    try_get_uri(client, &format!("http://{proxy}{path}"), host, x_upstream).await
}

pub async fn try_get_uri<C>(
    client: &Client<C, Full<Bytes>>,
    uri: &str,
    host: &str,
    x_upstream: Option<&str>,
) -> Result<PlainResponse, BoxError>
where
    C: hyper_util::client::legacy::connect::Connect + Clone + Send + Sync + 'static,
{
    let mut builder = Request::builder()
        .method(http::Method::GET)
        .uri(uri)
        .header("host", host);
    if let Some(x_upstream) = x_upstream {
        builder = builder.header("x-upstream", x_upstream);
    }
    let req = builder
        .body(Full::new(Bytes::new()))
        .expect("request builds");
    let response = client.request(req).await?;
    let status = response.status();
    let headers = response.headers().clone();
    let body = response
        .into_body()
        .collect()
        .await
        .expect("body")
        .to_bytes();
    Ok(PlainResponse {
        status,
        headers,
        body,
    })
}

pub async fn raw_request(proxy: SocketAddr, request: &str) -> String {
    let mut stream = tokio::net::TcpStream::connect(proxy)
        .await
        .expect("connect");
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    stream.write_all(request.as_bytes()).await.expect("write");
    let mut response = Vec::new();
    let _ = tokio::time::timeout(Duration::from_secs(5), stream.read_to_end(&mut response)).await;
    String::from_utf8_lossy(&response).to_string()
}

pub fn cert_paths(
    dir: &std::path::Path,
    domains: &[&str],
) -> (PathBuf, PathBuf, CertificateDer<'static>) {
    let names: Vec<String> = domains.iter().map(|d| d.to_string()).collect();
    let cert = rcgen::generate_simple_self_signed(names).expect("cert generates");
    let leaf = cert.cert.der().clone();
    let base = dir.join(domains[0].replace('*', "wild"));
    let cert_path = PathBuf::from(format!("{}.pem", base.display()));
    let key_path = PathBuf::from(format!("{}.key", base.display()));
    std::fs::write(&cert_path, cert.cert.pem()).expect("write cert");
    std::fs::write(&key_path, cert.key_pair.serialize_pem()).expect("write key");
    (cert_path, key_path, leaf)
}

pub fn tls_client_config(
    alpn: &[&[u8]],
    trust: &CertificateDer<'static>,
) -> std::sync::Arc<rustls::ClientConfig> {
    let mut roots = rustls::RootCertStore::empty();
    roots.add(trust.clone()).expect("trust anchor");
    let mut cfg = rustls::ClientConfig::builder()
        .with_root_certificates(roots)
        .with_no_client_auth();
    cfg.alpn_protocols = alpn.iter().map(|p| p.to_vec()).collect();
    std::sync::Arc::new(cfg)
}

pub fn tls_client_config_fixed_name(
    alpn: &[&[u8]],
    trust: &CertificateDer<'static>,
    expected_name: &'static str,
) -> std::sync::Arc<rustls::ClientConfig> {
    let mut roots = rustls::RootCertStore::empty();
    roots.add(trust.clone()).expect("trust anchor");
    let verifier = FixedNameVerifier {
        inner: rustls::client::WebPkiServerVerifier::builder(std::sync::Arc::new(roots))
            .build()
            .expect("verifier builds"),
        expected: rustls::pki_types::ServerName::try_from(expected_name).expect("server name"),
    };
    let mut cfg = rustls::ClientConfig::builder()
        .dangerous()
        .with_custom_certificate_verifier(std::sync::Arc::new(verifier))
        .with_no_client_auth();
    cfg.alpn_protocols = alpn.iter().map(|p| p.to_vec()).collect();
    std::sync::Arc::new(cfg)
}

struct FixedNameVerifier {
    inner: std::sync::Arc<rustls::client::WebPkiServerVerifier>,
    expected: rustls::pki_types::ServerName<'static>,
}

impl std::fmt::Debug for FixedNameVerifier {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("FixedNameVerifier").finish_non_exhaustive()
    }
}

impl rustls::client::danger::ServerCertVerifier for FixedNameVerifier {
    fn verify_server_cert(
        &self,
        end_entity: &CertificateDer<'_>,
        intermediates: &[CertificateDer<'_>],
        _server_name: &rustls::pki_types::ServerName<'_>,
        ocsp_response: &[u8],
        now: rustls::pki_types::UnixTime,
    ) -> Result<rustls::client::danger::ServerCertVerified, rustls::Error> {
        self.inner.verify_server_cert(
            end_entity,
            intermediates,
            &self.expected.clone(),
            ocsp_response,
            now,
        )
    }

    fn verify_tls12_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        self.inner.verify_tls12_signature(message, cert, dss)
    }

    fn verify_tls13_signature(
        &self,
        message: &[u8],
        cert: &CertificateDer<'_>,
        dss: &rustls::DigitallySignedStruct,
    ) -> Result<rustls::client::danger::HandshakeSignatureValid, rustls::Error> {
        self.inner.verify_tls13_signature(message, cert, dss)
    }

    fn supported_verify_schemes(&self) -> Vec<rustls::SignatureScheme> {
        self.inner.supported_verify_schemes()
    }
}

#[derive(Clone)]
pub struct TlsConnectorSvc {
    pub proxy: SocketAddr,
    pub server_name: String,
    pub tls: tokio_rustls::TlsConnector,
}

impl tower_service::Service<Uri> for TlsConnectorSvc {
    type Response = TlsIo;
    type Error = BoxError;
    type Future = Pin<Box<dyn std::future::Future<Output = Result<TlsIo, BoxError>> + Send>>;

    fn poll_ready(&mut self, _cx: &mut Context<'_>) -> Poll<Result<(), Self::Error>> {
        Poll::Ready(Ok(()))
    }

    fn call(&mut self, _uri: Uri) -> Self::Future {
        let svc = self.clone();
        Box::pin(async move {
            let tcp = tokio::net::TcpStream::connect(svc.proxy).await?;
            let name = rustls::pki_types::ServerName::try_from(svc.server_name.clone())
                .expect("server name");
            let tls = svc.tls.connect(name, tcp).await?;
            let negotiated_h2 = tls.get_ref().1.alpn_protocol() == Some(b"h2");
            Ok(TlsIo {
                io: TokioIo::new(tls),
                negotiated_h2,
            })
        })
    }
}

pub struct TlsIo {
    io: TokioIo<tokio_rustls::client::TlsStream<tokio::net::TcpStream>>,
    negotiated_h2: bool,
}

impl hyper::rt::Read for TlsIo {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: hyper::rt::ReadBufCursor<'_>,
    ) -> Poll<std::io::Result<()>> {
        Pin::new(&mut self.io).poll_read(cx, buf)
    }
}

impl hyper::rt::Write for TlsIo {
    fn poll_write(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<std::io::Result<usize>> {
        Pin::new(&mut self.io).poll_write(cx, buf)
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        Pin::new(&mut self.io).poll_flush(cx)
    }

    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<std::io::Result<()>> {
        Pin::new(&mut self.io).poll_shutdown(cx)
    }
}

impl hyper_util::client::legacy::connect::Connection for TlsIo {
    fn connected(&self) -> hyper_util::client::legacy::connect::Connected {
        if self.negotiated_h2 {
            hyper_util::client::legacy::connect::Connected::new().negotiated_h2()
        } else {
            hyper_util::client::legacy::connect::Connected::new()
        }
    }
}

pub fn tls_client(
    proxy: SocketAddr,
    server_name: &str,
    cfg: std::sync::Arc<rustls::ClientConfig>,
) -> Client<TlsConnectorSvc, Full<Bytes>> {
    let connector = TlsConnectorSvc {
        proxy,
        server_name: server_name.to_string(),
        tls: cfg.into(),
    };
    Client::builder(TokioExecutor::new()).build(connector)
}

pub fn tls_client_h2(
    proxy: SocketAddr,
    server_name: &str,
    cfg: std::sync::Arc<rustls::ClientConfig>,
) -> Client<TlsConnectorSvc, Full<Bytes>> {
    let connector = TlsConnectorSvc {
        proxy,
        server_name: server_name.to_string(),
        tls: cfg.into(),
    };
    Client::builder(TokioExecutor::new())
        .http2_only(true)
        .build(connector)
}
