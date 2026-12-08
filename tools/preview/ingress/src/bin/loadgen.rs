use std::net::SocketAddr;
use std::path::PathBuf;
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::task::{Context, Poll};
use std::time::{Duration, Instant};

use http::{Request, Uri};
use http_body_util::{BodyExt, Empty};
use hyper_util::client::legacy::connect::{Connected, Connection};
use hyper_util::client::legacy::Client;
use hyper_util::rt::{TokioExecutor, TokioIo};
use rustls::pki_types::CertificateDer;
use tokio_rustls::TlsConnector as TokioTlsConnector;

type BoxError = Box<dyn std::error::Error + Send + Sync>;

#[derive(Clone)]
struct HttpsConnector {
    proxy: SocketAddr,
    server_name: String,
    tls: TokioTlsConnector,
}

struct TlsIo {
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

impl Connection for TlsIo {
    fn connected(&self) -> Connected {
        if self.negotiated_h2 {
            Connected::new().negotiated_h2()
        } else {
            Connected::new()
        }
    }
}

impl tower_service::Service<Uri> for HttpsConnector {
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
            let name = rustls::pki_types::ServerName::try_from(svc.server_name.clone())?;
            let tls = svc.tls.connect(name, tcp).await?;
            let negotiated_h2 = tls.get_ref().1.alpn_protocol() == Some(b"h2");
            Ok(TlsIo {
                io: TokioIo::new(tls),
                negotiated_h2,
            })
        })
    }
}

fn load_ca(path: &PathBuf) -> Result<Vec<CertificateDer<'static>>, BoxError> {
    let pem = std::fs::read(path)?;
    let mut reader = std::io::BufReader::new(&pem[..]);
    Ok(rustls_pemfile::certs(&mut reader).collect::<Result<Vec<_>, _>>()?)
}

struct Args {
    proxy: SocketAddr,
    server_name: String,
    ca: PathBuf,
    host: String,
    path: String,
    seconds: u64,
    concurrency: usize,
    h2: bool,
}

fn parse_args() -> Result<Args, String> {
    let mut proxy = None;
    let mut server_name = None;
    let mut ca = None;
    let mut host = None;
    let mut path = "/".to_string();
    let mut seconds = 10;
    let mut concurrency = 8;
    let mut h2 = false;
    let mut it = std::env::args().skip(1);
    while let Some(a) = it.next() {
        match a.as_str() {
            "--server-name" => server_name = Some(it.next().ok_or("--server-name needs a value")?),
            "--ca" => ca = Some(it.next().ok_or("--ca needs a value")?),
            "--host" => host = Some(it.next().ok_or("--host needs a value")?),
            "--path" => path = it.next().ok_or("--path needs a value")?,
            "--seconds" => {
                seconds = it
                    .next()
                    .ok_or("--seconds needs a value")?
                    .parse()
                    .map_err(|_| "--seconds must be a number")?
            }
            "--concurrency" => {
                concurrency = it
                    .next()
                    .ok_or("--concurrency needs a value")?
                    .parse()
                    .map_err(|_| "--concurrency must be a number")?
            }
            "--h2" => h2 = true,
            _ => proxy = Some(a.parse().map_err(|_| format!("bad proxy addr {a}"))?),
        }
    }
    let proxy = proxy.ok_or("proxy addr is required")?;
    let server_name = server_name.ok_or("--server-name is required")?;
    let ca = PathBuf::from(ca.ok_or("--ca is required")?);
    let host = host.ok_or("--host is required")?;
    Ok(Args {
        proxy,
        server_name,
        ca,
        host,
        path,
        seconds,
        concurrency,
        h2,
    })
}

fn main() {
    let args = match parse_args() {
        Ok(a) => a,
        Err(e) => {
            eprintln!(
                "usage: loadgen [--server-name NAME] [--ca CA.pem] [--host HOST] [--path PATH] [--seconds N] [--concurrency N] [--h2] PROXY_ADDR\nerror: {e}"
            );
            std::process::exit(2);
        }
    };
    let runtime = tokio::runtime::Builder::new_multi_thread()
        .worker_threads(2)
        .enable_all()
        .build()
        .expect("runtime");
    runtime.block_on(run(args));
}

async fn run(args: Args) {
    let ca = match load_ca(&args.ca) {
        Ok(c) => c,
        Err(e) => {
            eprintln!("cannot load ca: {e}");
            std::process::exit(2);
        }
    };
    let alpn: &[&[u8]] = if args.h2 {
        &[b"h2", b"http/1.1"]
    } else {
        &[b"http/1.1"]
    };
    let mut roots = rustls::RootCertStore::empty();
    for cert in ca {
        let _ = roots.add(cert);
    }
    let mut cfg = rustls::ClientConfig::builder()
        .with_root_certificates(roots)
        .with_no_client_auth();
    cfg.alpn_protocols = alpn.iter().map(|p| p.to_vec()).collect();
    let connector = HttpsConnector {
        proxy: args.proxy,
        server_name: args.server_name.clone(),
        tls: Arc::new(cfg).into(),
    };
    let client: Client<HttpsConnector, Empty<bytes::Bytes>> =
        Client::builder(TokioExecutor::new()).build(connector);

    let ok = Arc::new(AtomicU64::new(0));
    let failed = Arc::new(AtomicU64::new(0));
    let deadline = Instant::now() + Duration::from_secs(args.seconds);
    let mut tasks = Vec::new();
    for _ in 0..args.concurrency {
        let client = client.clone();
        let ok = ok.clone();
        let failed = failed.clone();
        let host = args.host.clone();
        let path = args.path.clone();
        tasks.push(tokio::spawn(async move {
            while Instant::now() < deadline {
                let req = match Request::builder()
                    .uri(format!("https://{}{path}", host))
                    .header("host", &host)
                    .body(Empty::<bytes::Bytes>::new())
                {
                    Ok(r) => r,
                    Err(_) => break,
                };
                match client.request(req).await {
                    Ok(resp) if resp.status().is_success() => {
                        let _ = resp.into_body().collect().await;
                        ok.fetch_add(1, Ordering::Relaxed);
                    }
                    Ok(_) => {
                        failed.fetch_add(1, Ordering::Relaxed);
                    }
                    Err(_) => {
                        failed.fetch_add(1, Ordering::Relaxed);
                    }
                }
            }
        }));
    }
    for t in tasks {
        let _ = t.await;
    }
    let ok = ok.load(Ordering::Relaxed);
    let failed = failed.load(Ordering::Relaxed);
    let total_ms = args.seconds * 1000;
    println!(
        "requests_ok={ok} requests_failed={failed} rps={:.1}",
        ok as f64 / total_ms as f64 * 1000.0
    );
}
