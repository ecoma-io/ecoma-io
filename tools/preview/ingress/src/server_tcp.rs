use std::io;
use std::pin::Pin;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, OnceLock};
use std::task::{Context, Poll};
use std::time::{Duration, Instant};

use hyper::service::service_fn;
use hyper_util::rt::{TokioExecutor, TokioIo};
use tokio::io::{AsyncRead, AsyncWrite, ReadBuf};
use tokio::net::TcpListener;
use tokio::sync::watch;
use tokio_rustls::TlsAcceptor;

use crate::proxy::{handle_tcp, Proxy, TransportIo};

pub async fn serve_tcp(
    listener: TcpListener,
    listener_name: String,
    tls: bool,
    proxy: Proxy,
    connection_slots: Arc<tokio::sync::Semaphore>,
    keepalive_idle: Duration,
    mut removed: watch::Receiver<bool>,
) {
    loop {
        let accepted = tokio::select! {
            _ = removed.changed() => break,
            accepted = listener.accept() => accepted,
        };
        let Ok((stream, peer)) = accepted else {
            continue;
        };
        let Ok(permit) = connection_slots.clone().acquire_owned().await else {
            break;
        };
        let proxy = proxy.clone();
        let listener_name = listener_name.clone();
        tokio::spawn(async move {
            let _permit = permit;
            let last_activity = Arc::new(AtomicU64::new(now_millis()));
            let transport = match negotiate_transport(
                tls,
                &listener_name,
                &proxy,
                stream,
                keepalive_idle,
            )
            .await
            {
                Some(t) => t,
                None => return,
            };
            let io = TokioIo::new(IdleIo {
                io: transport,
                last_activity: last_activity.clone(),
            });
            let proxy_for_service = proxy.clone();
            let scheme: &'static str = if tls { "https" } else { "http" };
            let service = service_fn(move |req| {
                let proxy = proxy_for_service.clone();
                async move {
                    Ok::<_, std::convert::Infallible>(handle_tcp(&proxy, req, scheme, peer).await)
                }
            });
            let builder = hyper_util::server::conn::auto::Builder::new(TokioExecutor::new());
            let mut conn = Box::pin(builder.serve_connection_with_upgrades(io, service));
            tokio::select! {
                _ = &mut conn => {}
                _ = idle_watch(last_activity, keepalive_idle) => {
                    conn.as_mut().graceful_shutdown();
                    let _ = conn.as_mut().await;
                }
            }
        });
    }
}

async fn negotiate_transport(
    tls: bool,
    listener_name: &str,
    proxy: &Proxy,
    stream: tokio::net::TcpStream,
    keepalive_idle: Duration,
) -> Option<TransportIo> {
    if !tls {
        return Some(Box::new(stream) as TransportIo);
    }
    let snapshot = proxy.shared.snapshot();
    let plan = snapshot.listener_by_name(listener_name)?;
    let tls_cfg = plan.tls_cfg.clone()?;
    let acceptor = TlsAcceptor::from(tls_cfg);
    match tokio::time::timeout(keepalive_idle, acceptor.accept(stream)).await {
        Ok(Ok(s)) => Some(Box::new(s) as TransportIo),
        _ => None,
    }
}

struct IdleIo {
    io: TransportIo,
    last_activity: Arc<AtomicU64>,
}

impl IdleIo {
    fn touch(&self) {
        self.last_activity.store(now_millis(), Ordering::Relaxed);
    }
}

impl AsyncRead for IdleIo {
    fn poll_read(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &mut ReadBuf<'_>,
    ) -> Poll<io::Result<()>> {
        let res = Pin::new(&mut self.io).poll_read(cx, buf);
        if res.is_ready() {
            self.touch();
        }
        res
    }
}

impl AsyncWrite for IdleIo {
    fn poll_write(
        mut self: Pin<&mut Self>,
        cx: &mut Context<'_>,
        buf: &[u8],
    ) -> Poll<io::Result<usize>> {
        let res = Pin::new(&mut self.io).poll_write(cx, buf);
        if res.is_ready() {
            self.touch();
        }
        res
    }

    fn poll_flush(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.io).poll_flush(cx)
    }

    fn poll_shutdown(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<io::Result<()>> {
        Pin::new(&mut self.io).poll_shutdown(cx)
    }
}

fn now_millis() -> u64 {
    static ORIGIN: OnceLock<Instant> = OnceLock::new();
    ORIGIN.get_or_init(Instant::now).elapsed().as_millis() as u64
}

async fn idle_watch(last_activity: Arc<AtomicU64>, idle: Duration) {
    let idle_ms = idle.as_millis() as u64;
    let step = Duration::from_millis((idle_ms / 4).clamp(10, 1_000));
    loop {
        tokio::time::sleep(step).await;
        if now_millis().saturating_sub(last_activity.load(Ordering::Relaxed)) >= idle_ms {
            return;
        }
    }
}
