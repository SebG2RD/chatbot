const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, ".env"), quiet: true });

/**
 * create-index.js
 *
 * Construit l'index vectoriel du corpus privé:
 *   1) charge les fichiers texte du dossier data/
 *   2) découpe chaque document en chunks (taille + chevauchement)
 *   3) vectorise chaque chunk via l'API Mistral (mistral-embed)
 *   4) écrit l'ensemble dans data/index.json
 *
 * Usage:
 *   node create-index.js
 */

const DATA_DIR = path.join(__dirname, "data");
const INDEX_PATH = path.join(DATA_DIR, "index.json");

// Fichiers du corpus (Étape 1 du TP)
const CORPUS_FILES = ["syllabus.txt", "faq.txt", "projet.txt"];

// Stratégie de chunking
const CHUNK_SIZE = 500; // caractères max par chunk
const CHUNK_OVERLAP = 100; // chevauchement entre deux chunks consécutifs

// Modèle d'embeddings
const EMBEDDING_MODEL = "mistral-embed";
const EMBEDDING_URL = "https://api.mistral.ai/v1/embeddings";
const EMBED_BATCH_SIZE = 32;

/**
 * Charge les documents du corpus depuis le disque.
 * @returns {Array<{source: string, content: string}>}
 */
function loadCorpus() {
  const docs = [];
  for (const filename of CORPUS_FILES) {
    const filepath = path.join(DATA_DIR, filename);
    if (!fs.existsSync(filepath)) {
      console.warn(`⚠️  Fichier manquant: ${filename}`);
      continue;
    }
    const content = fs.readFileSync(filepath, "utf-8").trim();
    if (!content) {
      console.warn(`⚠️  Fichier vide: ${filename}`);
      continue;
    }
    docs.push({ source: filename, content });
  }
  return docs;
}

/**
 * Découpe un texte en chunks. Trois stratégies disponibles:
 *   - "paragraph" : accumule les paragraphes jusqu'à `size`, overlap par queue (défaut)
 *   - "fixed"     : taille fixe en caractères, overlap fixe, ne respecte pas les paragraphes
 *   - "sentence"  : accumule des phrases (.!?) jusqu'à `size`, overlap par queue
 *
 * @param {string} text
 * @param {{ size?: number, overlap?: number, strategy?: "paragraph"|"fixed"|"sentence" }} options
 * @returns {Array<{content: string, section: string|null}>}
 */
function chunkText(text, options = {}) {
  // Compat ascendante: chunkText(text, size, overlap)
  if (typeof options === "number") {
    options = { size: options, overlap: arguments[2] };
  }
  const size = options.size ?? CHUNK_SIZE;
  const overlap = options.overlap ?? CHUNK_OVERLAP;
  const strategy = options.strategy ?? "paragraph";

  if (strategy === "fixed") return chunkTextFixed(text, size, overlap);
  if (strategy === "sentence") return chunkTextBy(text, splitSentences, size, overlap);
  return chunkTextBy(text, splitParagraphs, size, overlap);
}

function splitParagraphs(text) {
  return text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
}

function splitSentences(text) {
  // Découpage simple par .!? suivi d'un espace ou d'un saut de ligne.
  return text
    .replace(/\s+/g, " ")
    .split(/(?<=[.!?])\s+(?=[A-ZÀÂÉÈÊÎÔÙÛÇ"])/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function chunkTextBy(text, splitter, size, overlap) {
  const units = splitter(text);
  const chunks = [];
  let current = "";
  let currentSection = null;

  for (const u of units) {
    const sectionMatch = u.match(/^#{1,3}\s+(.+)$/m);
    if (sectionMatch) currentSection = sectionMatch[1].trim();

    const candidate = current ? current + "\n\n" + u : u;
    if (candidate.length > size && current) {
      chunks.push({ content: current, section: currentSection });
      const tail = current.length > overlap ? current.slice(-overlap) : current;
      current = tail + "\n\n" + u;
    } else {
      current = candidate;
    }
  }
  if (current.trim()) {
    chunks.push({ content: current, section: currentSection });
  }
  return chunks;
}

function chunkTextFixed(text, size, overlap) {
  const flat = text.replace(/\s+/g, " ").trim();
  const chunks = [];
  let i = 0;
  const step = Math.max(1, size - overlap);
  while (i < flat.length) {
    const end = Math.min(flat.length, i + size);
    chunks.push({ content: flat.slice(i, end), section: null });
    if (end === flat.length) break;
    i += step;
  }
  return chunks;
}

/**
 * Construit la liste de chunks pour le corpus complet.
 * @param {Array<{source: string, content: string}>} docs
 * @param {{ size?: number, overlap?: number, strategy?: string }} options
 */
function buildChunks(docs, options = {}) {
  const chunks = [];
  let nextId = 0;
  for (const doc of docs) {
    const parts = chunkText(doc.content, options);
    for (const part of parts) {
      chunks.push({
        id: `chunk_${nextId++}`,
        source: doc.source,
        section: part.section,
        content: part.content,
        charCount: part.content.length,
      });
    }
  }
  return chunks;
}

/**
 * Appelle l'API Mistral pour vectoriser un lot de textes.
 * Retry exponentiel sur 429 (rate limit) et 5xx.
 * @param {string[]} texts
 * @param {{ maxRetries?: number }} options
 * @returns {Promise<number[][]>}
 */
async function embedBatch(texts, options = {}) {
  const apiKey = process.env.MISTRAL_API_KEY;
  if (!apiKey) {
    throw new Error("MISTRAL_API_KEY manquante dans .env (requise pour les embeddings).");
  }

  const maxRetries = options.maxRetries ?? 4;
  let attempt = 0;

  while (true) {
    const res = await fetch(EMBEDDING_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({ model: EMBEDDING_MODEL, input: texts }),
    });
    const data = await res.json().catch(() => ({}));

    if (res.ok) {
      return data.data.map((d) => d.embedding);
    }

    const retryable = res.status === 429 || res.status >= 500;
    if (!retryable || attempt >= maxRetries) {
      throw new Error(
        `Mistral embeddings HTTP ${res.status}: ${JSON.stringify(data).slice(0, 300)}`
      );
    }

    const delayMs = 1000 * Math.pow(2, attempt) + Math.floor(Math.random() * 250);
    attempt++;
    console.warn(
      `   ⏳ Mistral ${res.status} — retry ${attempt}/${maxRetries} dans ${delayMs}ms`
    );
    await new Promise((r) => setTimeout(r, delayMs));
  }
}

/**
 * Construit l'index complet et le sauvegarde sur disque.
 * @param {{ strategy?: string, size?: number, overlap?: number, output?: string }} options
 */
async function buildIndex(options = {}) {
  const strategy = options.strategy || "paragraph";
  const size = options.size || CHUNK_SIZE;
  const overlap = options.overlap ?? CHUNK_OVERLAP;
  const outputPath = options.output || INDEX_PATH;

  console.log("📂 Étape 1 — Chargement du corpus");
  const docs = loadCorpus();
  if (docs.length === 0) {
    throw new Error("Aucun document chargé. Vérifie le contenu de data/.");
  }
  docs.forEach((d) => console.log(`   - ${d.source} (${d.content.length} caractères)`));

  console.log(`\n✂️  Étape 2 — Découpage en chunks (strategy=${strategy}, size=${size}, overlap=${overlap})`);
  const chunks = buildChunks(docs, { strategy, size, overlap });
  console.log(`   ${chunks.length} chunks générés`);
  const bySource = chunks.reduce((acc, c) => {
    acc[c.source] = (acc[c.source] || 0) + 1;
    return acc;
  }, {});
  Object.entries(bySource).forEach(([s, n]) => console.log(`   - ${s}: ${n} chunks`));

  console.log("\n🧬 Étape 3 — Vectorisation (Mistral embeddings)");
  for (let i = 0; i < chunks.length; i += EMBED_BATCH_SIZE) {
    const batch = chunks.slice(i, i + EMBED_BATCH_SIZE);
    const vectors = await embedBatch(batch.map((c) => c.content));
    vectors.forEach((vec, k) => {
      batch[k].embedding = vec;
    });
    console.log(
      `   ${Math.min(i + EMBED_BATCH_SIZE, chunks.length)}/${chunks.length} chunks vectorisés`
    );
  }

  console.log("\n💾 Étape 4 — Sauvegarde de l'index");
  const dim = chunks[0].embedding.length;
  const index = {
    model: EMBEDDING_MODEL,
    dimension: dim,
    strategy,
    chunkSize: size,
    chunkOverlap: overlap,
    createdAt: new Date().toISOString(),
    chunks,
  };
  fs.writeFileSync(outputPath, JSON.stringify(index, null, 2));
  console.log(`   ✅ Index écrit: ${outputPath}`);
  console.log(`   Dimension: ${dim} | Chunks: ${chunks.length} | Strategy: ${strategy}`);
}

function parseCliArgs(argv) {
  const opts = {};
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === "--strategy" && argv[i + 1]) {
      opts.strategy = argv[++i];
    } else if (k === "--size" && argv[i + 1]) {
      opts.size = parseInt(argv[++i], 10);
    } else if (k === "--overlap" && argv[i + 1]) {
      opts.overlap = parseInt(argv[++i], 10);
    } else if (k === "--output" && argv[i + 1]) {
      opts.output = path.resolve(argv[++i]);
    }
  }
  return opts;
}

if (require.main === module) {
  const opts = parseCliArgs(process.argv);
  buildIndex(opts).catch((err) => {
    console.error("❌", err.message || err);
    process.exit(1);
  });
}

module.exports = {
  CORPUS_FILES,
  CHUNK_SIZE,
  CHUNK_OVERLAP,
  EMBEDDING_MODEL,
  loadCorpus,
  chunkText,
  buildChunks,
  embedBatch,
  buildIndex,
};