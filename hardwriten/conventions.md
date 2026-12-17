# Convenções Hard-Written (contratos de pipeline)

Regras fixas de asset do ecossistema In-Games — aplicadas pelo caminho
**nativo** `crates/glb_export` (padrão, sem atravessadores),
`tools/test_naming_rules.py` e pelos
testes Rust (nomenclatura duplicada proposital nos dois lados do gate: um
lado valida o que o outro exporta).

## Unidades e transformações

1. **1 unidade = 1 metro** (`unit_settings.scale_length == 1.0`) — erro de
   build se divergir.
2. **Pivô na base** do objeto (origem no chão) — `min_z ≈ origin_z` (± 0.02 m).
3. Escala e rotação **aplicadas** antes de exportar (`Ctrl+A → All Transforms`).
4. UV0 = texturas principais; **UV1 reservado** para lightmap (motor/xatlas).

## Materiais PBR

5. Principled BSDF só com texturas de imagem; **procedurais são bakes**.
6. Espaço **Non-Color** para não-cor: `Separate RGB` — canal **G → Roughness**,
   **B → Metallic** (padrão glTF); no export Unreal, empacotar **ORM**
   (R=AO, G=Roughness, B=Metallic) em uma única textura Non-Color.
7. Viewport Forge3D usa `orm_factors` (x=AO strength, y=rough, z=metal,
   w=alpha cutoff) multiplicando a textura ORM — mesmo contrato do shader
   `pbr_orm.wgsl`.

## Nomenclatura

8. Godot — sufixos: `-col` `-convcol` `-colonly` `-convcolonly` `-rigid`
   `-occ` `-occonly` `-navmesh` `-noimp`.
9. Unreal — prefixos: `UCX_<NomeDaMalha>_<NN>` (colisor), `SM_` (estática),
   `SK_` (esquelética).
10. LODs: `<Asset>_LOD0..LOD3` (razões 1.0/0.5/0.25/0.12, orçamento por
    gênero — teto provado no moto g(100): **hero props ≤2.000 tris no
    LOD0**, 1 material, textura ≤512²; o barril forjado do CIGKV
    (1.592 tris) é a referência. Orçamentos acima disso exigem prova
    de FPS no G100 antes de virar convenção).
11. Animações em loop: nome com `loop`/`cycle` **sem hífen** (Godot).

## Serialização (Git-friendly)

12. Snapshots de DAG em JSON pretty com `BTreeMap` — bytes idênticos entre
    máquinas; `schema_version` explícito; floats em `to_le_bytes`.
13. GLB: chunks alinhados a 4 (JSON pad 0x20, BIN pad 0x00); um bufferView
    por atributo (SoA no arquivo); `min/max` obrigatórios no POSITION.
14. Nada de Draco/KTX para assets destinados ao Godot 4.

## GLB gerado pelo Forge3D (contrato de arquivo)

15. `asset.generator = "forge3d-glb-export"`; `asset.version = "2.0"`.
16. Malhas vazias, índices fora do intervalo e contagens divergentes de
    atributos = **erro de export** (nunca arquivo inválido silencioso).

17. **Caminho nativo é o padrão**: asset novo nasce no Forge3D
    (`dag_core` → `glb_export` → `.glb` determinístico). Ferramenta
    externa (ex.: Blender, `tools/blender_batch_export.py`) é **legado/
    atravessador**: só para importar acervo antigo, nunca como etapa
    obrigatória do pipeline.
