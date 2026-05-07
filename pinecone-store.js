const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, ".env"), quiet: true });

/**
 * pinecone-store.js — Bonus archi
 *
 * Adaptateur minimal pour stocker et interroger des vecteurs dans Pinecone
 * (serverless). Activé uniquement si PINECONE_API_KEY ET PINECONE_INDEX_HOST
 * sont définis dans .env. Sinon, retrieval.js continue d'utiliser l'index
 * local data/index.json.
 *
 * Variables d'environnement attendues:
 *   PINECONE_API_KEY=...
 *   PINECONE_INDEX_HOST=https://<index-name>-<projectId>.svc.<env>.pinecone.io
 *   PINECONE_NAMESPACE=jour4-rag           (optionnel, défaut: 'default')
 *
 * NB: l'index Pinecone doit être créé en amont (via la console ou l'API
 * /indexes) avec une dimension cohérente avec le modèle d'embeddings
 * (1024 pour mistral-embed). Le présent module ne crée pas l'index.
 */

const NAMESPACE = process.env.PINECONE_NAMESPACE || "default";

function isPineconeEnabled() {
  return Boolean(process.env.PINECONE_API_KEY && process.env.PINECONE_INDEX_HOST);
}

function ensureEnabled() {
  if (!isPineconeEnabled()) {
    throw new Error(
      "Pinecone n'est pas configuré. Définis PINECONE_API_KEY et PINECONE_INDEX_HOST dans .env."
    );
  }
}

function endpoint(pathname) {
  const host = process.env.PINECONE_INDEX_HOST.replace(/\/+$/, "");
  return `${host}${pathname}`;
}

function authHeaders() {
  return {
    "Content-Type": "application/json",
    "Api-Key": process.env.PINECONE_API_KEY,
    "X-Pinecone-API-Version": "2024-07",
  };
}

/**
 * Upsert d'un lot de chunks (déjà vectorisés) dans Pinecone.
 * Chaque chunk doit avoir { id, embedding, content, source, section? }.
 */
async function upsertChunks(chunks, options = {}) {
  ensureEnabled();
  const namespace = options.namespace || NAMESPACE;
  const batchSize = options.batchSize || 100;

  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, i + batchSize);
    const vectors = batch.map((c) => ({
      id: c.id,
      values: c.embedding,
      metadata: {
        source: c.source,
        section: c.section || "",
        content: c.content,
      },
    }));

    const res = await fetch(endpoint("/vectors/upsert"), {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({ vectors, namespace }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(
        `Pinecone upsert HTTP ${res.status}: ${JSON.stringify(data).slice(0, 300)}`
      );
    }
  }
}

/**
 * Interroge Pinecone pour récupérer les top-k chunks d'une question vectorisée.
 * @param {number[]} queryVector
 * @param {{ topK?: number, namespace?: string }} options
 * @returns {Promise<Array<{id, source, section, content, score}>>}
 */
async function queryByVector(queryVector, options = {}) {
  ensureEnabled();
  const topK = options.topK || 4;
  const namespace = options.namespace || NAMESPACE;

  const res = await fetch(endpoint("/query"), {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      vector: queryVector,
      topK,
      namespace,
      includeMetadata: true,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      `Pinecone query HTTP ${res.status}: ${JSON.stringify(data).slice(0, 300)}`
    );
  }

  return (data.matches || []).map((m) => ({
    id: m.id,
    score: m.score,
    source: m.metadata?.source,
    section: m.metadata?.section || null,
    content: m.metadata?.content || "",
  }));
}

module.exports = {
  isPineconeEnabled,
  upsertChunks,
  queryByVector,
};
