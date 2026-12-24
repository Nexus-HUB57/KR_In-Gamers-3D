//! # shader_gate — Validador headless de shaders WGSL para CI/CD
//!
//! Usa o parser/validador oficial [naga] (o mesmo backend do wgpu) para
//! validar sintaxe, tipos e escopos de recursos, além de impor o **orçamento
//! mobile**: limite de bindings, workgroup invocations e contagem de
//! expressões IR por entry point. Retorna código de saída != 0 quando um PR
//! viola o orçamento ou o perfil desktop diverge do mobile.
//!
//! [naga]: https://github.com/gfx-rs/wgpu/tree/trunk/naga

use naga::valid::{Capabilities, ValidationFlags, Validator};
use std::path::{Path, PathBuf};

/// Orçamento do perfil mobile (alvo: GPUs móveis de 2 clusters).
pub const MOBILE_MAX_BINDINGS: usize = 16;
pub const MOBILE_MAX_WORKGROUP_INVOCATIONS: u32 = 256;
pub const MOBILE_MAX_EXPRESSIONS: usize = 2048;

/// Perfil de validação.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Profile {
    Desktop,
    Mobile,
}

/// Estatísticas extraídas do módulo validado (painel/relatório).
#[derive(Clone, Debug, Default)]
pub struct ShaderStats {
    pub bindings: usize,
    pub entry_points: usize,
    pub workgroup_max: u32,
    pub expressions_max: usize,
}

/// Valida o fonte WGSL: parse -> validação semântica -> orçamento (mobile).
pub fn check_source(source: &str, profile: Profile) -> Result<ShaderStats, String> {
    let module = naga::front::wgsl::parse_str(source)
        .map_err(|e| format!("erro de parse WGSL:\n{}", e.emit_to_string(source)))?;

    let mut validator = Validator::new(ValidationFlags::all(), Capabilities::empty());
    let _module_info = validator
        .validate(&module)
        .map_err(|e| format!("validação semântica falhou:\n{:?}", e))?;

    let mut stats = ShaderStats {
        bindings: module
            .global_variables
            .iter()
            .filter(|(_, g)| g.binding.is_some())
            .count(),
        entry_points: module.entry_points.len(),
        ..Default::default()
    };

    for ep in &module.entry_points {
        let [x, y, z] = ep.workgroup_size;
        let total = x.saturating_mul(y).saturating_mul(z);
        stats.workgroup_max = stats.workgroup_max.max(total);
        let exprs = ep.function.expressions.len();
        stats.expressions_max = stats.expressions_max.max(exprs);

        if profile == Profile::Mobile {
            if ep.workgroup_size_overrides.is_some() {
                return Err(format!(
                    "mobile: '{}' usa override de workgroup — não avaliável estaticamente",
                    ep.name
                ));
            }
            if total > MOBILE_MAX_WORKGROUP_INVOCATIONS {
                return Err(format!(
                    "mobile: workgroup '{}' tem {total} invocations (limite {MOBILE_MAX_WORKGROUP_INVOCATIONS})",
                    ep.name
                ));
            }
            if exprs > MOBILE_MAX_EXPRESSIONS {
                return Err(format!(
                    "mobile: '{}' tem {exprs} expressões IR (limite {MOBILE_MAX_EXPRESSIONS})",
                    ep.name
                ));
            }
        }
    }

    if profile == Profile::Mobile && stats.bindings > MOBILE_MAX_BINDINGS {
        return Err(format!(
            "mobile: {} bindings excedem o limite {MOBILE_MAX_BINDINGS}",
            stats.bindings
        ));
    }

    Ok(stats)
}

/// Coleta recursivamente todos os arquivos .wgsl sob `root`.
pub fn collect_wgsl(dir: &Path, out: &mut Vec<PathBuf>) {
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let p = entry.path();
        if p.is_dir() {
            collect_wgsl(&p, out);
        } else if p.extension().and_then(|s| s.to_str()) == Some("wgsl") {
            out.push(p);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const VALID: &str = r#"
        @group(0) @binding(0) var<uniform> frame: vec4<f32>;
        @vertex fn vs_main(@location(0) pos: vec3<f32>) -> @builtin(position) vec4<f32> {
            return vec4<f32>(pos + frame.xyz, frame.w);
        }
    "#;

    #[test]
    fn shader_valido_passa_nos_dois_perfis() {
        assert!(check_source(VALID, Profile::Desktop).is_ok());
        assert!(check_source(VALID, Profile::Mobile).is_ok());
    }

    #[test]
    fn erro_de_sintaxe_falha_com_contexto() {
        let err = check_source("@vertex fn (", Profile::Desktop).unwrap_err();
        assert!(err.contains("parse"), "erro: {err}");
    }

    #[test]
    fn erro_de_tipo_falha() {
        // naga 30 detecta a conversão impossível já no parse WGSL
        // (no naga 24 ela só aparecia na validação semântica).
        let bad = "@fragment fn fs() -> @location(0) vec4<f32> { return 1.0; }";
        let err = check_source(bad, Profile::Desktop).unwrap_err();
        assert!(
            err.contains("parse") || err.contains("validação"),
            "tipo divergente deve falhar: {err}"
        );
    }

    #[test]
    fn erro_semantico_falha() {
        // parse válido, semântica inválida: dois globais no mesmo binding
        let bad = r#"
            @group(0) @binding(0) var<uniform> a: vec4<f32>;
            @group(0) @binding(0) var<uniform> b: vec4<f32>;
            @fragment fn fs() -> @location(0) vec4<f32> { return a + b; }
        "#;
        let err = check_source(bad, Profile::Desktop).unwrap_err();
        assert!(
            err.contains("validação"),
            "binding duplicado deve falhar na validação semântica: {err}"
        );
    }

    #[test]
    fn mobile_rejeita_estouro_de_bindings() {
        let mut src = String::new();
        for i in 0..17 {
            src.push_str(&format!("@group(0) @binding({i}) var t{i}: texture_2d<f32>;\n"));
        }
        src.push_str("@fragment fn fs() -> @location(0) vec4<f32> { return vec4<f32>(0.0); }");
        assert!(check_source(&src, Profile::Desktop).is_ok());
        let err = check_source(&src, Profile::Mobile).unwrap_err();
        assert!(err.contains("bindings"), "erro: {err}");
    }

    #[test]
    fn mobile_rejeita_workgroup_grande() {
        let src = "@compute @workgroup_size(32, 32, 1) fn cs() {}";
        let err = check_source(src, Profile::Mobile).unwrap_err();
        assert!(err.contains("workgroup"), "erro: {err}");
    }

    #[test]
    fn stats_extrai_bindings_e_expressoes() {
        let stats = check_source(VALID, Profile::Desktop).unwrap();
        assert_eq!(stats.bindings, 1);
        assert_eq!(stats.entry_points, 1);
        assert!(stats.expressions_max > 0);
    }
}
