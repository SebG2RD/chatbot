const fs = require("fs");
const path = require("path");
const { embedBatch } = require("./create-index");
const { isPineconeEnabled, queryByVector } = require("./pinecone-store");

/**
 * Module de retrieval pour la pipeline RAG.
 *
 * Deux APIs y cohabitent:
 *   - retrieveContext(question, options)  →  retrieval vectoriel (Jour 4)
 *   - performRetrieval(question)          →  retrieval mots-clés (Jour 3, legacy)
 *
 * Les deux retournent une structure compatible pour le chatbot.
 */

const INDEX_PATH = path.join(__dirname, "data", "index.json");

let cachedIndex = null;

/**
 * Charge l'index vectoriel depuis le disque (avec cache mémoire).
 */
function loadIndex() {
  if (cachedIndex) return cachedIndex;
  if (!fs.existsSync(INDEX_PATH)) {
    throw new Error(
      `Index introuvable: ${INDEX_PATH}\n` +
        `→ Lance d'abord:  node create-index.js`
    );
  }
  let parsed;
  try {
    const raw = fs.readFileSync(INDEX_PATH, "utf-8");
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `Index corrompu (${INDEX_PATH}): ${err.message}\n` +
        `→ Régénère-le:  node create-index.js`
    );
  }
  if (!parsed || !Array.isArray(parsed.chunks) || parsed.chunks.length === 0) {
    throw new Error(
      `Vector store vide: aucun chunk dans ${INDEX_PATH}.\n` +
        `→ Vérifie que data/*.txt n'est pas vide puis relance:  node create-index.js`
    );
  }
  cachedIndex = parsed;
  return cachedIndex;
}

/**
 * Similarité cosinus entre deux vecteurs de même dimension.
 */
function cosineSimilarity(a, b) {
  let dot = 0;
  let na = 0;
  let nb = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}

/**
 * Vectorise la question utilisateur via le même modèle que l'index.
 */
async function embedQuery(question) {
  const [vec] = await embedBatch([question]);
  return vec;
}

/**
 * retrieveContext(question, options)
 *
 * Reçoit une question utilisateur et renvoie:
 *   - les top-k chunks les plus pertinents (similarité cosinus)
 *   - un texte de contexte prêt à injecter dans la génération
 *
 * Cette fonction NE génère PAS la réponse finale.
 *
 * @param {string} question
 * @param {{ topK?: number, minScore?: number }} options
 * @returns {Promise<{ question: string, chunks: Array, context: string, totalChunks: number }>}
 */
async function retrieveContext(question, options = {}) {
  const { topK = 4, minScore = 0.35, store = null } = options;

  if (typeof question !== "string" || !question.trim()) {
    throw new Error("retrieveContext: 'question' doit être une chaîne non vide.");
  }

  const useStore = store || (isPineconeEnabled() ? "pinecone" : "local");
  const queryVec = await embedQuery(question);

  let scored;
  let totalChunks;

  if (useStore === "pinecone") {
    // Backend Pinecone: la similarité est calculée côté serveur.
    const matches = await queryByVector(queryVec, { topK });
    scored = matches.map((m) => ({
      id: m.id,
      source: m.source,
      section: m.section,
      content: m.content,
      score: m.score,
    }));
    totalChunks = null; // inconnu côté Pinecone
  } else {
    const index = loadIndex();
    scored = index.chunks
      .map((c) => ({
        id: c.id,
        source: c.source,
        section: c.section,
        content: c.content,
        score: cosineSimilarity(queryVec, c.embedding),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
    totalChunks = index.chunks.length;
  }

  const top = scored.filter((c) => c.score >= minScore);
  const context = formatContext(top);

  return {
    question,
    chunks: top,
    context,
    totalChunks,
    store: useStore,
  };
}

/**
 * Formate les chunks retrouvés en un bloc de contexte lisible.
 */
function formatContext(chunks) {
  if (!chunks || chunks.length === 0) return "";
  return chunks
    .map((c, i) => {
      const header = c.section
        ? `[Source ${i + 1}: ${c.source} — ${c.section}]`
        : `[Source ${i + 1}: ${c.source}]`;
      return `${header}\n${c.content.trim()}`;
    })
    .join("\n\n---\n\n");
}

/* -------------------------------------------------------------------------- */
/* Legacy — retrieval mots-clés Jour 3 sur data/document-source.txt           */
/* -------------------------------------------------------------------------- */

function loadAndChunkDocument() {
  const documentPath = path.join(__dirname, "data", "document-source.txt");
  try {
    const content = fs.readFileSync(documentPath, "utf-8");
    const sections = content.split(/^#+\s/m);
    const chunks = [];
    for (let i = 0; i < sections.length; i++) {
      const section = sections[i].trim();
      if (!section) continue;
      const lines = section.split("\n");
      const title = lines[0].trim();
      const body = lines.slice(1).join("\n").trim();
      if (body) {
        chunks.push({
          id: `chunk_${i}`,
          title,
          content: body,
          fullText: section,
          wordCount: body.split(/\s+/).length,
          charCount: body.length,
        });
      }
    }
    return chunks;
  } catch (error) {
    console.error("Erreur lors du chargement du document legacy:", error.message);
    return [];
  }
}

function findRelevantChunks(question, chunks, maxResults = 3) {
  const questionLower = question.toLowerCase();
  const scored = chunks.map((chunk) => {
    let score = 0;
    const c = chunk.content.toLowerCase();
    const t = chunk.title.toLowerCase();
    questionLower.split(/\s+/).forEach((w) => {
      if (w.length > 3) {
        const re = new RegExp(`\\b${w}\\b`, "gi");
        score += (t.match(re) || []).length * 2;
        score += (c.match(re) || []).length;
      }
    });
    return { ...chunk, score };
  });
  return scored
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxResults);
}

function buildRAGPrompt(question, relevantChunks) {
  let context = "";
  if (relevantChunks.length === 0) {
    context = "Aucun contexte pertinent trouvé.";
  } else {
    context = "Contexte:\n\n";
    relevantChunks.forEach((c, i) => {
      context += `${i + 1}. **${c.title}**\n${c.content}\n\n`;
    });
  }
  return `Tu es un assistant. Réponds UNIQUEMENT à partir du contexte fourni.\nSi l'information n'est pas présente, dis-le clairement.\n\nCONTEXTE:\n${context}\n\nQUESTION:\n${question}\n\nRÉPONSE:`;
}

function performRetrieval(question) {
  const chunks = loadAndChunkDocument();
  const relevantChunks = findRelevantChunks(question, chunks);
  const ragPrompt = buildRAGPrompt(question, relevantChunks);
  return {
    question,
    chunks: relevantChunks,
    ragPrompt,
    totalChunks: chunks.length,
    relevantCount: relevantChunks.length,
  };
}

module.exports = {
  // Jour 4 — vectoriel
  retrieveContext,
  formatContext,
  cosineSimilarity,
  loadIndex,
  // Jour 3 — legacy
  loadAndChunkDocument,
  findRelevantChunks,
  buildRAGPrompt,
  performRetrieval,
};