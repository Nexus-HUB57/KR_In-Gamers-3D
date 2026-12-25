#!/usr/bin/env node
// Harness de medição real da Forge3D — missão Lucas 2026-12-24:
// "corrigir o que está inflado e medir o que não for medido...
//  não quero palavras bonitas ou simulações... quero real e genuíno".
//
// Mede SOMENTE o que existe neste checkout:
//   - assets GLB: geometria real parseada do chunk JSON (vértices,
//     triângulos via accessors), materiais, imagens, bytes, SHA-256,
//     determinismo (hash estável entre leituras) e tempo de parse;
//   - código: linhas Rust/Node versionadas, arquivos de teste, workflows;
//   - catálogo: entradas do registro de bibliotecas (catálogo, não
//     bibliotecas instaladas — a distinção é o ponto);
//   - claims inflados ainda presentes na vitrine (README/package.json).
// O que não pode ser medido aqui vai para `nao_medido`, declarado —
// nunca estimado como fato.
//
// Uso: node scripts/measure-real.mjs [--out panel/measured-status.json]
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join, extname } from 'node:path';
import { performance } from 'node:perf_hooks';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const outArg = process.argv.indexOf('--out');
const outPath = outArg >= 0 ? join(root, process.argv[outArg + 1]) : join(root, 'panel/measured-status.json');

const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// ---- GLB: parse real do container (header + chunk JSON) ----
function medirGlb(rel) {
  const buf = readFileSync(join(root, rel));
  const tempos = [];
  let gltf = null;
  for (let i = 0; i < 5; i++) {
    const t0 = performance.now();
    if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${rel}: magic GLB inválido`);
    const jsonLen = buf.readUInt32LE(12);
    gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));
    tempos.push(performance.now() - t0);
  }
  tempos.sort((a, b) => a - b);
  let vertices = 0, triangulos = 0, primitivas = 0;
  for (const mesh of gltf.meshes ?? []) {
    for (const prim of mesh.primitives ?? []) {
      primitivas++;
      const pos = gltf.accessors?.[prim.attributes?.POSITION];
      if (pos) vertices += pos.count;
      const idx = prim.indices !== undefined ? gltf.accessors?.[prim.indices] : null;
      triangulos += Math.floor((idx ? idx.count : (pos?.count ?? 0)) / 3);
    }
  }
  const hash1 = sha256(buf);
  const hash2 = sha256(readFileSync(join(root, rel)));
  return {
    arquivo: rel,
    bytes: buf.length,
    meshes: (gltf.meshes ?? []).length,
    primitivas,
    vertices,
    triangulos,
    materiais: (gltf.materials ?? []).length,
    imagens: (gltf.images ?? []).length,
    animacoes: (gltf.animations ?? []).length,
    sha256: hash1,
    deterministico: hash1 === hash2,
    parse_ms_mediana: Number(tempos[2].toFixed(3)),
  };
}

// ---- código versionado ----
function contarLinhas(dir, exts) {
  let linhas = 0, arquivos = 0;
  const walk = (d) => {
    for (const nome of readdirSync(d)) {
      if (nome === 'node_modules' || nome === 'target' || nome.startsWith('.')) continue;
      const p = join(d, nome);
      if (statSync(p).isDirectory()) walk(p);
      else if (exts.includes(extname(nome))) {
        arquivos++;
        linhas += readFileSync(p, 'utf8').split('\n').length;
      }
    }
  };
  walk(join(root, dir));
  return { arquivos, linhas };
}

const glbs = readdirSync(join(root, 'assets'))
  .filter((n) => n.endsWith('.glb'))
  .sort()
  .map((n) => medirGlb(`assets/${n}`));

const workflows = readdirSync(join(root, '.github/workflows')).filter((n) => n.endsWith('.yml'));
const agendados = workflows.filter((n) =>
  readFileSync(join(root, '.github/workflows', n), 'utf8').includes('schedule:'));
const libs = JSON.parse(readFileSync(join(root, 'data/libraries.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const readme = readFileSync(join(root, 'README.md'), 'utf8');

const TERMOS_INFLADOS = ['x122', 'GPU descentralizada', '1 BTC autorizado',
  'engenharia reversa', 'loop perpétuo', 'força computacional'];
const claims = {};
for (const t of TERMOS_INFLADOS) {
  claims[t] = {
    readme_ocorrencias: readme.split(t).length - 1,
    package_json: pkg.description.includes(t),
  };
}

const medicao = {
  schema_version: 1,
  generated_at: new Date().toISOString(),
  metodo: 'scripts/measure-real.mjs — parse GLB real, SHA-256, contagem de código versionado; sem estimativas',
  assets_glb: glbs,
  codigo: {
    rust: contarLinhas('crates', ['.rs']),
    node_src: contarLinhas('src', ['.mjs']),
    testes_node_arquivos: readdirSync(join(root, 'test')).filter((n) => n.endsWith('.test.mjs')).length,
  },
  workflows: { total: workflows.length, agendados: agendados.length, agendados_lista: agendados },
  catalogo_bibliotecas: {
    entradas_registro: libs.libraries.length,
    nota: 'catálogo de referências em data/libraries.json — NÃO são bibliotecas instaladas nem dependências do build',
  },
  claims_inflados_na_vitrine: claims,
  nao_medido: [
    'GPU descentralizada / rede ForgeNet com nós externos: nenhum nó externo medido neste checkout — protótipo local',
    'multiplicador x122: nenhum benchmark comparativo reproduzível — simulação, não medição',
    'reserva BTC / investimento 1 BTC: nenhum saldo ou custódia provados aqui — plano em código',
    'F2 por prompt (pensou, criou) e vídeo nativo: capacidades futuras, não existentes',
    'veredito F1 no moto g(100) de Lucas: pendente — olho e dedo dele decidem (inclui o Apache)',
    'Zu Arukheea live-action: roteiro/spec em docs/ZU_ARUKHEEA_LIVE_ACTION.md, video_present=false — nenhum video existe ainda',
  ],
};

writeFileSync(outPath, JSON.stringify(medicao, null, 2) + '\n');
console.log(`Medição real gravada em ${outPath.replace(root + '/', '')} (${medicao.generated_at})`);
for (const a of glbs) {
  console.log(`  ${a.arquivo}: ${a.vertices} verts, ${a.triangulos} tris, ${a.bytes} bytes, parse ${a.parse_ms_mediana} ms, determinístico=${a.deterministico}`);
}
console.log(`  Rust: ${medicao.codigo.rust.linhas} linhas/${medicao.codigo.rust.arquivos} arquivos · Node src: ${medicao.codigo.node_src.linhas} linhas · testes: ${medicao.codigo.testes_node_arquivos} arquivos`);
console.log(`  Workflows: ${workflows.length} (${agendados.length} agendados) · catálogo: ${libs.libraries.length} entradas (registro, não instalação)`);
