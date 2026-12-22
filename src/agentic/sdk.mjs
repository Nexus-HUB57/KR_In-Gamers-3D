// Camada Agentic SDK · cliente unificado de modelagem 3D + live action e2e
// Superfície compatível com tripo3d.TripoClient (text_to_model, rig_model,
// retarget_animation, convert_model, wait_for_task, download_task_models…),
// com política de fornecedor rígida:
//   · provider 'native' (PADRÃO): execução in-process, zero rede, zero vendor.
//   · provider 'tripo'  (opt-in): exige escolha explícita + TRIPO_API_KEY tsk_.
// e2e_live() espelha scripts/e2e_live.py do tripo-python-sdk (budget guard,
// casos PASS/FAIL, relatório JSON) — no modo nativo tudo roda local, FTOK.

import { existsSync, mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { NativeForgeProvider } from './native.mjs';
import { TripoProvider } from './tripo.mjs';
import { sha256 } from '../forgenet/ledger.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ForgeAgentic {
  constructor({ provider = 'native', tripoApiKey = process.env.TRIPO_API_KEY, region = 'global', fetchImpl } = {}) {
    if (provider === 'native') {
      this.provider = new NativeForgeProvider();
    } else if (provider === 'tripo') {
      this.provider = new TripoProvider({ apiKey: tripoApiKey, region, fetch: fetchImpl });
      if (!this.provider.available()) {
        throw new Error('provider "tripo" é opt-in externo e exige TRIPO_API_KEY (prefixo tsk_) — o padrão nativo opera sem rede e sem chave');
      }
    } else {
      throw new Error(`provider desconhecido: ${provider} (use 'native' | 'tripo')`);
    }
    this.region = region;
  }

  get mode() {
    return this.provider.id;
  }
  get vendor() {
    return this.provider.vendor;
  }
  get isNative() {
    return this.provider.vendor === 'local-native';
  }

  // entradas de imagem: caminho local (bytes → digest) | URL | token — como no SDK Python
  _imageInput(image) {
    const s = String(image ?? '');
    if (existsSync(s)) {
      return `file-digest:${sha256(readFileSync(s).toString('base64')).slice(0, 24)}`;
    }
    return s;
  }

  // ---- ciclo create → wait → download (semântica idêntica ao tripo3d) ----
  async text_to_model(prompt, opts = {}) {
    return this.provider.submit('text_to_model', { prompt, ...opts });
  }
  async image_to_model(image, opts = {}) {
    return this.provider.submit('image_to_model', { image: this._imageInput(image), ...opts });
  }
  async multiview_to_model(images, opts = {}) {
    const list = Array.isArray(images) ? images : [images];
    return this.provider.submit('multiview_to_model', { images: list.map((i) => this._imageInput(i)), ...opts });
  }
  async text_to_image(prompt, opts = {}) {
    return this.provider.submit('text_to_image', { prompt, ...opts });
  }
  async texture_model(taskId, opts = {}) {
    return this.provider.submit('texture_model', { input_task_id: taskId, ...opts });
  }
  async check_riggable(taskId, opts = {}) {
    return this.provider.submit('check_riggable', { input_task_id: taskId, ...opts });
  }
  async rig_model(taskId, opts = {}) {
    return this.provider.submit('rig_model', { original_model_task_id: taskId, ...opts });
  }
  async retarget_animation(rigTaskId, animation = 'preset:walk', opts = {}) {
    return this.provider.submit('retarget_animation', { rig_task_id: rigTaskId, animation, ...opts });
  }
  async convert_model(taskId, format = 'GLB', opts = {}) {
    return this.provider.submit('convert_model', { input_task_id: taskId, format, ...opts });
  }
  async smart_lowpoly(taskId, opts = {}) {
    return this.provider.submit('smart_lowpoly', { input_task_id: taskId, ...opts });
  }
  async mesh_uv(taskId, opts = {}) {
    return this.provider.submit('mesh_uv', { input_task_id: taskId, ...opts });
  }
  async mesh_segmentation(taskId, opts = {}) {
    return this.provider.submit('mesh_segmentation', { input_task_id: taskId, ...opts });
  }
  async mesh_completion(taskId, opts = {}) {
    return this.provider.submit('mesh_completion', { input_task_id: taskId, ...opts });
  }
  async import_model(source, opts = {}) {
    return this.provider.submit('import_model', { source, ...opts });
  }

  async get_task(taskId) {
    return this.provider.get(taskId);
  }
  async wait_for_task(taskId, { timeout = 1800, pollMs = 200, verbose = false } = {}) {
    const started = Date.now();
    for (;;) {
      const t = await this.provider.get(taskId);
      if (verbose && typeof t.progress === 'number') console.error(`[sdk] ${taskId} ${t.status} ${t.progress}%`);
      if (t.status === 'success') return t;
      if (['failed', 'banned', 'expired', 'deleted', 'canceled'].includes(t.status)) {
        throw new Error(`${t.error_code ?? t.status}: ${t.error_msg ?? 'tarefa terminou sem sucesso'}`);
      }
      if (Date.now() - started > timeout * 1000) throw new Error(`timeout aguardando ${taskId}`);
      await sleep(pollMs);
    }
  }
  async list_tasks(ids = []) {
    if (typeof this.provider.list_tasks === 'function') return this.provider.list_tasks(ids);
    const tasks = [];
    for (const id of ids) tasks.push(await this.get_task(id));
    return { tasks, missed: [] };
  }
  async get_balance() {
    return this.provider.get_balance();
  }
  async get_usage(limit = 5) {
    return this.provider.get_usage(limit);
  }
  async download_task_models(task, dir) {
    const files = await this.provider.downloadModel(task);
    if (dir) {
      mkdirSync(dir, { recursive: true });
      for (const [key, f] of Object.entries(files)) {
        const p = join(dir, f.filename);
        writeFileSync(p, Buffer.from(f.base64, 'base64'));
        files[key] = { ...f, path: p };
      }
    }
    return files;
  }

  // ---- e2e live action completo (espelho de scripts/e2e_live.py) ----
  // modelagem → textura → rig-check → rig → retarget (live action + câmera)
  // → conversão → lowpoly → uv → segmentação → completion → import.
  // Cada caso PASS/FAIL com guard de orçamento e relatório JSON auditável.
  async e2e_live(spec = {}, { budget = 1500, workdir } = {}) {
    const prompt = spec.prompt ?? 'personagem guerreiro cc0 lowpoly';
    const before = (await this.get_balance()).balance;
    const cases = [];
    let stop = false;
    const guard = async () => {
      const now = (await this.get_balance()).balance;
      if (now - before > budget) {
        stop = true;
        cases.push({ case: 'budget', ok: false, detail: `gasto ${now - before} > orçamento ${budget}` });
      }
      return stop;
    };
    const run = async (name, create, expectModel = true) => {
      if (stop) return null;
      const started = Date.now();
      const record = { case: name, ok: false };
      try {
        if (await guard()) return null;
        const taskId = await create();
        record.task_id = taskId;
        const task = await this.wait_for_task(taskId, { timeout: spec.timeoutSec ?? 1800 });
        record.status = task.status;
        record.credits = task.credits_consumed;
        record.error_code = task.error_code;
        if (task.status !== 'success') throw new Error(`status=${task.status} code=${task.error_code} msg=${task.error_msg}`);
        if (expectModel) {
          const files = await this.download_task_models(task, workdir);
          const model = files.model;
          if (!model || model.bytes === 0) throw new Error(`download vazio: ${JSON.stringify(Object.keys(files))}`);
          record.files = { model: model.filename };
          record.bytes = model.bytes;
        }
        record.output_keys = Object.keys(task.output ?? {}).sort();
        record.ok = true;
        return task;
      } catch (err) {
        record.error = `${err.constructor.name}: ${err.message}`;
        return null;
      } finally {
        record.elapsed_ms = Date.now() - started;
        cases.push(record);
      }
    };
    const check = (name, ok, detail = null) => cases.push({ case: name, ok: Boolean(ok), detail });

    const base = await run('text_to_model', () => this.text_to_model(prompt, { detail: spec.detail ?? 'medium', texture: false, pbr: false }));
    const image = await run('text_to_image', () => this.text_to_image(spec.imagePrompt ?? `${prompt}, fundo branco`), false);
    if (base) {
      const textured = await run('texture_model', () => this.texture_model(base.task_id, { text_prompt: spec.texturePrompt ?? 'pbr cc0 nativo' }));
      const rigCheck = await run('check_riggable', () => this.check_riggable(base.task_id), false);
      if (rigCheck) check('rig_check.rig_type', Boolean(rigCheck.output.rig_type), rigCheck.output.rig_type ?? 'não riggable');
      const rig = rigCheck?.output?.riggable ? await run('rig_model', () => this.rig_model(base.task_id, { rig_type: rigCheck.output.rig_type })) : null;
      if (rig) {
        const retarget = await run('retarget_animation', () =>
          this.retarget_animation(rig.task_id, spec.animation ?? 'preset:walk', { bake_animation: true, shot: spec.shot ?? { mode: 'orbit' }, frames: spec.frames ?? 24, fps: spec.fps ?? 24 })
        );
        if (retarget) {
          await run('convert_model', () => this.convert_model(retarget.task_id, spec.format ?? 'GLB', { texture_task_id: textured?.task_id ?? base.task_id }));
        }
      }
      const lowpoly = await run('smart_lowpoly', () => this.smart_lowpoly(base.task_id, { face_limit: spec.faceLimit ?? 5000 }));
      if (lowpoly) await run('mesh_uv', () => this.mesh_uv(lowpoly.task_id));
      const seg = await run('mesh_segmentation', () => this.mesh_segmentation(base.task_id));
      if (seg) await run('mesh_completion', () => this.mesh_completion(seg.task_id));
      await run('import_model', () => this.import_model(base.output.model_url), false);
    }

    const usage = await this.get_usage(5);
    check('get_usage', Array.isArray(usage), `${usage.length} linha(s)`);
    const ids = cases.map((c) => c.task_id).filter(Boolean).slice(0, 10);
    if (ids.length) {
      const batch = await this.list_tasks(ids);
      check('list_tasks', batch.tasks.length === ids.length, `perdidos: ${batch.missed.length}`);
    }
    const after = (await this.get_balance()).balance;
    return {
      mode: this.mode,
      region: this.isNative ? 'inproc-native' : this.region,
      base_url: this.isNative ? 'inproc://local-native' : this.provider.base,
      balance_before: before,
      balance_after: after,
      spent: after - before,
      budget,
      passed: cases.filter((c) => c.ok).length,
      failed: cases.filter((c) => !c.ok).length,
      cases,
    };
  }
}

export function createClient(opts = {}) {
  return new ForgeAgentic(opts);
}
