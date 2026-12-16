//! # viewport_wgpu — Viewport PBR em tempo real do Forge3D
//!
//! Fecha o ciclo até o frame na GPU (P3) e adiciona o painel de edição
//! (P4): a malha nasce do **DAG**, passa por `encode_glb` + `decode_glb`
//! (round-trip glTF 2.0 bit a bit) e é desenhada com `shaders/pbr_orm.wgsl`
//! (Principled BSDF, empacotamento ORM, IBL simplificado) num target
//! offscreen linear (Rgba16Float) com depth buffer, blitted para a
//! superfície sRGB do egui via `shaders/blit_srgb.wgsl`.
//!
//! O painel direito (egui) edita **escala/translação dos nós do DAG** e os
//! fatores ORM em tempo real — cada edição re-avalia o grafo, re-exporta o
//! .glb, re-decodifica e sobe novos buffers para a GPU, provando o pipeline
//! não destrutivo de ponta a ponta.
//!
//! Padrão de render integrado ao egui via `egui_wgpu::Callback`
//! (prepare -> render offscreen; paint -> blit no render pass do egui),
//! idêntico ao exemplo oficial `custom3d_wgpu` do eframe 0.38 (wgpu 30).

use eframe::egui;
use eframe::egui_wgpu::wgpu::util::DeviceExt as _;
use eframe::egui_wgpu::{self, wgpu};
use std::sync::{Arc, Mutex};

// ---------------------------------------------------------------------------
// Estruturas compartilhadas CPU/GPU (bytemuck Pod — layout WGSL 1:1)
// ---------------------------------------------------------------------------

#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct Vertex {
    position: [f32; 3],
    normal: [f32; 3],
    uv: [f32; 2],
}

/// Espelha `struct FrameUniforms` de shaders/pbr_orm.wgsl.
#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct FrameUniforms {
    view_proj: [[f32; 4]; 4],
    model: [[f32; 4]; 4],
    camera_pos: [f32; 4],
    sun_dir_intensity: [f32; 4],
    sun_color: [f32; 4],
}

/// Espelha `struct MaterialParams` de shaders/pbr_orm.wgsl.
#[repr(C)]
#[derive(Clone, Copy, bytemuck::Pod, bytemuck::Zeroable)]
struct MaterialParams {
    base_color_factor: [f32; 4],
    // x = occlusion_strength, y = roughness_factor, z = metallic_factor, w = alpha_cutoff
    orm_factors: [f32; 4],
}

/// Estado editável pelo painel (compartilhado UI <-> callback GPU).
#[derive(Clone)]
struct ViewState {
    scale: [f32; 3],
    offset: [f32; 3],
    base_color: [f32; 4],
    orm: [f32; 4],
    sun_intensity: f32,
    auto_rotate: bool,
    speed: f32,
    angle: f32,
    viewport_px: [u32; 2],
    verts: usize,
    tris: usize,
}

impl Default for ViewState {
    fn default() -> Self {
        Self {
            scale: [1.4, 1.4, 1.4],
            offset: [0.0, -0.7, 0.0],
            base_color: [0.78, 0.36, 0.18, 1.0],
            orm: [1.0, 0.45, 0.25, 0.0],
            sun_intensity: 3.5,
            auto_rotate: true,
            speed: 0.8,
            angle: 0.0,
            viewport_px: [800, 600],
            verts: 0,
            tris: 0,
        }
    }
}

// ---------------------------------------------------------------------------
// Recursos GPU persistentes (renderer.callback_resources)
// ---------------------------------------------------------------------------

struct MeshBuffers {
    vertex: wgpu::Buffer,
    index: wgpu::Buffer,
    count: u32,
}

struct Offscreen {
    _color: wgpu::Texture,
    color_view: wgpu::TextureView,
    _depth: wgpu::Texture,
    depth_view: wgpu::TextureView,
    bind: wgpu::BindGroup,
    size: [u32; 2],
}

/// Recursos compartilhados entre App (thread UI) e o callback de render.
struct RenderResources {
    device: wgpu::Device,
    pbr_pipeline: wgpu::RenderPipeline,
    blit_pipeline: wgpu::RenderPipeline,
    frame_bg: wgpu::BindGroup,
    material_bg: wgpu::BindGroup,
    frame_buf: wgpu::Buffer,
    mat_buf: wgpu::Buffer,
    blit_bgl: wgpu::BindGroupLayout,
    sampler: wgpu::Sampler,
    mesh: Arc<Mutex<MeshBuffers>>,
    offscreen: Mutex<Offscreen>,
}

// ---------------------------------------------------------------------------
// Matemática de câmera (coluna-major,右手)
// ---------------------------------------------------------------------------

fn mat4_mul(a: [[f32; 4]; 4], b: [[f32; 4]; 4]) -> [[f32; 4]; 4] {
    let mut out = [[0.0; 4]; 4];
    for c in 0..4 {
        for r in 0..4 {
            out[c][r] = (0..4).map(|k| a[k][r] * b[c][k]).sum();
        }
    }
    out
}

fn mat4_perspective(fov_y_rad: f32, aspect: f32, near: f32, far: f32) -> [[f32; 4]; 4] {
    let f = 1.0 / (fov_y_rad * 0.5).tan();
    [
        [f / aspect, 0.0, 0.0, 0.0],
        [0.0, f, 0.0, 0.0],
        [0.0, 0.0, far / (near - far), -1.0],
        [0.0, 0.0, (far * near) / (near - far), 0.0],
    ]
}

fn mat4_look_at(eye: [f32; 3], target: [f32; 3], up: [f32; 3]) -> [[f32; 4]; 4] {
    let sub = |a: [f32; 3], b: [f32; 3]| [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    let dot = |a: [f32; 3], b: [f32; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let norm = |v: [f32; 3]| {
        let len = dot(v, v).sqrt().max(1e-6);
        [v[0] / len, v[1] / len, v[2] / len]
    };
    let cross = |a: [f32; 3], b: [f32; 3]| {
        [
            a[1] * b[2] - a[2] * b[1],
            a[2] * b[0] - a[0] * b[2],
            a[0] * b[1] - a[1] * b[0],
        ]
    };
    let f = norm(sub(target, eye));
    let s = norm(cross(f, up));
    let u = cross(s, f);
    [
        [s[0], u[0], -f[0], 0.0],
        [s[1], u[1], -f[1], 0.0],
        [s[2], u[2], -f[2], 0.0],
        [-dot(s, eye), -dot(u, eye), dot(f, eye), 1.0],
    ]
}

fn mat4_rot_y(angle: f32) -> [[f32; 4]; 4] {
    let (s, c) = angle.sin_cos();
    [
        [c, 0.0, -s, 0.0],
        [0.0, 1.0, 0.0, 0.0],
        [s, 0.0, c, 0.0],
        [0.0, 0.0, 0.0, 1.0],
    ]
}

// ---------------------------------------------------------------------------
// Pipeline: malha do DAG -> GLB -> decode -> buffers GPU
// ---------------------------------------------------------------------------

/// Avalia o DAG (cube + translate), aplica UVs de teste, faz o round-trip
/// `.glb` (encode + decode) e devolve a malha exata que foi serializada —
/// o viewport consome SEMPRE o binário glTF 2.0, nunca a malha em memória.
fn build_roundtripped_mesh(scale: [f32; 3], offset: [f32; 3]) -> dag_core::MeshSoA {
    use dag_core::{DagEvaluator, DagNode, NodeOp};

    let mut dag = DagEvaluator::new();
    dag.insert(DagNode {
        id: 1,
        op: NodeOp::PrimitiveCube { scale },
        inputs: vec![],
    });
    dag.insert(DagNode {
        id: 2,
        op: NodeOp::Translate { offset },
        inputs: vec![1],
    });
    let mut mesh = dag.eval(2).expect("falha ao avaliar DAG");
    for (i, uv) in mesh.uvs.iter_mut().enumerate() {
        *uv = [(i % 2) as f32, ((i / 2) % 2) as f32];
    }

    let glb = glb_export::encode_glb(&mesh, "SM_PreviewCube").expect("encode GLB");
    let (_, decoded) = glb_export::decode_glb(&glb).expect("decode GLB");
    assert_eq!(decoded, mesh, "round-trip .glb deve ser bit a bit");
    decoded
}

fn upload_mesh(device: &wgpu::Device, mesh: &dag_core::MeshSoA) -> MeshBuffers {
    let vertices: Vec<Vertex> = (0..mesh.positions.len())
        .map(|i| Vertex {
            position: mesh.positions[i],
            normal: mesh.normals[i],
            uv: mesh.uvs[i],
        })
        .collect();
    let vertex = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("glb_vertices"),
        contents: bytemuck::cast_slice(&vertices),
        usage: wgpu::BufferUsages::VERTEX,
    });
    let index = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
        label: Some("glb_indices"),
        contents: bytemuck::cast_slice(&mesh.indices),
        usage: wgpu::BufferUsages::INDEX,
    });
    MeshBuffers {
        vertex,
        index,
        count: mesh.indices.len() as u32,
    }
}

fn create_1x1_texture(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    format: wgpu::TextureFormat,
    rgba: [u8; 4],
) -> wgpu::TextureView {
    let size = wgpu::Extent3d {
        width: 1,
        height: 1,
        depth_or_array_layers: 1,
    };
    let tex = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("fallback_1x1"),
        size,
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::TEXTURE_BINDING | wgpu::TextureUsages::COPY_DST,
        view_formats: &[],
    });
    queue.write_texture(
        wgpu::TexelCopyTextureInfo {
            texture: &tex,
            mip_level: 0,
            origin: wgpu::Origin3d::ZERO,
            aspect: wgpu::TextureAspect::All,
        },
        &rgba,
        wgpu::TexelCopyBufferLayout {
            offset: 0,
            bytes_per_row: Some(4),
            rows_per_image: Some(1),
        },
        size,
    );
    tex.create_view(&wgpu::TextureViewDescriptor::default())
}

fn create_offscreen(
    device: &wgpu::Device,
    blit_bgl: &wgpu::BindGroupLayout,
    sampler: &wgpu::Sampler,
    size: [u32; 2],
) -> Offscreen {
    let (w, h) = (size[0].max(1), size[1].max(1));
    let extent = wgpu::Extent3d {
        width: w,
        height: h,
        depth_or_array_layers: 1,
    };
    let color = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("pbr_offscreen"),
        size: extent,
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        // Target linear (HDR): o blit aplica gamma 2.2 para a superfície sRGB.
        format: wgpu::TextureFormat::Rgba16Float,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::TEXTURE_BINDING,
        view_formats: &[],
    });
    let color_view = color.create_view(&wgpu::TextureViewDescriptor::default());
    let depth = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("pbr_depth"),
        size: extent,
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: wgpu::TextureFormat::Depth32Float,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        view_formats: &[],
    });
    let depth_view = depth.create_view(&wgpu::TextureViewDescriptor::default());
    let bind = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("blit_bind"),
        layout: blit_bgl,
        entries: &[
            wgpu::BindGroupEntry {
                binding: 0,
                resource: wgpu::BindingResource::Sampler(sampler),
            },
            wgpu::BindGroupEntry {
                binding: 1,
                resource: wgpu::BindingResource::TextureView(&color_view),
            },
        ],
    });
    Offscreen {
        _color: color,
        color_view,
        _depth: depth,
        depth_view,
        bind,
        size,
    }
}

// ---------------------------------------------------------------------------
// Callback de render (prepare -> PBR offscreen; paint -> blit sRGB)
// ---------------------------------------------------------------------------

#[derive(Clone)]
struct ViewportPainter {
    state: Arc<Mutex<ViewState>>,
}

impl egui_wgpu::CallbackTrait for ViewportPainter {
    fn prepare(
        &self,
        _device: &wgpu::Device,
        queue: &wgpu::Queue,
        _screen: &egui_wgpu::ScreenDescriptor,
        egui_encoder: &mut wgpu::CommandEncoder,
        resources: &mut egui_wgpu::CallbackResources,
    ) -> Vec<wgpu::CommandBuffer> {
        let res: &RenderResources = resources.get().expect("RenderResources ausentes");
        let s = self.state.lock().unwrap();

        // Uniforms de frame: câmera orbital fixa + rotação do modelo.
        let aspect = s.viewport_px[0].max(1) as f32 / s.viewport_px[1].max(1) as f32;
        let eye = [3.2, 2.2, 3.2];
        let frame = FrameUniforms {
            view_proj: mat4_mul(
                mat4_perspective(45.0_f32.to_radians(), aspect, 0.1, 100.0),
                mat4_look_at(eye, [0.0, 0.0, 0.0], [0.0, 1.0, 0.0]),
            ),
            model: mat4_rot_y(s.angle),
            camera_pos: [eye[0], eye[1], eye[2], 1.0],
            sun_dir_intensity: [-0.45, -0.8, -0.4, s.sun_intensity],
            sun_color: [1.0, 0.97, 0.92, 1.0],
        };
        queue.write_buffer(&res.frame_buf, 0, bytemuck::bytes_of(&frame));
        let mat = MaterialParams {
            base_color_factor: s.base_color,
            orm_factors: s.orm,
        };
        queue.write_buffer(&res.mat_buf, 0, bytemuck::bytes_of(&mat));

        // Resize do offscreen (a área do painel muda entre frames).
        {
            let mut off = res.offscreen.lock().unwrap();
            if off.size != s.viewport_px {
                *off = create_offscreen(&res.device, &res.blit_bgl, &res.sampler, s.viewport_px);
            }
        }

        // PBR render pass -> offscreen linear + depth.
        {
            let off = res.offscreen.lock().unwrap();
            let mesh = res.mesh.lock().unwrap();
            let mut pass = egui_encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("pbr_pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &off.color_view,
                    resolve_target: None,
                    depth_slice: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(wgpu::Color {
                            r: 0.02,
                            g: 0.03,
                            b: 0.05,
                            a: 1.0,
                        }),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: Some(wgpu::RenderPassDepthStencilAttachment {
                    view: &off.depth_view,
                    depth_ops: Some(wgpu::Operations {
                        load: wgpu::LoadOp::Clear(1.0),
                        store: wgpu::StoreOp::Store,
                    }),
                    stencil_ops: None,
                }),
                timestamp_writes: None,
                occlusion_query_set: None,
                multiview_mask: None,
            });
            pass.set_pipeline(&res.pbr_pipeline);
            pass.set_bind_group(0, &res.frame_bg, &[]);
            pass.set_bind_group(1, &res.material_bg, &[]);
            pass.set_vertex_buffer(0, mesh.vertex.slice(..));
            pass.set_index_buffer(mesh.index.slice(..), wgpu::IndexFormat::Uint32);
            pass.draw_indexed(0..mesh.count, 0, 0..1);
        }
        Vec::new()
    }

    fn paint(
        &self,
        info: egui::PaintCallbackInfo,
        render_pass: &mut wgpu::RenderPass<'static>,
        resources: &egui_wgpu::CallbackResources,
    ) {
        let res: &RenderResources = resources.get().expect("RenderResources ausentes");
        {
            // Tamanho da área para o próximo prepare (lag de 1 frame).
            let vp = info.viewport_in_pixels();
            let mut s = self.state.lock().unwrap();
            s.viewport_px = [vp.width_px.max(1) as u32, vp.height_px.max(1) as u32];
        }
        let off = res.offscreen.lock().unwrap();
        render_pass.set_pipeline(&res.blit_pipeline);
        render_pass.set_bind_group(0, &off.bind, &[]);
        render_pass.draw(0..3, 0..1); // triângulo fullscreen (vertex_index)
    }
}

// ---------------------------------------------------------------------------
// App eframe
// ---------------------------------------------------------------------------

struct App {
    state: Arc<Mutex<ViewState>>,
    mesh: Arc<Mutex<MeshBuffers>>,
    device: wgpu::Device,
    applied: ([f32; 3], [f32; 3]), // (scale, offset) já aplicados
}

impl App {
    fn new(cc: &eframe::CreationContext<'_>) -> Option<Self> {
        let rs = cc.wgpu_render_state.as_ref()?;
        let device = rs.device.clone();
        let queue = rs.queue.clone();

        // Malha inicial via round-trip .glb (o pipeline nunca pula o binário).
        let mesh0 = build_roundtripped_mesh(
            ViewState::default().scale,
            ViewState::default().offset,
        );
        let mesh = Arc::new(Mutex::new(upload_mesh(&device, &mesh0)));

        let state = Arc::new(Mutex::new(ViewState::default()));
        state.lock().unwrap().verts = mesh0.positions.len();
        state.lock().unwrap().tris = mesh0.tri_count();

        // ------------------------------------------------------------------
        // Shaders (os mesmos arquivos validados pelo shader_gate)
        // ------------------------------------------------------------------
        let pbr_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("pbr_orm"),
            source: wgpu::ShaderSource::Wgsl(include_str!("../../../shaders/pbr_orm.wgsl").into()),
        });
        let blit_shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
            label: Some("blit_srgb"),
            source: wgpu::ShaderSource::Wgsl(
                include_str!("../../../shaders/blit_srgb.wgsl").into(),
            ),
        });

        // ------------------------------------------------------------------
        // Bind group layouts
        // ------------------------------------------------------------------
        let frame_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("frame_bgl"),
            entries: &[wgpu::BindGroupLayoutEntry {
                binding: 0,
                visibility: wgpu::ShaderStages::VERTEX_FRAGMENT,
                ty: wgpu::BindingType::Buffer {
                    ty: wgpu::BufferBindingType::Uniform,
                    has_dynamic_offset: false,
                    min_binding_size: None,
                },
                count: None,
            }],
        });
        let material_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("material_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Buffer {
                        ty: wgpu::BufferBindingType::Uniform,
                        has_dynamic_offset: false,
                        min_binding_size: None,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 2,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 3,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
            ],
        });
        let blit_bgl = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
            label: Some("blit_bgl"),
            entries: &[
                wgpu::BindGroupLayoutEntry {
                    binding: 0,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Sampler(wgpu::SamplerBindingType::Filtering),
                    count: None,
                },
                wgpu::BindGroupLayoutEntry {
                    binding: 1,
                    visibility: wgpu::ShaderStages::FRAGMENT,
                    ty: wgpu::BindingType::Texture {
                        sample_type: wgpu::TextureSampleType::Float { filterable: true },
                        view_dimension: wgpu::TextureViewDimension::D2,
                        multisampled: false,
                    },
                    count: None,
                },
            ],
        });

        // ------------------------------------------------------------------
        // Pipelines (PBR offscreen linear; blit para a superfície sRGB do egui)
        // ------------------------------------------------------------------
        let pbr_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("pbr_pipeline_layout"),
            bind_group_layouts: &[Some(&frame_bgl), Some(&material_bgl)],
            immediate_size: 0,
        });
        let pbr_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("pbr_orm_pipeline"),
            layout: Some(&pbr_layout),
            vertex: wgpu::VertexState {
                module: &pbr_shader,
                entry_point: Some("vs_main"),
                buffers: &[Some(wgpu::VertexBufferLayout {
                    array_stride: std::mem::size_of::<Vertex>() as u64,
                    step_mode: wgpu::VertexStepMode::Vertex,
                    attributes: &wgpu::vertex_attr_array![
                        0 => Float32x3,
                        1 => Float32x3,
                        2 => Float32x2,
                    ],
                })],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &pbr_shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: wgpu::TextureFormat::Rgba16Float,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                cull_mode: Some(wgpu::Face::Back),
                ..Default::default()
            },
            depth_stencil: Some(wgpu::DepthStencilState {
                format: wgpu::TextureFormat::Depth32Float,
                depth_write_enabled: Some(true),
                depth_compare: Some(wgpu::CompareFunction::Less),
                stencil: Default::default(),
                bias: Default::default(),
            }),
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        });

        let blit_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
            label: Some("blit_pipeline_layout"),
            bind_group_layouts: &[Some(&blit_bgl)],
            immediate_size: 0,
        });
        let blit_pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
            label: Some("blit_srgb_pipeline"),
            layout: Some(&blit_layout),
            vertex: wgpu::VertexState {
                module: &blit_shader,
                entry_point: Some("vs_main"),
                buffers: &[],
                compilation_options: Default::default(),
            },
            fragment: Some(wgpu::FragmentState {
                module: &blit_shader,
                entry_point: Some("fs_main"),
                targets: &[Some(wgpu::ColorTargetState {
                    format: rs.target_format,
                    blend: Some(wgpu::BlendState::REPLACE),
                    write_mask: wgpu::ColorWrites::ALL,
                })],
                compilation_options: Default::default(),
            }),
            primitive: wgpu::PrimitiveState {
                topology: wgpu::PrimitiveTopology::TriangleList,
                cull_mode: None,
                ..Default::default()
            },
            depth_stencil: None,
            multisample: Default::default(),
            multiview_mask: None,
            cache: None,
        });

        // ------------------------------------------------------------------
        // Buffers, texturas 1x1 de fallback e bind groups
        // ------------------------------------------------------------------
        let frame_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("frame_uniforms"),
            contents: bytemuck::bytes_of(&FrameUniforms {
                view_proj: [[0.0; 4]; 4],
                model: [[0.0; 4]; 4],
                camera_pos: [3.2, 2.2, 3.2, 1.0],
                sun_dir_intensity: [-0.45, -0.8, -0.4, 3.5],
                sun_color: [1.0, 0.97, 0.92, 1.0],
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let frame_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("frame_bg"),
            layout: &frame_bgl,
            entries: &[wgpu::BindGroupEntry {
                binding: 0,
                resource: frame_buf.as_entire_binding(),
            }],
        });

        let mat_buf = device.create_buffer_init(&wgpu::util::BufferInitDescriptor {
            label: Some("material_params"),
            contents: bytemuck::bytes_of(&MaterialParams {
                base_color_factor: ViewState::default().base_color,
                orm_factors: ViewState::default().orm,
            }),
            usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        });
        let sampler = device.create_sampler(&wgpu::SamplerDescriptor {
            mag_filter: wgpu::FilterMode::Linear,
            min_filter: wgpu::FilterMode::Linear,
            ..Default::default()
        });
        // base_color: 1x1 sRGB branco; ORM: 1x1 Non-Color neutro (fatores
        // controlam AO/roughness/metallic no shader, conforme contrato P2).
        let base_view = create_1x1_texture(
            &device,
            &queue,
            wgpu::TextureFormat::Rgba8UnormSrgb,
            [255, 255, 255, 255],
        );
        let orm_view = create_1x1_texture(
            &device,
            &queue,
            wgpu::TextureFormat::Rgba8Unorm,
            [255, 255, 255, 255],
        );
        let material_bg = device.create_bind_group(&wgpu::BindGroupDescriptor {
            label: Some("material_bg"),
            layout: &material_bgl,
            entries: &[
                wgpu::BindGroupEntry {
                    binding: 0,
                    resource: mat_buf.as_entire_binding(),
                },
                wgpu::BindGroupEntry {
                    binding: 1,
                    resource: wgpu::BindingResource::Sampler(&sampler),
                },
                wgpu::BindGroupEntry {
                    binding: 2,
                    resource: wgpu::BindingResource::TextureView(&base_view),
                },
                wgpu::BindGroupEntry {
                    binding: 3,
                    resource: wgpu::BindingResource::TextureView(&orm_view),
                },
            ],
        });

        let offscreen = Mutex::new(create_offscreen(
            &device,
            &blit_bgl,
            &sampler,
            [800, 600],
        ));

        // Recursos persistentes ao lado do render pass do egui
        // (o pipeline deve viver tanto quanto o callback).
        rs.renderer.write().callback_resources.insert(RenderResources {
            device: device.clone(),
            pbr_pipeline,
            blit_pipeline,
            frame_bg,
            material_bg,
            frame_buf,
            mat_buf,
            blit_bgl,
            sampler,
            mesh: mesh.clone(),
            offscreen,
        });

        Some(Self {
            state,
            mesh,
            device: device.clone(),
            applied: (ViewState::default().scale, ViewState::default().offset),
        })
    }

    fn inspector_ui(&mut self, ui: &mut egui::Ui) {
        let mut s = self.state.lock().unwrap();
        ui.heading("Forge3D — DAG");
        ui.separator();

        ui.label(egui::RichText::new("Nó 1 · PrimitiveCube").strong());
        for k in 0..3 {
            ui.add(
                egui::Slider::new(&mut s.scale[k], 0.1..=4.0).text(["Escala X", "Escala Y", "Escala Z"][k]),
            );
        }
        ui.separator();
        ui.label(egui::RichText::new("Nó 2 · Translate").strong());
        for k in 0..3 {
            ui.add(
                egui::Slider::new(&mut s.offset[k], -3.0..=3.0).text(["Offset X", "Offset Y", "Offset Z"][k]),
            );
        }
        ui.separator();
        ui.label(egui::RichText::new("Material · Principled BSDF (ORM)").strong());
        {
            let mut rgb3 = [s.base_color[0], s.base_color[1], s.base_color[2]];
            ui.color_edit_button_rgb(&mut rgb3);
            s.base_color = [rgb3[0], rgb3[1], rgb3[2], 1.0];
        }
        let orm_labels = ["AO strength", "Roughness factor", "Metallic factor", "Alpha cutoff"];
        let orm_ranges: [(f32, f32); 4] = [(0.0, 1.0), (0.04, 1.0), (0.0, 1.0), (0.0, 0.99)];
        for k in 0..4 {
            ui.add(egui::Slider::new(
                &mut s.orm[k],
                orm_ranges[k].0..=orm_ranges[k].1,
            ).text(orm_labels[k]));
        }
        ui.separator();
        ui.label(egui::RichText::new("Luz").strong());
        ui.add(egui::Slider::new(&mut s.sun_intensity, 0.0..=8.0).text("Intensidade do sol"));
        ui.separator();
        ui.checkbox(&mut s.auto_rotate, "Rotação automática");
        ui.add_enabled(s.auto_rotate, egui::Slider::new(&mut s.speed, 0.1..=3.0).text("Velocidade"));
        ui.separator();
        ui.label(format!("Malha: {} verts / {} tris", s.verts, s.tris));
        ui.label("Pipeline: DAG → encode .glb → decode → GPU");
        ui.separator();
        if ui.button("Snapshot JSON determinístico no console").clicked() {
            println!("[Forge3D] snapshot não implementado no bin — ver dag_core::to_deterministic_json");
        }
    }

    fn viewport_ui(&mut self, ui: &mut egui::Ui) {
        let size = ui.available_size();
        let (rect, response) = ui.allocate_exact_size(size, egui::Sense::drag());
        let dragged = response.dragged();
        let dx = response.drag_motion().x;
        drop(response);
        {
            let mut s = self.state.lock().unwrap();
            if dragged {
                s.angle += dx * 0.01;
                s.auto_rotate = false;
            }
        }
        if dragged {
            ui.ctx().request_repaint();
        }
        let painter = ViewportPainter {
            state: self.state.clone(),
        };
        ui.painter()
            .add(egui_wgpu::Callback::new_paint_callback(rect, painter));
    }

    fn maybe_rebuild_mesh(&mut self) {
        let (scale, offset) = {
            let s = self.state.lock().unwrap();
            (s.scale, s.offset)
        };
        if scale == self.applied.0 && offset == self.applied.1 {
            return;
        }
        // Re-avalia o DAG e refaz o round-trip .glb (edição não destrutiva).
        let mesh = build_roundtripped_mesh(scale, offset);
        *self.mesh.lock().unwrap() = upload_mesh(&self.device, &mesh);
        {
            let mut s = self.state.lock().unwrap();
            s.verts = mesh.positions.len();
            s.tris = mesh.tri_count();
        }
        self.applied = (scale, offset);
    }
}

impl eframe::App for App {
    /// Lógica não-UI (rotação/anim) — chamada também com a janela oculta.
    fn logic(&mut self, ctx: &egui::Context, _frame: &mut eframe::Frame) {
        let dt = ctx.input(|i| i.unstable_dt);
        let mut s = self.state.lock().unwrap();
        if s.auto_rotate {
            s.angle += dt * s.speed;
            ctx.request_repaint();
        }
    }

    /// UI raiz (egui 0.38: painéis recebem &mut Ui, não Context).
    fn ui(&mut self, ui: &mut egui::Ui, _frame: &mut eframe::Frame) {
        egui::Panel::right("dag_inspector")
            .resizable(false)
            .show(ui, |ui| self.inspector_ui(ui));
        egui::CentralPanel::default().show(ui, |ui| self.viewport_ui(ui));
        self.maybe_rebuild_mesh();
    }
}

fn main() -> eframe::Result {
    let options = eframe::NativeOptions {
        viewport: egui::ViewportBuilder::default()
            .with_inner_size([1280.0, 768.0])
            .with_title("Forge3D — Viewport PBR ORM (Rust + WebGPU + egui)"),
        ..Default::default()
    };
    eframe::run_native(
        "forge3d",
        options,
        Box::new(|cc| Ok(Box::new(App::new(cc).expect("falha ao iniciar viewport wgpu")))),
    )
}
