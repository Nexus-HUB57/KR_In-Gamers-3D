// Blit linear -> sRGB 8-bit: exibe o render target HDR (Rgba16Float, linear)
// do viewport na superfície sRGB do egui, aplicando gamma 2.2 e fundo.
// Triângulo fullscreen gerado por vertex_index (sem vertex buffer) — 0 bytes
// de geometria, dentro de qualquer orçamento mobile do shader_gate.

@group(0) @binding(0) var linear_sampler: sampler;
@group(0) @binding(1) var src_tex: texture_2d<f32>;

struct VsOut {
    @builtin(position) pos: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vi: u32) -> VsOut {
    var p = array<vec2<f32>, 3>(vec2<f32>(-1.0, -1.0), vec2<f32>(3.0, -1.0), vec2<f32>(-1.0, 3.0));
    let xy = p[vi];
    var out: VsOut;
    out.pos = vec4<f32>(xy, 0.0, 1.0);
    out.uv = vec2<f32>((xy.x + 1.0) * 0.5, 1.0 - (xy.y + 1.0) * 0.5);
    return out;
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let c = textureSample(src_tex, linear_sampler, in.uv);
    // fora do triângulo de cena: usa clear color já em sRGB
    let srgb = pow(clamp(c.rgb, vec3<f32>(0.0), vec3<f32>(1.0)), vec3<f32>(1.0 / 2.2));
    return vec4<f32>(srgb, 1.0);
}
