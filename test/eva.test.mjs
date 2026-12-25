// EVA · espelho JS: paridade byte-a-byte com o Python (vetores dourados
// gerados por agents/Agente_Eva/agente_eva.py), injetividade amostral e
// integração ForgeNet (job eva.name submit -> worker -> aceito por
// re-execução; payload inválido recusado na porta).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BANCOS, FAMILIAS, ORDEM_PARTES, RADICES, nascimento, feistel,
  feistelInversa, classificarForma, sugestaoParaHash, capacidade,
} from '../src/eva/eva.mjs';
import { JobCoordinator, JobWorker, validateJobPayload } from '../src/forgenet/jobs.mjs';

// Vetores dourados gerados do Python (nascimento(dia, slot)) — se o JS
// divergir em banco, Feistel, forma, família ou fingerprint, reprova.
const VETORES = [
  {"dia": 0, "slot": 0, "token": "GOMU_GECO_NU_TUDOG_ECE", "era": 0, "forma": 3, "hibrido": true, "fingerprint": "c3c4eb56f49d4022c981ff773560644d13a7978131a4f60203227bd0cd0cccc6", "genoma": {"prefixo": "gomu", "tema": "geco", "ligacao": "nu", "radical": "tudog", "sufixo": "ece", "forma": 3}, "familias": {"prefixo": "cri", "tema": "uni", "ligacao": "uni", "radical": "uni", "sufixo": "cri"}},
  {"dia": 0, "slot": 1, "token": "dubiNogeMeLicolAru", "era": 0, "forma": 4, "hibrido": true, "fingerprint": "d09bd0d59fbcf33eedb13fae395a7083013db914d4936ff3f698ff81ce3a1aed", "genoma": {"prefixo": "dubi", "tema": "noge", "ligacao": "me", "radical": "licol", "sufixo": "aru", "forma": 4}, "familias": {"prefixo": "cri", "tema": "uni", "ligacao": "uni", "radical": "cri", "sufixo": "dev"}},
  {"dia": 0, "slot": 42, "token": "JUKA_FUNO_SE_FUZUZ_IMO", "era": 0, "forma": 3, "hibrido": true, "fingerprint": "2de4bf6ac31ca1517a19e742e963ad9b01e5fe8171095a01d0428b849dca3710", "genoma": {"prefixo": "juka", "tema": "funo", "ligacao": "se", "radical": "fuzuz", "sufixo": "imo", "forma": 3}, "familias": {"prefixo": "cri", "tema": "cri", "ligacao": "uni", "radical": "uni", "sufixo": "uni"}},
  {"dia": 0, "slot": 999999, "token": "RIPODUVENOLORUNAPI", "era": 0, "forma": 6, "hibrido": true, "fingerprint": "0c02d52ee9a28a8fd9a0fab808281e0b08563b6de7196448491f95bef33c1e28", "genoma": {"prefixo": "ripo", "tema": "duve", "ligacao": "no", "radical": "lorun", "sufixo": "api", "forma": 6}, "familias": {"prefixo": "cri", "tema": "cri", "ligacao": "uni", "radical": "uni", "sufixo": "dev"}},
  {"dia": 1, "slot": 0, "token": "vuzavezakomesukave", "era": 0, "forma": 0, "hibrido": true, "fingerprint": "871ba7ffff1ddd89cad5e29cf82dd819c35a6ba43550a147e36f5d3fd3b2d8f0", "genoma": {"prefixo": "vuza", "tema": "veza", "ligacao": "ko", "radical": "mesuk", "sufixo": "ave", "forma": 0}, "familias": {"prefixo": "cri", "tema": "dev", "ligacao": "uni", "radical": "cri", "sufixo": "dev"}},
  {"dia": 7, "slot": 123456, "token": "poveMekiKuJunufUke", "era": 0, "forma": 4, "hibrido": true, "fingerprint": "74beba67f25130de6fe054221e078cc130d3618f10d928093a1b351bc957a92b", "genoma": {"prefixo": "pove", "tema": "meki", "ligacao": "ku", "radical": "junuf", "sufixo": "uke", "forma": 4}, "familias": {"prefixo": "uni", "tema": "cri", "ligacao": "uni", "radical": "cri", "sufixo": "uni"}},
  {"dia": 1093, "slot": 1004999999, "token": "fuvoGugoKiLosufUka", "era": 0, "forma": 4, "hibrido": true, "fingerprint": "cbf77b199cd028cd837e5c489357972bd80490a8a0df52376bf94c1a471280c9", "genoma": {"prefixo": "fuvo", "tema": "gugo", "ligacao": "ki", "radical": "losuf", "sufixo": "uka", "forma": 4}, "familias": {"prefixo": "cri", "tema": "dev", "ligacao": "uni", "radical": "dev", "sufixo": "cri"}},
  {"dia": 1095, "slot": 0, "token": "LEGU_LEME_DO_GOSEZ_AMA_e01", "era": 1, "forma": 3, "hibrido": true, "fingerprint": "b0d0d9b7b28e6e5ac912c7c836c5d4673693254ea3780771634313b086e7f30e", "genoma": {"prefixo": "legu", "tema": "leme", "ligacao": "do", "radical": "gosez", "sufixo": "ama", "forma": 3}, "familias": {"prefixo": "cri", "tema": "uni", "ligacao": "uni", "radical": "dev", "sufixo": "cri"}},
  {"dia": 2000, "slot": 555, "token": "vizadidobanuzufade_e01", "era": 1, "forma": 0, "hibrido": true, "fingerprint": "8b87debd2d7ab8ef05e1b36185f29d03e0e886434230bd3ba51d42cb3a798a7a", "genoma": {"prefixo": "viza", "tema": "dido", "ligacao": "ba", "radical": "nuzuf", "sufixo": "ade", "forma": 0}, "familias": {"prefixo": "cri", "tema": "uni", "ligacao": "uni", "radical": "uni", "sufixo": "uni"}},
  {"dia": 5000, "slot": 42, "token": "jivotugupapavepoza_e04", "era": 4, "forma": 0, "hibrido": true, "fingerprint": "07e2bf7b52351d9f8320f17c5fc783a7a762f8e91fbb08459b966022d80c498f", "genoma": {"prefixo": "jivo", "tema": "tugu", "ligacao": "pa", "radical": "pavep", "sufixo": "oza", "forma": 0}, "familias": {"prefixo": "uni", "tema": "dev", "ligacao": "uni", "radical": "uni", "sufixo": "uni"}},
  {"dia": 280000, "slot": 0, "token": "pole.vogo.zu.lelok.ofo_eff", "era": 255, "forma": 7, "hibrido": true, "fingerprint": "53a02c61bf5e7b70c67510209beb6d13ed6a1f19a7cf87e950490e58acbdf7ec", "genoma": {"prefixo": "pole", "tema": "vogo", "ligacao": "zu", "radical": "lelok", "sufixo": "ofo", "forma": 7}, "familias": {"prefixo": "cri", "tema": "uni", "ligacao": "uni", "radical": "uni", "sufixo": "dev"}},
];

test('paridade com o Python: vetores dourados byte-a-byte', () => {
  for (const v of VETORES) {
    const cert = nascimento(v.dia, v.slot);
    assert.equal(cert.token, v.token, `dia ${v.dia} slot ${v.slot}`);
    assert.equal(cert.fingerprint, v.fingerprint);
    assert.equal(cert.era, v.era);
    assert.equal(cert.forma, v.forma);
    assert.equal(cert.hibrido, v.hibrido);
    assert.deepEqual(cert.genoma, v.genoma);
    assert.deepEqual(cert.familias, v.familias);
    assert.equal(cert.universal, true);
  }
});

test('bancos: tamanhos exatos, únicos, famílias ~30/30/40', () => {
  for (const nome of ORDEM_PARTES) {
    assert.equal(BANCOS[nome].length, RADICES[nome], nome);
    assert.equal(new Set(BANCOS[nome]).size, RADICES[nome], nome);
  }
  for (const nome of ['prefixo', 'radical', 'sufixo', 'tema']) {
    const fams = FAMILIAS[nome];
    for (const [fam, alvo] of [['dev', 0.3], ['cri', 0.3], ['uni', 0.4]]) {
      const pct = fams.filter((f) => f === fam).length / fams.length;
      assert.ok(Math.abs(pct - alvo) <= 0.02, `${nome}/${fam}: ${pct}`);
    }
  }
});

test('Feistel roundtrip e injetividade amostral de 200 mil nomes', () => {
  for (const s of [0, 1, 42, 999999, 2 ** 39, 2 ** 40 - 1]) {
    assert.equal(feistelInversa(feistel(s)), s);
  }
  const tokens = new Set();
  for (let slot = 0; slot < 200_000; slot++) tokens.add(nascimento(0, slot).token);
  assert.equal(tokens.size, 200_000);
});

test('8 formas distinguíveis e selos aprovados em amostra', () => {
  const vistas = new Set();
  for (let slot = 0; slot < 20_000; slot++) {
    const cert = nascimento(0, slot);
    assert.deepEqual(classificarForma(cert.token), [cert.forma, 0]);
    assert.equal(cert.universal, true, cert.token);
    vistas.add(cert.forma);
  }
  assert.equal(vistas.size, 8);
});

test('capacidade e sugestão por hash determinística', () => {
  const cap = capacidade();
  assert.equal(cap.nascimentos_por_era, 2 ** 40);
  assert.equal(cap.eras_marcador_eXX, 256);
  assert.equal(cap.nascimentos_totais, 2 ** 48);
  const h = 'a'.repeat(64);
  assert.deepEqual(sugestaoParaHash(h), sugestaoParaHash(h));
  assert.match(sugestaoParaHash(h).nota, /nomear/);
  assert.throws(() => sugestaoParaHash('xyz'), /SHA-256/);
  assert.throws(() => nascimento(0, 1_005_000_000), /alcance/);
});

test('ForgeNet eva.name: submit -> worker -> aceito por re-execução', () => {
  const coord = new JobCoordinator();
  const worker = new JobWorker().register(coord);
  const job = coord.submit({ type: 'eva.name', payload: { dia: 0, slot: 42 } });
  const r = worker.workOnce(coord);
  assert.equal(r.accepted, true);
  assert.equal(job.status, 'done');
  assert.equal(job.receipt.verifiedBy, 're-execution');
  assert.equal(job.receipt.result.nome, 'JUKA_FUNO_SE_FUZUZ_IMO');
  assert.equal(job.receipt.result.fingerprint,
    '2de4bf6ac31ca1517a19e742e963ad9b01e5fe8171095a01d0428b849dca3710');
  assert.equal(job.receipt.result.certidao.token, job.receipt.result.nome);
  assert.match(job.receipt.result.nota, /nomear/);
});

test('ForgeNet eva.name: payload inválido recusado na porta', () => {
  const coord = new JobCoordinator();
  for (const payload of [
    { dia: -1, slot: 0 }, { dia: 0, slot: -1 },
    { dia: 0, slot: 1_005_000_000 }, { dia: 0.5, slot: 0 },
    { dia: 0 }, { slot: 0 }, { dia: 0, slot: 0, extra: 1 },
    { dia: 999_999_999, slot: 0 }, { dia: '0', slot: 0 },
  ]) {
    assert.throws(() => coord.submit({ type: 'eva.name', payload }),
      /payload inválido/, JSON.stringify(payload));
  }
  assert.equal(coord.stats().jobs.queued, 0);
  // validação dos jobs de asset intacta
  assert.throws(() => validateJobPayload('asset.hash', {}), /dataB64/);
  assert.throws(() => validateJobPayload('asset.hash',
    { dataB64: Buffer.from('x').toString('base64'), dia: 0 }),
  /campo não permitido/);
});
