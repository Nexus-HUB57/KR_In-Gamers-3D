//! Fase W1 (`apps/zforge_node/knowledge/rag-retrieval-optimization.md`):
//! rerank com cross-encoder REAL — bge-reranker-v2-m3 via Provider HTTP.
//!
//! O plug point é o contrato `RerankProvider`, no mesmo padrão do
//! `EmbeddingProvider` (adaptador neural plugável do núcleo): o resto da
//! pipeline (`RagIndex::query_rerank`) não conhece o provider concreto.
//!
//! Endpoint alvo: API `/rerank` do TEI (Text Embeddings Inference,
//! self-hosted a custo zero — <https://huggingface.co/BAAI/bge-reranker-v2-m3>):
//!
//! ```json
//! POST /rerank {"query": "...", "texts": ["..."], "raw_scores": false, "truncate": true}
//! -> [{"index": 1, "score": 0.99}, {"index": 0, "score": 0.42}]
//! ```
//!
//! Cliente HTTP/1.1 mínimo sobre `std::net` — ZERO dependências externas
//! (política do workspace): suporta `http://` (deploy TEI em loopback/rede
//! interna), timeouts de connect/leitura/escrita e resposta por
//! content-length OU transfer-encoding chunked. `https://` retorna erro
//! explícito instruindo o deploy do provider atrás de proxy/túnel HTTP puro
//! (ex.: TEI + reverse proxy em loopback) para manter o núcleo livre de TLS.
//!
//! A ordem de adoção da prescrição é respeitada: contexto primeiro (header
//! contextual, Fase B), lexical depois (BM25+RRF, Fase B), rerank por último
//! (esta fase) — recuperar amplo (top-50) e rerankear para top-10/20 é o
//! maior ganho por milissegundo: −67% de falhas de recall@20
//! (5,7% → 1,9%, contextual retrieval Anthropic).

use serde::{Deserialize, Serialize};
use std::io::{Read, Write};
use std::net::{SocketAddr, TcpStream, ToSocketAddrs};
use std::time::Duration;

/// Profundidade de recuperação padrão antes do rerank (top-50 -> top-k).
pub const RERANK_RETRIEVE_K: usize = 50;

/// Modelo cross-encoder padrão do provider (bge-reranker-v2-m3).
pub const RERANK_MODEL: &str = "bge-reranker-v2-m3";

/// Score de um candidato rerankeado (`index` = posição na lista de entrada).
#[derive(Clone, Copy, Debug, Serialize, Deserialize, PartialEq)]
pub struct RerankScore {
    pub index: usize,
    pub score: f32,
}

/// Contrato do provedor de rerank (cross-encoder plugável).
///
/// O retorno DEVE cobrir todos os índices `0..texts.len()` (permutação
/// completa — candidatos faltando são erro de contrato) e será reordenado
/// desc por score com desempate determinístico por índice ascendente.
pub trait RerankProvider {
    fn model(&self) -> &str;
    fn rerank(&self, query: &str, texts: &[&str]) -> Result<Vec<RerankScore>, String>;
}

/// Reranker identidade (offline): preserva a ordem de entrada com scores
/// decrescentes unitários — mantém a pipeline determinística e auditável
/// quando nenhum provider de cross-encoder está configurado.
pub struct NoopReranker;

impl RerankProvider for NoopReranker {
    fn model(&self) -> &str {
        "noop"
    }
    fn rerank(&self, _query: &str, texts: &[&str]) -> Result<Vec<RerankScore>, String> {
        let n = texts.len().max(1);
        Ok((0..texts.len())
            .map(|i| RerankScore {
                index: i,
                score: 1.0 - i as f32 / n as f32,
            })
            .collect())
    }
}

/// Reranker cross-encoder REAL via Provider HTTP — API `/rerank` do TEI.
///
/// `url` é a base do provider (ex.: `http://127.0.0.1:8080`) ou a rota
/// completa já terminando em `/rerank`. Timeouts padrão: 2 s (connect,
/// leitura e escrita).
#[derive(Clone, Debug)]
pub struct HttpReranker {
    pub url: String,
    pub model: String,
    pub timeout_ms: u64,
}

#[derive(Deserialize)]
struct TeiHit {
    index: usize,
    score: f32,
}

impl HttpReranker {
    pub fn new(url: impl Into<String>, model: impl Into<String>) -> Self {
        Self {
            url: url.into(),
            model: model.into(),
            timeout_ms: 2000,
        }
    }

    pub fn with_timeout_ms(mut self, timeout_ms: u64) -> Self {
        self.timeout_ms = timeout_ms.max(100);
        self
    }

    /// Resolve `{base}[/rerank]` -> (authority, endpoint_path).
    fn endpoint(&self) -> Result<(String, String), String> {
        let rest = self
            .url
            .strip_prefix("http://")
            .ok_or_else(|| format!("rerank HTTP: esquema suportado é http:// (provider TEI self-hosted em loopback/rede interna); recebido '{}'. Para TLS, deposite o provider atrás de proxy HTTP puro — o núcleo mantém zero dependências", self.url))?;
        let (authority, path) = match rest.find('/') {
            Some(i) => (rest[..i].to_string(), rest[i..].to_string()),
            None => (rest.to_string(), "/".to_string()),
        };
        if authority.is_empty() {
            return Err(format!("rerank HTTP: URL sem host — '{}'", self.url));
        }
        let endpoint = if path.ends_with("/rerank") {
            path
        } else {
            format!("{}/rerank", path.trim_end_matches('/'))
        };
        Ok((authority, endpoint))
    }

    /// POST HTTP/1.1 com `Connection: close`; devolve o corpo decodificado.
    fn post_json(&self, body: &str) -> Result<String, String> {
        let (authority, endpoint) = self.endpoint()?;
        let (host, port) = match authority.rsplit_once(':') {
            Some((h, p)) => (
                h.to_string(),
                p.parse::<u16>()
                    .map_err(|_| format!("rerank HTTP: porta inválida em '{}'", authority))?,
            ),
            None => (authority.clone(), 80),
        };

        let timeout = Duration::from_millis(self.timeout_ms);
        let addrs: Vec<SocketAddr> = (host.as_str(), port)
            .to_socket_addrs()
            .map_err(|e| format!("rerank HTTP: resolver '{host}' falhou — {e}"))?
            .collect();
        if addrs.is_empty() {
            return Err(format!("rerank HTTP: '{host}' não resolveu endereços"));
        }
        let mut last_err = String::new();
        let mut stream = None;
        for a in &addrs {
            match TcpStream::connect_timeout(a, timeout) {
                Ok(s) => {
                    stream = Some(s);
                    break;
                }
                Err(e) => last_err = format!("{last_err}{a}: {e}; "),
            }
        }
        let mut s = stream
            .ok_or_else(|| format!("rerank HTTP: conectar {host}:{port} falhou — {last_err}"))?;
        s.set_read_timeout(Some(timeout))
            .map_err(|e| format!("rerank HTTP: read_timeout — {e}"))?;
        s.set_write_timeout(Some(timeout))
            .map_err(|e| format!("rerank HTTP: write_timeout — {e}"))?;

        let req = format!(
            "POST {endpoint} HTTP/1.1\r\nHost: {authority}\r\nContent-Type: application/json\r\nAccept: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            body.len(),
            body
        );
        s.write_all(req.as_bytes())
            .map_err(|e| format!("rerank HTTP: escrever requisição — {e}"))?;
        let mut buf = Vec::new();
        s.read_to_end(&mut buf)
            .map_err(|e| format!("rerank HTTP: ler resposta — {e}"))?;
        parse_http_response(&buf)
    }
}

impl RerankProvider for HttpReranker {
    fn model(&self) -> &str {
        &self.model
    }

    fn rerank(&self, query: &str, texts: &[&str]) -> Result<Vec<RerankScore>, String> {
        if texts.is_empty() {
            return Ok(Vec::new());
        }
        let payload = serde_json::json!({
            "query": query,
            "texts": texts,
            "raw_scores": false,
            "truncate": true,
            "return_text": false,
        });
        let body = serde_json::to_string(&payload)
            .map_err(|e| format!("rerank HTTP: serializar payload — {e}"))?;
        let raw = self.post_json(&body)?;
        let hits: Vec<TeiHit> = serde_json::from_str(&raw)
            .map_err(|e| format!("rerank HTTP: resposta fora do contrato TEI — {e} :: {}", snippet_http(&raw, 160)))?;

        // Contrato: permutação completa de 0..n.
        let n = texts.len();
        if hits.len() != n {
            return Err(format!(
                "rerank HTTP: provider devolveu {} hits para {n} candidatos",
                hits.len()
            ));
        }
        let mut seen = vec![false; n];
        for h in &hits {
            if h.index >= n || seen[h.index] {
                return Err(format!(
                    "rerank HTTP: provider devolveu índice inválido/duplicado {}",
                    h.index
                ));
            }
            seen[h.index] = true;
        }
        let mut out: Vec<RerankScore> = hits
            .into_iter()
            .map(|h| RerankScore {
                index: h.index,
                score: h.score,
            })
            .collect();
        out.sort_by(|a, b| {
            b.score
                .partial_cmp(&a.score)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then(a.index.cmp(&b.index))
        });
        Ok(out)
    }
}

/// Decodifica a resposta HTTP/1.1: status, content-length OU chunked.
fn parse_http_response(buf: &[u8]) -> Result<String, String> {
    let split = find_header_end(buf)
        .ok_or_else(|| "rerank HTTP: resposta sem fim de cabeçalho".to_string())?;
    let head = String::from_utf8_lossy(&buf[..split.0]);
    let mut lines = head.split("\r\n");
    let status = lines
        .next()
        .ok_or_else(|| "rerank HTTP: resposta vazia".to_string())?;
    let code: u16 = status
        .split_whitespace()
        .nth(1)
        .and_then(|c| c.parse().ok())
        .ok_or_else(|| format!("rerank HTTP: status ilegível — '{status}'"))?;
    if code != 200 {
        return Err(format!(
            "rerank HTTP: status {code} — {}",
            snippet_http(&String::from_utf8_lossy(&buf[split.1..]), 200)
        ));
    }
    let mut content_length: Option<usize> = None;
    let mut chunked = false;
    for line in lines {
        let Some((k, v)) = line.split_once(':') else { continue };
        let k = k.trim().to_ascii_lowercase();
        let v = v.trim();
        if k == "content-length" {
            content_length = v.parse().ok();
        } else if k == "transfer-encoding" && v.to_ascii_lowercase().contains("chunked") {
            chunked = true;
        }
    }
    let body = &buf[split.1..];
    let decoded = if chunked {
        decode_chunked(body)?
    } else if let Some(len) = content_length {
        if body.len() < len {
            return Err(format!(
                "rerank HTTP: corpo truncado ({}/{len} bytes)",
                body.len()
            ));
        }
        body[..len].to_vec()
    } else {
        body.to_vec()
    };
    String::from_utf8(decoded).map_err(|e| format!("rerank HTTP: corpo não-UTF8 — {e}"))
}

/// Índice do fim do bloco de cabeçalhos (`\r\n\r\n`).
fn find_header_end(buf: &[u8]) -> Option<(usize, usize)> {
    buf.windows(4)
        .position(|w| w == b"\r\n\r\n")
        .map(|i| (i, i + 4))
}

/// Decodifica transfer-encoding chunked (HTTP/1.1 §7.1).
fn decode_chunked(body: &[u8]) -> Result<Vec<u8>, String> {
    let mut out = Vec::new();
    let mut pos = 0usize;
    loop {
        let Some(line_end) = find_crlf(&body[pos..]) else {
            return Err("rerank HTTP: chunk sem tamanho".into());
        };
        let size_str = String::from_utf8_lossy(&body[pos..pos + line_end]);
        let size_hex = size_str.split(';').next().unwrap_or("").trim();
        let size =
            usize::from_str_radix(size_hex, 16).map_err(|_| format!("chunk size inválido '{size_hex}'"))?;
        pos += line_end + 2;
        if size == 0 {
            return Ok(out);
        }
        if pos + size > body.len() {
            return Err(format!("rerank HTTP: chunk truncado ({}/{size})", body.len() - pos));
        }
        out.extend_from_slice(&body[pos..pos + size]);
        pos += size + 2; // pulando o CRLF após o chunk
    }
}

fn find_crlf(buf: &[u8]) -> Option<usize> {
    buf.windows(2).position(|w| w == b"\r\n")
}

fn snippet_http(s: &str, max: usize) -> String {
    let flat: String = s.split_whitespace().collect::<Vec<_>>().join(" ");
    if flat.len() <= max {
        flat
    } else {
        let cut: String = flat.chars().take(max).collect();
        format!("{cut}…")
    }
}

/// Ordena e valida o retorno de qualquer `RerankProvider` (defesa em
/// profundidade do contrato): permutação completa de 0..n, desc por score,
/// desempate por índice ascendente. Usado por `RagIndex::query_rerank`.
pub fn validate_and_sort_rerank(
    order: Vec<RerankScore>,
    n: usize,
) -> Result<Vec<RerankScore>, String> {
    if order.len() != n {
        return Err(format!(
            "rerank provider devolveu {} scores para {n} candidatos",
            order.len()
        ));
    }
    let mut seen = vec![false; n];
    for r in &order {
        if r.index >= n || seen[r.index] {
            return Err(format!(
                "rerank provider devolveu índice inválido/duplicado {} (n={n})",
                r.index
            ));
        }
        seen[r.index] = true;
    }
    let mut out = order;
    out.sort_by(|a, b| {
        b.score
            .partial_cmp(&a.score)
            .unwrap_or(std::cmp::Ordering::Equal)
            .then(a.index.cmp(&b.index))
    });
    Ok(out)
}
