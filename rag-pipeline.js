const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, ".env"), quiet: true });

const { retrieveContext } = require("./retrieval");
const { generateCompletion, NO_CONTEXT_FALLBACK } = require("./generation");
const {
  applyGuardrails,
  isQuestionTooVague,
  getCachedAnswer,
  setCachedAnswer,
  FALLBACK_MESSAGES,
  POLICY,
} = require("./guardrails");
const { validateCitations } = require("./citations");

/**
 * rag-pipeline.js
 *
 * Pipeline RAG de bout en bout:
 *   question → retrieveContext() → generateCompletion() → réponse fondée
 *
 * Lancé directement, ce script joue 4 scénarios de test couvrant
 * les cas demandés par le sujet du Jour 4 (Étape 10).
 */

/**
 * Exécute la pipeline RAG complète sur une question.
 *
 * @param {string} question
 * @param {{ topK?: number, minScore?: number, providerId?: string, model?: string }} options
 * @returns {Promise<{ question, answer, chunks, retrievalMs, generationMs, grounded }>}
 */
async function answerQuestion(question, options = {}) {
  // Politique J5: top-k <= 3, max 3 chunks, réponse <= 120 mots,
  // refus question vague, cache anti-redondance, 1 appel de génération max.
  const topK = Math.min(options.topK ?? POLICY.maxTopK, POLICY.maxTopK);
  const useCache = options.useCache !== false;

  // Étape 2 — refus des questions trop vagues (avant tout appel API)
  if (isQuestionTooVague(question)) {
    return {
      question,
      answer: FALLBACK_MESSAGES.vagueQuestion,
      rawAnswer: FALLBACK_MESSAGES.vagueQuestion,
      chunks: [],
      retrievalMs: 0,
      generationMs: 0,
      grounded: false,
      providerId: null,
      model: null,
      issues: [
        {
          code: "VAGUE_QUESTION",
          severity: "warn",
          message: "Question trop vague: aucun appel API effectué (garde-fou coût).",
        },
      ],
      blocked: true,
      citations: { cited: [], provided: [], valid: [], hallucinated: [], uncited: [], ok: true },
      cached: false,
    };
  }

  // Étape 4 — cache simple en mémoire pour éviter les appels redondants
  if (useCache) {
    const cached = getCachedAnswer(question);
    if (cached) return { ...cached, cached: true };
  }

  const t0 = Date.now();
  const retrieval = await retrieveContext(question, {
    topK,
    minScore: options.minScore,
  });
  const t1 = Date.now();

  // Garde-fou supplémentaire: borne stricte sur le nb de chunks injectés
  const limitedChunks = retrieval.chunks.slice(0, POLICY.maxChunks);
  const limitedContext = limitedChunks.length === retrieval.chunks.length
    ? retrieval.context
    : limitedChunks.map((c, i) => {
        const sec = c.section ? ` — ${c.section}` : "";
        return `[Source ${i + 1}: ${c.source}${sec}]\n${c.content.trim()}`;
      }).join("\n\n---\n\n");

  const generation = await generateCompletion(question, limitedContext, {
    providerId: options.providerId,
    model: options.model,
    temperature: options.temperature,
  });
  const t2 = Date.now();

  // Bonus 4 — passage par les garde-fous + validation des citations
  const guarded = applyGuardrails({
    question,
    answer: generation.text,
    chunks: limitedChunks,
  });
  const citationCheck = validateCitations(generation.text, limitedChunks);

  const payload = {
    question,
    answer: guarded.text,
    rawAnswer: generation.text,
    chunks: limitedChunks,
    retrievalMs: t1 - t0,
    generationMs: t2 - t1,
    grounded: generation.grounded,
    providerId: generation.providerId,
    model: generation.model,
    issues: guarded.issues,
    blocked: guarded.blocked,
    citations: citationCheck,
    cached: false,
  };

  if (useCache) setCachedAnswer(question, payload);
  return payload;
}

/**
 * Petit utilitaire d'affichage pour les scénarios de test.
 */
function printResult(label, r) {
  console.log("\n" + "=".repeat(72));
  console.log(`🧪 ${label}`);
  console.log(`Question: ${r.question}`);
  console.log("-".repeat(72));
  console.log(`Réponse:\n${r.answer}`);
  console.log("-".repeat(72));
  if (r.chunks.length === 0) {
    console.log("Sources: (aucune au-dessus du seuil)");
  } else {
    console.log("Sources retenues:");
    r.chunks.forEach((c, i) => {
      const sec = c.section ? ` — ${c.section}` : "";
      console.log(
        `  ${i + 1}. ${c.source}${sec}  (score=${c.score.toFixed(3)})`
      );
    });
  }
  console.log(
    `Latence: retrieval=${r.retrievalMs}ms · génération=${r.generationMs}ms` +
      (r.providerId ? ` · provider=${r.providerId}/${r.model}` : "")
  );

  // Bonus 4 — affichage des contrôles
  if (r.citations) {
    const c = r.citations;
    if (c.cited.length > 0 || c.hallucinated.length > 0) {
      console.log(
        `Citations: cité=[${c.cited.join(", ") || "—"}] · ` +
          `valide=[${c.valid.join(", ") || "—"}] · ` +
          `hallucinée=[${c.hallucinated.join(", ") || "—"}]`
      );
    }
  }
  if (r.issues && r.issues.length > 0) {
    console.log("Garde-fous:");
    r.issues.forEach((i) =>
      console.log(`  [${i.severity.toUpperCase()}] ${i.code} — ${i.message}`)
    );
    if (r.blocked) {
      console.log("  → réponse remplacée par le fallback (issue de niveau error).");
    }
  }
}

/**
 * Scénarios de test imposés par le sujet (Étape 10):
 *   1) question simple présente dans le corpus
 *   2) question reformulée
 *   3) question croisée / ambiguë
 *   4) question hors corpus
 */
const TEST_SCENARIOS = [
  {
    label: "1) Question simple, présente dans le corpus",
    question: "À quelle heure commence le module chaque matin ?",
  },
  {
    label: "2) Question reformulée (autres mots, même intention)",
    question: "Que se passe-t-il si je rends mon projet en retard ?",
  },
  {
    label: "3) Question croisée (combine syllabus + projet)",
    question:
      "Quel modèle d'embeddings est recommandé et de quel provider vient sa clé ?",
  },
  {
    label: "4) Question hors corpus",
    question: "Quel est le prix d'un abonnement Netflix Premium en France ?",
  },
];

async function runTestScenarios() {
  console.log("🚀 Pipeline RAG — exécution des scénarios de test\n");
  for (const scenario of TEST_SCENARIOS) {
    try {
      const r = await answerQuestion(scenario.question);
      printResult(scenario.label, r);
    } catch (err) {
      console.error(`\n❌ Erreur sur "${scenario.label}": ${err.message}`);
    }
  }
  console.log("\n" + "=".repeat(72));
  console.log("✅ Fin des scénarios de test.");
  console.log(
    `Rappel: le fallback hors-corpus attendu est: "${NO_CONTEXT_FALLBACK}"`
  );
}

if (require.main === module) {
  // CLI: node rag-pipeline.js                 → joue les 4 scénarios
  //      node rag-pipeline.js "ma question"   → joue une seule question
  const userQuestion = process.argv.slice(2).join(" ").trim();
  const run = userQuestion
    ? answerQuestion(userQuestion).then((r) =>
        printResult("Question CLI", r)
      )
    : runTestScenarios();

  run.catch((err) => {
    console.error("❌", err.message || err);
    process.exit(1);
  });
}

module.exports = {
  answerQuestion,
  TEST_SCENARIOS,
};