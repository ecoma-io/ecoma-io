use std::io::Write;
use std::os::unix::fs::OpenOptionsExt;
use std::path::PathBuf;

fn main() {
    let mut domains: Vec<String> = Vec::new();
    let mut out_dir = PathBuf::from(".");
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--out" => match args.next() {
                Some(v) => out_dir = PathBuf::from(v),
                None => usage_error("--out requires a value"),
            },
            a if a.starts_with('-') => usage_error(&format!("unknown flag {a}")),
            _ => domains.push(arg),
        }
    }
    if domains.is_empty() {
        usage_error("at least one DOMAIN is required");
    }
    let cert = rcgen::generate_simple_self_signed(domains).expect("generate certificate");
    std::fs::create_dir_all(&out_dir)
        .unwrap_or_else(|e| panic!("create {}: {e}", out_dir.display()));
    let cert_path = out_dir.join("cert.pem");
    let key_path = out_dir.join("key.pem");
    std::fs::write(&cert_path, cert.cert.pem())
        .unwrap_or_else(|e| panic!("write {}: {e}", cert_path.display()));
    let mut key_file = std::fs::OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(true)
        .mode(0o600)
        .open(&key_path)
        .unwrap_or_else(|e| panic!("open {}: {e}", key_path.display()));
    key_file
        .write_all(cert.key_pair.serialize_pem().as_bytes())
        .unwrap_or_else(|e| panic!("write {}: {e}", key_path.display()));
    println!("{}", cert_path.display());
    println!("{}", key_path.display());
}

fn usage_error(message: &str) -> ! {
    eprintln!("error: {message}");
    eprintln!("usage: gencert [--out DIR] DOMAIN [DOMAIN...]");
    std::process::exit(2);
}
