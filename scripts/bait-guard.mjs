// Guarda defensiva BAIT (auditoria 2026-12-25) — kill-switch + estado estrito.
//
// Decisão vigente de Lucas: o sistema autônomo continua rodando. Esta guarda
// NÃO desliga nada por padrão: sem BAIT_KILL_SWITCH, o comportamento é o
// atual. Ela só dá o freio de emergência e impede que estado corrompido
// vire estado vazio silencioso (antes: ledger ilegível → ledger novo,
// histórico perdido sem erro visível).
import fs from 'node:fs';
import path from 'node:path';

// Kill-switch: BAIT_KILL_SWITCH=1|true|on|yes (env do processo; no GitHub
// Actions, variável do repo `vars.BAIT_KILL_SWITCH` repassada pelo workflow
// bait-treasury). Qualquer outro valor — incluindo ausente — mantém o
// comportamento atual. Acionado: tick para ANTES de rede/claim/compra e
// antes de escrever estado; sai 0 com log nomeado (parada intencional,
// não falha) e o persist do workflow não tem o que commitar.
export function killSwitchOn(env = process.env) {
  const v = String(env?.BAIT_KILL_SWITCH ?? '').trim().toLowerCase();
  return ['1', 'true', 'on', 'yes'].includes(v);
}

export class CorruptStateError extends Error {
  constructor(label, filePath, backupPath, cause) {
    super(
      `${label} corrompido em ${filePath}: ${cause}. ` +
      `Backup preservado em ${backupPath}; tick abortado sem claim/compra ` +
      `e sem sobrescrever o estado. Corrigir/restaurar manualmente.`,
    );
    this.name = 'CorruptStateError';
    this.backupPath = backupPath;
  }
}

// Lê JSON de estado com falha visível:
//   - arquivo ausente (ENOENT) → null (estado novo legítimo);
//   - arquivo presente mas ilegível/inválido → copia backup
//     `<arquivo>.corrupt-<timestamp>` ao lado, lança CorruptStateError.
// Nunca devolve vazio silencioso para arquivo que existe.
export function loadJsonStrict(filePath, { label, validate }) {
  let rawText;
  try {
    rawText = fs.readFileSync(filePath, 'utf8');
  } catch (e) {
    if (e && e.code === 'ENOENT') return null;
    throw e;
  }
  let parsed = null;
  let problem = null;
  try {
    parsed = JSON.parse(rawText);
  } catch (e) {
    problem = `JSON inválido (${e.message})`;
  }
  if (!problem && validate && !validate(parsed)) {
    problem = 'estrutura inválida para o estado esperado';
  }
  if (problem) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupPath = `${filePath}.corrupt-${stamp}`;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.copyFileSync(filePath, backupPath);
    throw new CorruptStateError(label, filePath, backupPath, problem);
  }
  return parsed;
}
