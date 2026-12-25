// ZFORGE 3D — API pública (barrel)
// Uso como biblioteca: import { compileSpecToGLB, ... } from 'zforge3d'

// kernel
export { v3, vAdd, vSub, vScale, vDot, vCross, vLen, vNorm, vLerp,
  quatIdentity, quatFromEulerXYZ, quatFromAxisAngle, quatNorm, quatMul, quatRotateVec } from './core/math.js';
export { mulberry32, hashSeed, rngFromSeed } from './core/prng.js';
export { valueNoise3, fbm3, valueNoise2Tile, fbm2Tile } from './core/noise.js';
export { Mesh, weld } from './core/mesh.js';

// geometria
export { plane, box, uvSphere, cylinder, cone, capsule, torus, lathe, fixWinding } from './geometry/primitives.js';
export { displace, twist, taper, mirror, smooth, subdivide, dropDegenerateTris, applyModifiers } from './geometry/modifiers.js';

// materiais + texturas
export { MaterialPBR, PRESETS, listPresets, resolveMaterial, hexToRGB } from './materials/pbr.js';
export { encodePNG, decodePNG } from './texture/png.js';
export { bakeSet, bakePNGs } from './texture/baker.js';

// animação
export { angleAt, buildClipChannels, CHANNEL_MODES } from './anim/articulation.js';

// export/import
export { sceneToGLB } from './export/gltf.js';
export { sceneToOBJ, sceneToSTL, worldTransforms } from './export/obj-stl.js';
export { generatePreviewHTML } from './export/preview.js';
export { parseGLB, readAccessor, inspectGLB } from './import/gltf.js';

// spec (contrato declarativo)
export { validateSpec, specSchemaText, SHAPES, MODIFIERS, ANIM_MODES, AXES, ASSET_SPEC_VERSION } from './spec/schema.js';
export { compileSpec, compileSpecToGLB } from './spec/compiler.js';

// rag
export { tokenize, TextEmbedder, cosine } from './rag/embed.js';
export { Bm25Index, BM25_K1, BM25_B } from './rag/bm25.js';
export { VectorStore, RRF_K } from './rag/store.js';
export { chunkText, indexDirectory, ensureKnowledgeIndexed, retrieveContext, retrieveContextRerank } from './rag/pipeline.js';
// W1 — rerank cross-encoder via Provider HTTP (plug point RerankProvider)
export { HttpReranker, NoopReranker, validateAndSortRerank, RERANK_MODEL, RERANK_RETRIEVE_K } from './rag/rerank.js';
// W2 — quantização int8 (semântica sqlite-vec)
export { quantize, dequantize, cosineInt8, QuantizedStore, QUANT_SCHEMA_VERSION } from './rag/quant.js';
// Fase 3 — gate de escala ANN (HNSW só >~50k vetores)
export { SearchMode, HnswIndex, HNSW_MIN_VECTORS, HNSW_M, HNSW_M0, HNSW_EF_CONSTRUCT, HNSW_EF_SEARCH } from './rag/ann.js';

// qa de GLB (Fase C)
export { validateGLB } from './import/validate.js';
export { optimizeGLB, simulateACMR, tipsify, DEFAULT_CACHE_SIZE } from './export/optimize.js';

// mcp
export { TOOLS, RESOURCES, PROMPTS, makeCtx, handleMessage, startStdio, KNOWLEDGE_DIR } from './mcp/server.js';
