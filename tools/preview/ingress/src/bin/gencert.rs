use std::path::PathBuf;

fn main() {
    let mut domains: Vec<String> = Vec::new();
    let mut out_dir = PathBuf::from(".");
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        match arg.as_str() {
            "--out" => {
                out_dir = PathBuf::from(args.next().expect("--out requires a value"));
            }
            _ => domains.push(arg),
        }
    }
    if domains.is_empty() {
        eprintln!("usage: gencert [--out DIR] DOMAIN [DOMAIN...]");
        std::process::exit(2);
    }
    let cert = rcgen::generate_simple_self_signed(domains).expect("generate certificate");
    let cert_path = out_dir.join("cert.pem");
    let key_path = out_dir.join("key.pem");
    std::fs::write(&cert_path, cert.cert.pem()).expect("write cert");
    std::fs::write(&key_path, cert.key_pair.serialize_pem()).expect("write key");
    println!("{}", cert_path.display());
    println!("{}", key_path.display());
}
