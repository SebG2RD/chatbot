const { extractCitations, validateCitations } = require("../citations");
const { detectIssues, applyGuardrails, isRefusal } = require("../guardrails");

/**
 * Tests unitaires (assertions simples) pour citations.js et guardrails.js.
 * Aucun appel API ici.
 *
 * Usage:
 *   node scripts/test-citations.js
 */

let pass = 0;
let fail = 0;

function check(label, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    pass++;
    console.log(`  ✅ ${label}`);
  } else {
    fail++;
    console.log(`  ❌ ${label}`);
    console.log(`     attendu: ${JSON.stringify(expected)}`);
    console.log(`     obtenu : ${JSON.stringify(actual)}`);
  }
}

console.log("== citations.extractCitations ==");
check(
  "une seule citation",
  extractCitations("Le module commence à 9h00 [syllabus.txt]."),
  ["syllabus.txt"]
);
check(
  "citations multiples séparées",
  extractCitations("Voir [syllabus.txt] puis [faq.txt]."),
  ["syllabus.txt", "faq.txt"]
);
check(
  "citations multiples regroupées",
  extractCitations("D'après [faq.txt, syllabus.txt]."),
  ["faq.txt", "syllabus.txt"]
);
check(
  "déduplication",
  extractCitations("[faq.txt] et encore [faq.txt]."),
  ["faq.txt"]
);
check("aucune citation", extractCitations("Pas de citation ici."), []);
check(
  "citation avec section dans le crochet",
  extractCitations("Réponse [syllabus.txt — Modalités pratiques]."),
  ["syllabus.txt"]
);
check(
  "citation Source N: prefix",
  extractCitations("Voir [Source 1: faq.txt]."),
  ["faq.txt"]
);

console.log("\n== citations.validateCitations ==");
const chunks1 = [
  { source: "faq.txt", score: 0.8 },
  { source: "syllabus.txt", score: 0.7 },
];
const v1 = validateCitations("Réponse [faq.txt].", chunks1);
check("citation valide", v1.valid, ["faq.txt"]);
check("aucune hallucination", v1.hallucinated, []);
check("non citée: syllabus", v1.uncited, ["syllabus.txt"]);
check("ok=true", v1.ok, true);

const v2 = validateCitations("Réponse [autre.txt].", chunks1);
check("citation hallucinée", v2.hallucinated, ["autre.txt"]);
check("ok=false", v2.ok, false);

console.log("\n== guardrails.isRefusal ==");
check(
  "refus standard",
  isRefusal("Je n'ai pas cette information dans la documentation fournie."),
  true
);
check(
  "réponse normale",
  isRefusal("Le module commence à 9h00."),
  false
);

console.log("\n== guardrails.detectIssues ==");
const issues1 = detectIssues({
  question: "x",
  answer: "Réponse normale [faq.txt].",
  chunks: chunks1,
});
check("aucune issue critique", issues1.filter((i) => i.severity === "error"), []);

const issues2 = detectIssues({
  question: "x",
  answer: "Réponse fausse [autre.txt].",
  chunks: chunks1,
});
const codes2 = issues2.map((i) => i.code);
check("HALLUCINATED_CITATION détectée", codes2.includes("HALLUCINATED_CITATION"), true);

const issues3 = detectIssues({
  question: "x",
  answer: "Une réponse confiante mais sans aucune source.",
  chunks: [],
});
check(
  "NO_CONTEXT_BUT_ANSWER détectée",
  issues3.map((i) => i.code).includes("NO_CONTEXT_BUT_ANSWER"),
  true
);

console.log("\n== guardrails.applyGuardrails ==");
const gOk = applyGuardrails({
  question: "x",
  answer: "Le module commence à 9h00. [syllabus.txt]",
  chunks: [{ source: "syllabus.txt", score: 0.83 }],
});
check("réponse propre non bloquée", gOk.blocked, false);

const gBad = applyGuardrails({
  question: "x",
  answer: "Réponse confiante.",
  chunks: [],
});
check(
  "hallucination sans contexte → bloquée",
  gBad.blocked,
  true
);
check(
  "fallback appliqué",
  gBad.text,
  "Je ne trouve pas cette information dans le corpus disponible."
);

console.log(`\n📊 Résultats: ${pass} ✅ / ${fail} ❌`);
process.exit(fail === 0 ? 0 : 1);
