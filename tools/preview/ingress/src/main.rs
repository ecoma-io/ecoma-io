fn main() {
    let config_path = std::env::args_os()
        .nth(1)
        .unwrap_or_else(|| std::ffi::OsString::from("config.yaml"));
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .expect("tokio runtime");
    runtime.block_on(async move {
        let (ready_tx, ready_rx) = tokio::sync::oneshot::channel();
        let run = tokio::spawn(preview_ingress::run(config_path.into(), ready_tx));
        if let Ok(ready) = ready_rx.await {
            for (name, addr) in ready.tcp {
                eprintln!("[listen] {name} tcp {addr}");
            }
        }
        let mut sigterm = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
            .expect("sigterm handler");
        tokio::select! {
            result = run => {
                match result {
                    Ok(Ok(())) => {}
                    Ok(Err(e)) => {
                        eprintln!("[fatal] {e}");
                        std::process::exit(1);
                    }
                    Err(e) => {
                        eprintln!("[fatal] ingress task failed: {e}");
                        std::process::exit(1);
                    }
                }
            }
            _ = tokio::signal::ctrl_c() => {
                std::process::exit(0);
            }
            _ = sigterm.recv() => {
                std::process::exit(0);
            }
        }
    });
}
