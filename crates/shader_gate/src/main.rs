//! CLI do shader_gate: varre `shaders/` e valida cada .wgsl contra o perfil.
//!
//! Uso:
//! ```text
//! cargo run --release -p shader_gate -- shaders --profile=desktop
//! cargo run --release -p shader_gate -- shaders --profile=mobile
//! ```
//! Exit code 0 = todos os shaders dentro do contrato; != 0 falha o build.

use shader_gate::{check_source, collect_wgsl, Profile};
use std::process::ExitCode;
use std::{env, fs, path::Path};

fn main() -> ExitCode {
    let args: Vec<String> = env::args().skip(1).collect();
    let profile = if args.iter().any(|a| a == "--profile=mobile") {
        Profile::Mobile
    } else {
        Profile::Desktop
    };
    let root = args
        .iter()
        .find(|a| !a.starts_with("--"))
        .cloned()
        .unwrap_or_else(|| "shaders".into());

    let mut files = Vec::new();
    collect_wgsl(Path::new(&root), &mut files);
    if files.is_empty() {
        eprintln!("[FAIL] nenhum arquivo .wgsl encontrado sob {root}");
        return ExitCode::FAILURE;
    }
    files.sort();

    let mut failed = false;
    for file in &files {
        match fs::read_to_string(file) {
            Ok(src) => match check_source(&src, profile) {
                Ok(stats) => println!(
                    "[OK] {} (bindings={}, entry_points={}, workgroup_max={}, expr_max={})",
                    file.display(),
                    stats.bindings,
                    stats.entry_points,
                    stats.workgroup_max,
                    stats.expressions_max
                ),
                Err(msg) => {
                    eprintln!("[FAIL] {}: {msg}", file.display());
                    failed = true;
                }
            },
            Err(e) => {
                eprintln!("[FAIL] {}: leitura falhou: {e}", file.display());
                failed = true;
            }
        }
    }

    if failed {
        eprintln!("shader-gate: perfil {profile:?} VIOLADO — build deve falhar");
        ExitCode::FAILURE
    } else {
        println!(
            "shader-gate: perfil {profile:?} OK ({} shaders validados)",
            files.len()
        );
        ExitCode::SUCCESS
    }
}
