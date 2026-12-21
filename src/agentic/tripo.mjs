// Camada Agentic SDK · adaptador Tripo apiv3 (OPT-IN EXTERNO EXPLÍCITO)
// Espelha a superfície do tripo-python-sdk 1.x (apiv3) em Node, sem SDK Python:
// mesmas rotas, mesmo ciclo create → wait → download. NUNCA é o caminho padrão:
// o provider nativo cobre tudo offline; este adaptador só entra se o chamador
// pedir provider:'tripo' E fornecer TRIPO_API_KEY (prefixo tsk_).
// Referência de rotas: Tripo-Developer/tripo-python-sdk · docs/API.md (apiv3).

export const APIV3_ROUTES = {
  text_to_model: { method: 'POST', path: '/v3/generation/text-to-model' },
  image_to_model: { method: 'POST', path: '/v3/generation/image-to-model' },
  multiview_to_model: { method: 'POST', path: '/v3/generation/multiview-to-model' },
  text_to_image: { method: 'POST', path: '/v3/generation/text-to-image' },
  texture_model: { method: 'POST', path: '/v3/models/texture' },
  convert_model: { method: 'POST', path: '/v3/models/convert' },
  import_model: { method: 'POST', path: '/v3/models/import' },
  check_riggable: { method: 'POST', path: '/v3/animations/rig-check' },
  rig_model: { method: 'POST', path: '/v3/animations/rig' },
  retarget_animation: { method: 'POST', path: '/v3/animations/retarget' },
  mesh_segmentation: { method: 'POST', path: '/v3/mesh/segment' },
  mesh_completion: { method: 'POST', path: '/v3/mesh/complete' },
  smart_lowpoly: { method: 'POST', path: '/v3/mesh/decimate' },
  mesh_uv: { method: 'POST', path: '/v3/mesh/uv' },
};

export const TASK_STATUS = {
  QUEUED: 'queued',
  RUNNING: 'running',
  SUCCESS: 'success',
  FAILED: 'failed',
  BANNED: 'banned',
  EXPIRED: 'expired',
  DELETED: 'deleted',
  CANCELED: 'canceled',
  UNKNOWN: 'unknown',
};

const DONE = new Set(['success', 'failed', 'banned', 'expired', 'deleted', 'canceled']);

function normalizeTask(raw) {
  return {
    task_id: raw.task_id,
    type: raw.type,
    status: String(raw.status ?? 'unknown').toLowerCase(),
    progress: Number(raw.progress) || 0,
    output: raw.output ?? {},
    credits_consumed: raw.credits_consumed ?? 0,
    error_code: raw.error_code ?? null,
    error_msg: raw.error_msg ?? null,
    raw,
  };
}

export class TripoProvider {
  constructor({ apiKey = process.env.TRIPO_API_KEY, region = 'global', fetch: fetchImpl } = {}) {
    this.apiKey = apiKey ?? null;
    this.base = region === 'cn' ? 'https://openapi.tripo3d.com' : 'https://openapi.tripo3d.ai';
    this._fetch = fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  get id() {
    return 'tripo-apiv3';
  }
  get vendor() {
    return 'external-opt-in';
  }
  available() {
    return typeof this.apiKey === 'string' && this.apiKey.startsWith('tsk_');
  }
  capabilities() {
    return Object.keys(APIV3_ROUTES);
  }

  async _request(method, path, body) {
    const res = await this._fetch(`${this.base}${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`tripo apiv3 ${method} ${path} → HTTP ${res.status}`);
    const payload = await res.json();
    if (payload && typeof payload === 'object' && 'code' in payload && payload.code !== 0) {
      throw new Error(`tripo apiv3 ${method} ${path} → code ${payload.code}: ${payload.message ?? ''}`);
    }
    return payload && typeof payload === 'object' && 'data' in payload ? payload.data : payload;
  }

  _mapParams(type, p = {}) {
    const { prompt, image, images, input_task_id, rig_task_id, original_model_task_id, animation, ...rest } = p;
    switch (type) {
      case 'text_to_model':
      case 'text_to_image':
        return { input: { prompt }, ...rest };
      case 'image_to_model':
        return { input: { image }, ...rest };
      case 'multiview_to_model':
        return { input: { images }, ...rest };
      case 'texture_model':
        return { model: input_task_id, text_prompt: rest.text_prompt, ...rest };
      case 'check_riggable':
        return { model: input_task_id, ...rest };
      case 'rig_model':
        return { original_model_task_id: original_model_task_id ?? input_task_id, rig_type: p.rig_type, spec: p.spec, out_format: p.out_format, ...rest };
      case 'retarget_animation':
        return { original_model_task_id: rig_task_id ?? input_task_id, animation, bake_animation: p.bake_animation, ...rest };
      case 'convert_model':
        return { model: input_task_id, format: p.format, face_limit: p.face_limit, ...rest };
      case 'import_model':
        return { url: p.source, ...rest };
      default:
        return { model: input_task_id, ...rest };
    }
  }

  async submit(type, params = {}) {
    const route = APIV3_ROUTES[type];
    if (!route) throw new Error(`tipo sem rota apiv3 mapeada: ${type}`);
    const data = await this._request(route.method, route.path, this._mapParams(type, params));
    if (!data?.task_id) throw new Error(`tripo apiv3 não retornou task_id para ${type}`);
    return data.task_id;
  }

  async get(taskId) {
    const data = await this._request('GET', `/v3/tasks/${taskId}`);
    return normalizeTask(data ?? {});
  }

  async wait(taskId, { timeoutMs = 1_800_000, pollMs = 2000, onProgress } = {}) {
    const started = Date.now();
    for (;;) {
      const t = await this.get(taskId);
      if (typeof onProgress === 'function') onProgress(t);
      if (DONE.has(t.status)) {
        if (t.status !== 'success') throw new Error(`${t.error_code ?? t.status}: ${t.error_msg ?? 'tarefa terminou sem sucesso'}`);
        return t;
      }
      if (Date.now() - started > timeoutMs) throw new Error(`timeout aguardando tarefa ${taskId}`);
      await new Promise((r) => setTimeout(r, pollMs));
    }
  }

  async downloadModel(task) {
    const url = task.output?.model_url;
    if (!url) throw new Error(`tarefa ${task.task_id} sem output.model_url`);
    const res = await this._fetch(url);
    if (!res.ok) throw new Error(`download do modelo → HTTP ${res.status}`);
    const buf = Buffer.from(await res.arrayBuffer());
    const filename = url.split('/').pop()?.split('?')[0] ?? `tripo-${task.task_id}.glb`;
    return { model: { filename, base64: buf.toString('base64'), bytes: buf.length, format: filename.split('.').pop() } };
  }

  async get_balance() {
    const data = await this._request('GET', '/v3/account/balance');
    return { balance: data?.balance ?? 0, currency: 'credits', ledger: 'tripo-apiv3' };
  }

  async get_usage(limit = 5) {
    const data = await this._request('GET', `/v3/account/usage?limit=${limit}`);
    return Array.isArray(data) ? data : data?.usage ?? [];
  }

  async list_tasks(ids = []) {
    const data = await this._request('POST', '/v3/tasks/list', { ids });
    return { tasks: (data?.tasks ?? []).map(normalizeTask), missed: data?.missed ?? [] };
  }
}
