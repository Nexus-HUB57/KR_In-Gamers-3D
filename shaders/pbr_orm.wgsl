struct FrameUniforms {
    view_proj: mat4x4<f32>,
    model: mat4x4<f32>,
    camera_pos: vec4<f32>,
    sun_dir_intensity: vec4<f32>,
    sun_color: vec4<f32>,
};

struct MaterialParams {
    base_color_factor: vec4<f32>,
    // x = occlusion_strength, y = roughness_factor, z = metallic_factor, w = alpha_cutoff
    orm_factors: vec4<f32>,
};

@group(0) @binding(0) var<uniform> frame: FrameUniforms;
@group(1) @binding(0) var<uniform> mat: MaterialParams;
@group(1) @binding(1) var linear_sampler: sampler;
@group(1) @binding(2) var base_color_tex: texture_2d<f32>;
@group(1) @binding(3) var orm_tex: texture_2d<f32>;

struct VsIn {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
};

struct VsOut {
    @builtin(position) clip_pos: vec4<f32>,
    @location(0) world_pos: vec3<f32>,
    @location(1) world_normal: vec3<f32>,
    @location(2) uv: vec2<f32>,
};

const PI: f32 = 3.14159265359;

@vertex
fn vs_main(in: VsIn) -> VsOut {
    let world = frame.model * vec4<f32>(in.position, 1.0);
    let nmat = mat3x3<f32>(
        frame.model[0].xyz,
        frame.model[1].xyz,
        frame.model[2].xyz,
    );
    var out: VsOut;
    out.clip_pos = frame.view_proj * world;
    out.world_pos = world.xyz;
    out.world_normal = normalize(nmat * in.normal);
    out.uv = in.uv;
    return out;
}

fn d_ggx(ndoth: f32, alpha2: f32) -> f32 {
    let denom = ndoth * ndoth * (alpha2 - 1.0) + 1.0;
    return alpha2 / max(PI * denom * denom, 1e-5);
}

fn g_schlick_ggx(ndotx: f32, k: f32) -> f32 {
    return ndotx / max(ndotx * (1.0 - k) + k, 1e-5);
}

fn f_schlick(vdoth: f32, f0: vec3<f32>) -> vec3<f32> {
    return f0 + (vec3<f32>(1.0) - f0) * pow(clamp(1.0 - vdoth, 0.0, 1.0), 5.0);
}

@fragment
fn fs_main(in: VsOut) -> @location(0) vec4<f32> {
    let albedo_sample = textureSample(base_color_tex, linear_sampler, in.uv) * mat.base_color_factor;
    if (albedo_sample.a < mat.orm_factors.w) {
        discard;
    }

    // Empacotamento ORM em espaço Non-Color: R = AO, G = Roughness, B = Metallic
    let orm = textureSample(orm_tex, linear_sampler, in.uv).rgb;
    let ao = mix(1.0, orm.r, clamp(mat.orm_factors.x, 0.0, 1.0));
    let roughness = clamp(orm.g * mat.orm_factors.y, 0.045, 1.0);
    let metallic = clamp(orm.b * mat.orm_factors.z, 0.0, 1.0);

    let n = normalize(in.world_normal);
    let v = normalize(frame.camera_pos.xyz - in.world_pos);
    let l = normalize(-frame.sun_dir_intensity.xyz);
    let h = normalize(v + l);

    let ndotl = max(dot(n, l), 0.0);
    let ndotv = max(dot(n, v), 1e-4);
    let ndoth = max(dot(n, h), 0.0);
    let vdoth = max(dot(v, h), 0.0);

    let f0 = mix(vec3<f32>(0.04), albedo_sample.rgb, metallic);
    let alpha = roughness * roughness;
    let alpha2 = alpha * alpha;
    let k = ((roughness + 1.0) * (roughness + 1.0)) * 0.125;

    let d = d_ggx(ndoth, alpha2);
    let g = g_schlick_ggx(ndotv, k) * g_schlick_ggx(ndotl, k);
    let f = f_schlick(vdoth, f0);

    let specular = (d * g * f) / max(4.0 * ndotv * ndotl, 1e-4);
    let kd = (vec3<f32>(1.0) - f) * (1.0 - metallic);
    let diffuse = kd * albedo_sample.rgb / PI;

    let radiance = frame.sun_color.rgb * frame.sun_dir_intensity.w;
    let direct = (diffuse + specular) * radiance * ndotl;
    let ambient = albedo_sample.rgb * 0.08 * ao;

    return vec4<f32>(direct + ambient, albedo_sample.a);
}
