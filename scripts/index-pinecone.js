const fs = require("fs");
const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "..", ".env"), quiet: true });

const { isPineconeEnabled, upsertChunks } = require("../pinecone-store");

/**
 * scripts/index-pinecone.js
 *
 * Pousse les vecteurs déjà calculés (data/index.json) vers Pinecone.
 *
 * Pré-requis:
 *   - PINECONE_API_KEY et PINECONE_INDEX_HOST dans .env
 *   - un index Pinecone créé avec dimension=1024 (mistral-embed)
 *
 * Usage:
 *   node create-index.js                   # 1) construit data/index.json
 *   node scripts/index-pinecone.js         # 2) pousse vers Pinecone
 */

async function main() {
  if (!isPineconeEnabled()) {
    console.error(
      "❌ Pinecone non configuré. Renseigne PINECONE_API_KEY et PINECONE_INDEX_HOST dans .env."
    );
    process.exit(1);
  }

  const indexPath = path.join(__dirname, "..", "data", "index.json");
  if (!fs.existsSync(indexPath)) {
    console.error(`❌ Index local introuvable: ${indexPath}`);
    console.error("   Lance d'abord: node create-index.js");
    process.exit(1);
  }

  const index = JSON.parse(fs.readFileSync(indexPath, "utf-8"));
  console.log(
    `📦 ${index.chunks.length} chunks (dim=${index.dimension}, model=${index.model})`
  );

  console.log(`☁️  Upsert vers Pinecone (namespace=${process.env.PINECONE_NAMESPACE || "default"})…`);
  await upsertChunks(index.chunks);
  console.log("✅ Upsert terminé.");
}

main().catch((err) => {
  console.error("❌", err.message || err);
  process.exit(1);
});
