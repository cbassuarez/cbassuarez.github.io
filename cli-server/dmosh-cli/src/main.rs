//! dmosh-cli: dmosh's own engine (dmosh-core) from the command line.
//!
//!   dmosh-cli '<options json>' <out.mp4> <input.mp4> [<second.mp4>]
//!
//! The options are dmosh-core's MoshOptions (effect, intensity, range, seed…).
//! Progress goes to stderr as "NN% what"; the output path to stdout.

use std::path::PathBuf;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 4 {
        eprintln!("usage: dmosh-cli '<options json>' <out.mp4> <input.mp4> [<second.mp4>]");
        std::process::exit(2);
    }
    let opts: dmosh_core::MoshOptions = match serde_json::from_str(&args[1]) {
        Ok(o) => o,
        Err(e) => {
            eprintln!("options: {e}");
            std::process::exit(2);
        }
    };
    let inputs: Vec<PathBuf> = args[3..].iter().map(PathBuf::from).collect();
    let progress = |p: f32, what: &str| eprintln!("{:.0}% {}", p * 100.0, what);
    match dmosh_core::mosh(&inputs, &opts, &progress) {
        Ok(out) => {
            if let Err(e) = std::fs::copy(&out, &args[2]) {
                eprintln!("copy: {e}");
                std::process::exit(1);
            }
            if let Some(dir) = out.parent() {
                let _ = std::fs::remove_dir_all(dir);
            }
            println!("{}", args[2]);
        }
        Err(e) => {
            eprintln!("{e}");
            std::process::exit(1);
        }
    }
}
