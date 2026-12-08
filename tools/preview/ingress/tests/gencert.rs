use std::os::unix::fs::PermissionsExt;
use std::path::PathBuf;
use std::process::{Command, Output};

fn temp_out_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!("lrp-gencert-test-{}-{name}", std::process::id()));
    std::fs::remove_dir_all(&dir).ok();
    dir
}

fn run(args: &[&str]) -> Output {
    Command::new(env!("CARGO_BIN_EXE_gencert"))
        .args(args)
        .output()
        .expect("run gencert")
}

fn stderr_text(output: &Output) -> String {
    String::from_utf8_lossy(&output.stderr).into_owned()
}

#[test]
fn creates_missing_out_dir_and_writes_key_owner_only() {
    let out = temp_out_dir("creates-dir");
    let output = run(&["--out", out.to_str().expect("utf8 out"), "app.test"]);
    assert!(output.status.success(), "stderr: {}", stderr_text(&output));
    let key_mode = std::fs::metadata(out.join("key.pem"))
        .expect("key exists")
        .permissions()
        .mode();
    assert_eq!(key_mode & 0o777, 0o600, "key.pem must be owner-only");
    let cert_pem = std::fs::read_to_string(out.join("cert.pem")).expect("cert readable");
    assert!(cert_pem.contains("BEGIN CERTIFICATE"));
    std::fs::remove_dir_all(&out).ok();
}

#[test]
fn exits_with_usage_error_when_out_has_no_value() {
    let output = run(&["--out"]);
    assert_eq!(output.status.code(), Some(2));
    assert!(stderr_text(&output).contains("--out requires a value"));
}

#[test]
fn rejects_unknown_flag_instead_of_issuing_cert() {
    let out = temp_out_dir("unknown-flag");
    let output = run(&["--outh", "certs", "app.test"]);
    assert_eq!(output.status.code(), Some(2));
    assert!(stderr_text(&output).contains("unknown flag --outh"));
    assert!(
        !out.join("cert.pem").exists(),
        "no certificate may be issued"
    );
    std::fs::remove_dir_all(&out).ok();
}
