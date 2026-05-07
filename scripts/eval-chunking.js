const path = require("path");
const { loadCorpus, chunkText } = require("../create-index");

/**
 * Bonus 2 — Comparer les stratégies de chunking.
 *
 * On rejoue le découpage sur le même corpus avec 3 stratégies × 2 tailles
 * et on imprime un tableau récapitulatif (nombre de chunks, taille moyenne,
 * min, max, distribution).
 *
 * Pas d'appel API ici: on observe uniquement la sortie du chunker.
 *
 * Usage:
 *   node scripts/eval-chunking.js
 */

const STRATEGIES = ["paragraph", "fixed", "sentence"];
const CONFIGS = [
  { size: 300, overlap: 60 },
  { size: 500, overlap: 100 },
  { size: 800, overlap: 150 },
];

function stats(chunks) {
  const sizes = chunks.map((c) => c.content.length);
  if (sizes.length === 0) return { count: 0 };
  const sum = sizes.reduce((a, b) => a + b, 0);
  return {
    count: sizes.length,
    avg: Math.round(sum / sizes.length),
    min: Math.min(...sizes),
    max: Math.max(...sizes),
    totalChars: sum,
  };
}

function pad(s, n) {
  s = String(s);
  return s.length >= n ? s.slice(0, n) : s + " ".repeat(n - s.length);
}

function main() {
  console.log("🔬 Bonus 2 — Comparaison des stratégies de chunking\n");

  const docs = loadCorpus();
  console.log(`Corpus: ${docs.length} fichier(s)`);
  docs.forEach((d) => console.log(`  - ${d.source} (${d.content.length} c.)`));
  const totalChars = docs.reduce((a, d) => a + d.content.length, 0);
  console.log(`  Total: ${totalChars} caractères\n`);

  console.log(
    pad("Stratégie", 12) +
      pad("Size", 8) +
      pad("Overlap", 10) +
      pad("Chunks", 9) +
      pad("Avg", 8) +
      pad("Min", 8) +
      pad("Max", 8) +
      pad("Tot. car.", 12)
  );
  console.log("-".repeat(75));

  const results = [];
  for (const strategy of STRATEGIES) {
    for (const cfg of CONFIGS) {
      const allChunks = docs.flatMap((d) =>
        chunkText(d.content, { strategy, size: cfg.size, overlap: cfg.overlap })
      );
      const s = stats(allChunks);
      results.push({ strategy, ...cfg, ...s });
      console.log(
        pad(strategy, 12) +
          pad(cfg.size, 8) +
          pad(cfg.overlap, 10) +
          pad(s.count, 9) +
          pad(s.avg, 8) +
          pad(s.min, 8) +
          pad(s.max, 8) +
          pad(s.totalChars, 12)
      );
    }
    console.log("-".repeat(75));
  }

  console.log("\n📌 Lecture:");
  console.log(
    "  - 'paragraph' produit des chunks de taille variable (respect des paragraphes)."
  );
  console.log(
    "  - 'fixed' produit des chunks tous proches de la taille demandée mais coupe au milieu d'une phrase."
  );
  console.log(
    "  - 'sentence' donne un découpage intermédiaire (chunks plus petits, frontières propres)."
  );
  console.log(
    "\n📌 Recommandation pour ce corpus:"
  );
  console.log(
    "  - 'paragraph' size=500 overlap=100 (config par défaut) reste le meilleur compromis"
  );
  console.log("    car les fichiers sont structurés en paragraphes courts.");
  console.log(
    "  - 'fixed' devient pertinent sur des textes peu structurés (logs, transcriptions)."
  );

  console.log("\n💡 Pour produire un index avec une autre stratégie:");
  console.log(
    "  node create-index.js --strategy fixed --size 500 --overlap 100 --output data/index-fixed.json"
  );
}

main();
