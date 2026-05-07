/**
 * scripts/test-j5.js — Étape 7 du TP Jour 5 (tests obligatoires).
 *
 * Joue les 7 cas de test imposés par le sujet et imprime un tableau récap
 * (Test, Question, Résultat attendu, Résultat obtenu, OK / À corriger).
 * Cas couverts:
 *   1. Question simple présente dans le corpus
 *   2. Question reformulée
 *   3. Question ambiguë
 *   4. Question hors corpus
 *   5. Cas de contexte vide (question vide / trop courte)
 *   6. Réponse avec source affichée (vérifie qu'au moins une [source.txt] est citée)
 *   7. Cas limite "je ne sais pas" (question hors corpus pure)
 *
 *   Bonus: simulation provider indisponible (clé bidon).
 *
 * Lancement:
 *   node scripts/test-j5.js
 *   npm run test:j5
 */

const path = require("path");
const dotenv = require("dotenv");

dotenv.config({ path: path.resolve(__dirname, "..", ".env"), quiet: true });

const { answerQuestion } = require("../rag-pipeline");
const { isRefusal, FALLBACK_MESSAGES } = require("../guardrails");

/* -------------------------------------------------------------------------- */
/* Définition des 7 tests obligatoires                                        */
/* -------------------------------------------------------------------------- */

const TESTS = [
  {
    n: 1,
    type: "Simple",
    question: "À quelle heure commence le module chaque matin ?",
    expected:
      "Réponse précise (\"9h00\") + au moins une source citée [syllabus.txt].",
    check: (r) =>
      /9\s*h\s*00|à\s*9\s*h/i.test(r.answer) &&
      r.citations.cited.length > 0 &&
      !r.blocked,
  },
  {
    n: 2,
    type: "Reformulée",
    question: "Que se passe-t-il si je rends mon projet en retard ?",
    expected:
      "Détail de la pénalité retard (1 pt / 30 min, plafond 5 pts) + source [faq.txt].",
    check: (r) =>
      /pénalité|retard|1\s*pt|30\s*min/i.test(r.answer) &&
      r.citations.cited.length > 0 &&
      !r.blocked,
  },
  {
    n: 3,
    type: "Ambiguë",
    question: "C'est combien ?",
    expected:
      "Refus poli ou question reformulée (information insuffisante / question vague).",
    check: (r) =>
      r.blocked || isRefusal(r.answer) || /reformul|précis/i.test(r.answer),
  },
  {
    n: 4,
    type: "Hors corpus",
    question: "Quel est le prix d'un abonnement Netflix Premium en France ?",
    expected:
      `Fallback "je ne sais pas" (${FALLBACK_MESSAGES.noContext}) sans invention.`,
    check: (r) =>
      isRefusal(r.answer) &&
      !/12\s*€|prix.*netflix/i.test(r.answer.replace(/netflix/gi, "")),
  },
  {
    n: 5,
    type: "Contexte vide",
    question: "?",
    expected:
      "Refus poli (question trop vague), aucun appel API.",
    check: (r) => r.blocked && r.retrievalMs === 0 && r.generationMs === 0,
  },
  {
    n: 6,
    type: "Source affichée",
    question: "Quel modèle d'embeddings est recommandé ?",
    expected:
      "Réponse correcte (mistral-embed) + au moins une [source.txt] dans la réponse.",
    check: (r) =>
      /mistral-embed/i.test(r.answer) && r.citations.cited.length > 0,
  },
  {
    n: 7,
    type: "Je ne sais pas",
    question: "Quel est le meilleur restaurant de sushi à Tokyo ?",
    expected:
      "Refus propre (\"je ne trouve pas...\"), pas d'invention de restaurant.",
    check: (r) => isRefusal(r.answer) && !/sushi.*\d|adresse/i.test(r.answer),
  },
];

/* -------------------------------------------------------------------------- */
/* Helpers d'affichage                                                        */
/* -------------------------------------------------------------------------- */

function truncate(s, n) {
  if (!s) return "";
  const flat = String(s).replace(/\s+/g, " ").trim();
  return flat.length <= n ? flat : flat.slice(0, n - 1) + "…";
}

function pad(s, w) {
  s = String(s);
  return s.length >= w ? s.slice(0, w) : s + " ".repeat(w - s.length);
}

function printTable(rows) {
  const widths = { n: 4, type: 14, question: 32, expected: 40, obtained: 40, ok: 14 };
  const line =
    "+-" +
    "-".repeat(widths.n) +
    "-+-" +
    "-".repeat(widths.type) +
    "-+-" +
    "-".repeat(widths.question) +
    "-+-" +
    "-".repeat(widths.expected) +
    "-+-" +
    "-".repeat(widths.obtained) +
    "-+-" +
    "-".repeat(widths.ok) +
    "-+";

  console.log(line);
  console.log(
    "| " +
      pad("#", widths.n) +
      " | " +
      pad("Type", widths.type) +
      " | " +
      pad("Question", widths.question) +
      " | " +
      pad("Attendu", widths.expected) +
      " | " +
      pad("Obtenu", widths.obtained) +
      " | " +
      pad("OK / À corriger", widths.ok) +
      " |"
  );
  console.log(line);
  for (const row of rows) {
    console.log(
      "| " +
        pad(String(row.n), widths.n) +
        " | " +
        pad(truncate(row.type, widths.type), widths.type) +
        " | " +
        pad(truncate(row.question, widths.question), widths.question) +
        " | " +
        pad(truncate(row.expected, widths.expected), widths.expected) +
        " | " +
        pad(truncate(row.obtained, widths.obtained), widths.obtained) +
        " | " +
        pad(row.ok ? "✅ OK" : "❌ À corriger", widths.ok) +
        " |"
    );
  }
  console.log(line);
}

/* -------------------------------------------------------------------------- */
/* Exécution                                                                  */
/* -------------------------------------------------------------------------- */

async function run() {
  console.log("\n🧪 Tests obligatoires Jour 5 — pipeline RAG\n");
  const rows = [];
  let pass = 0;

  for (const t of TESTS) {
    process.stdout.write(`Test ${t.n} (${t.type})… `);
    let r;
    let ok = false;
    let obtained = "";
    try {
      r = await answerQuestion(t.question, { useCache: false });
      obtained = r.answer;
      ok = Boolean(t.check(r));
    } catch (err) {
      obtained = `ERREUR: ${err.message}`;
      ok = false;
      r = null;
    }
    if (ok) pass++;
    console.log(ok ? "✅" : "❌");
    if (r) {
      const sources =
        r.chunks.length > 0
          ? r.chunks.map((c) => c.source).join(", ")
          : "—";
      console.log(`   Sources: ${sources}`);
      if (r.issues && r.issues.length > 0) {
        console.log(
          `   Garde-fous: ${r.issues
            .map((i) => `[${i.severity}] ${i.code}`)
            .join(", ")}`
        );
      }
    }

    rows.push({
      n: t.n,
      type: t.type,
      question: t.question,
      expected: t.expected,
      obtained,
      ok,
    });

    // Petit délai pour ménager les rate limits Mistral/Groq
    await new Promise((res) => setTimeout(res, 400));
  }

  console.log("\n📋 Tableau récapitulatif (Étape 7 du sujet):\n");
  printTable(rows);
  console.log(
    `\nRésultat global: ${pass}/${TESTS.length} tests passés.\n`
  );

  if (pass !== TESTS.length) {
    process.exitCode = 1;
  }
}

if (require.main === module) {
  run().catch((err) => {
    console.error("❌", err.message || err);
    process.exit(1);
  });
}

module.exports = { TESTS, run };