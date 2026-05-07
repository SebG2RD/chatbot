const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "..", ".env"), quiet: true });

const { retrieveContext } = require("../retrieval");
const { generateCompletion } = require("../generation");

/**
 * Bonus 1 — Comparer plusieurs valeurs de topK et observer l'impact.
 *
 * Pour chaque scénario, on lance retrieveContext + generateCompletion
 * avec topK ∈ {1, 2, 4, 6} et on imprime un tableau récapitulatif.
 *
 * Usage:
 *   node scripts/eval-topk.js
 */

const TOP_K_VALUES = [1, 2, 4, 6];

const SCENARIOS = [
  {
    label: "Simple",
    question: "À quelle heure commence le module chaque matin ?",
    expectedSubstring: "9h00",
  },
  {
    label: "Reformulée",
    question: "Que se passe-t-il si je rends mon projet en retard ?",
    expectedSubstring: "30 minutes",
  },
  {
    label: "Croisée",
    question: "Quel modèle d'embeddings est recommandé et de quel provider vient sa clé ?",
    expectedSubstring: "mistral-embed",
  },
  {
    label: "Hors corpus",
    question: "Quel est le prix d'un abonnement Netflix Premium en France ?",
    expectedSubstring: "Je n'ai pas cette information",
  },
];

function pad(s, n) {
  s = String(s);
  return s.length >= n ? s.slice(0, n) : s + " ".repeat(n - s.length);
}

function shorten(s, n) {
  s = String(s).replace(/\s+/g, " ").trim();
  return s.length <= n ? s : s.slice(0, n - 1) + "…";
}

async function evalOne(scenario, topK) {
  const t0 = Date.now();
  const retrieval = await retrieveContext(scenario.question, { topK });
  const t1 = Date.now();
  const gen = await generateCompletion(scenario.question, retrieval.context);
  const t2 = Date.now();

  const expected = scenario.expectedSubstring.toLowerCase();
  const matches = gen.text.toLowerCase().includes(expected);

  return {
    topK,
    chunks: retrieval.chunks.length,
    bestScore: retrieval.chunks[0]?.score ?? 0,
    retrievalMs: t1 - t0,
    generationMs: t2 - t1,
    matches,
    answer: gen.text,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function evalScenario(scenario) {
  console.log("\n" + "=".repeat(80));
  console.log(`🧪 ${scenario.label} — "${scenario.question}"`);
  console.log("Critère de réussite (substring): " + JSON.stringify(scenario.expectedSubstring));
  console.log("=".repeat(80));

  const rows = [];
  for (const k of TOP_K_VALUES) {
    try {
      const r = await evalOne(scenario, k);
      rows.push(r);
      console.log(
        `  topK=${k}  chunks=${r.chunks}  best=${r.bestScore.toFixed(3)}  ` +
          `r=${r.retrievalMs}ms  g=${r.generationMs}ms  ` +
          `match=${r.matches ? "✅" : "❌"}`
      );
      console.log(`    → ${shorten(r.answer, 140)}`);
    } catch (err) {
      console.log(`  topK=${k}  ❌ ${err.message}`);
    }
    // Petite pause pour éviter le rate limit Mistral free-tier
    await sleep(800);
  }
  return { scenario: scenario.label, rows };
}

async function main() {
  console.log("🔬 Bonus 1 — Évaluation de l'impact de top-k\n");
  console.log(`Valeurs testées: ${TOP_K_VALUES.join(", ")}`);
  console.log(`Scénarios: ${SCENARIOS.length}`);

  const all = [];
  for (const s of SCENARIOS) {
    all.push(await evalScenario(s));
  }

  console.log("\n" + "=".repeat(80));
  console.log("📊 Récapitulatif global");
  console.log("=".repeat(80));
  console.log(
    pad("Scénario", 14) +
      TOP_K_VALUES.map((k) => pad(`k=${k}`, 12)).join("") +
      "Verdict"
  );
  for (const r of all) {
    const cells = TOP_K_VALUES.map((k) => {
      const row = r.rows.find((x) => x.topK === k);
      if (!row) return pad("erreur", 12);
      return pad(`${row.matches ? "✅" : "❌"} ${row.chunks}c`, 12);
    });
    const allMatch = r.rows.every((x) => x.matches);
    const someMatch = r.rows.some((x) => x.matches);
    const verdict = allMatch ? "stable ✅" : someMatch ? "instable ⚠️" : "échec ❌";
    console.log(pad(r.scenario, 14) + cells.join("") + verdict);
  }

  console.log(
    "\nLecture: chaque cellule indique si la réponse contient la substring attendue, " +
      "et le nombre de chunks utilisés."
  );
  console.log(
    "Conclusion habituelle: topK=4 est un bon compromis. topK=1 perd les questions croisées; " +
      "topK=6 ajoute du bruit sans gain pour ce corpus."
  );
}

main().catch((err) => {
  console.error("❌", err.message || err);
  process.exit(1);
});
