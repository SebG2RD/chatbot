/**
 * guardrails.js — garde-fous coût + qualité (Jour 5, étapes 2/4/6)
 *
 * Politique simple imposée par le TP Jour 5:
 *   - top-k <= 3
 *   - max 3 chunks injectés au modèle
 *   - réponse <= 120 mots
 *   - 1 appel de génération par requête
 *   - pas de réponse spéculative si retrieval faible
 *   - refus des questions trop vagues
 *   - éviter les appels redondants (cache simple en mémoire)
 *
 * Briques exposées:
 *   - POLICY                : la politique appliquée
 *   - REFUSAL_PATTERNS      : phrases-types signalant un "je ne sais pas"
 *   - FALLBACK_MESSAGES     : formulations recommandées par le TP
 *   - isRefusal(text)       : true si la réponse est un refus poli
 *   - isQuestionTooVague(q) : true si la question est trop courte/imprécise
 *   - enforceMaxWords(t, n) : tronque proprement à n mots
 *   - detectIssues(...)     : retourne une liste d'alertes ({code, severity, message})
 *   - applyGuardrails(...)  : renvoie {text, issues, blocked} prêt à servir
 *   - getCachedAnswer(q)    : cache simple anti-appels redondants
 *   - setCachedAnswer(q, r) : enregistre une réponse dans le cache
 */

const { validateCitations } = require("./citations");

const POLICY = Object.freeze({
  maxTopK: 3,
  maxChunks: 3,
  maxAnswerWords: 120,
  minBestScore: 0.4,
  minQuestionChars: 8,
  minQuestionWords: 3,
});

const REFUSAL_PATTERNS = [
  /je n['e ]ai pas cette information/i,
  /je ne sais pas/i,
  /je ne (?:peux|trouve)/i,
  /information(?:s)? non disponible/i,
  /aucune information/i,
  /pas (?:dans|pr[ée]sent[e]? dans) (?:le|la|cette|votre) (?:contexte|documentation|corpus)/i,
  /ne (?:permet|suffit) pas de r[ée]pondre/i,
];

const FALLBACK_MESSAGES = Object.freeze({
  noContext:
    "Je ne trouve pas cette information dans le corpus disponible.",
  lowConfidence:
    "Les éléments récupérés ne suffisent pas pour répondre de manière fiable.",
  vagueQuestion:
    "Pouvez-vous reformuler votre question avec plus de précision ? (au moins quelques mots-clés concrets)",
  hallucinated:
    "Je préfère ne pas répondre : la réponse générée citait une source absente du corpus.",
  emptyAnswer:
    "Le modèle n'a renvoyé aucun contenu exploitable. Je ne trouve pas cette information dans le corpus disponible.",
});

function isRefusal(text) {
  if (!text) return false;
  return REFUSAL_PATTERNS.some((re) => re.test(text));
}

/**
 * Détecte si une question est trop vague pour être traitée correctement.
 * Critères simples : longueur minimale + mots significatifs.
 */
function isQuestionTooVague(question) {
  if (!question || typeof question !== "string") return true;
  const trimmed = question.trim();
  if (trimmed.length < POLICY.minQuestionChars) return true;
  const words = trimmed.split(/\s+/).filter((w) => w.length > 2);
  if (words.length < POLICY.minQuestionWords) return true;
  // Questions vides de sens, fréquentes en démo: "?", "hello", "test", "ok"
  const onlyNoise = /^(?:bonjour|salut|hello|hi|test|ok|merci|coucou|\?+|\.+)$/i;
  if (onlyNoise.test(trimmed)) return true;
  return false;
}

/**
 * Tronque proprement une réponse à `maxWords` mots, en ajoutant un suffixe
 * explicite si la coupe a eu lieu. Utilisé en complément de la consigne
 * système ("réponds en 120 mots max") qui n'est pas toujours respectée.
 */
function enforceMaxWords(text, maxWords = POLICY.maxAnswerWords) {
  if (!text) return text;
  const words = text.split(/\s+/);
  if (words.length <= maxWords) return text;
  const truncated = words.slice(0, maxWords).join(" ").replace(/[,;:]\s*$/, "");
  return `${truncated}… (réponse tronquée à ${maxWords} mots — garde-fou coût)`;
}

/**
 * Détecte les problèmes courants d'une réponse RAG.
 *
 * @param {object} args
 * @param {string} args.question
 * @param {string} args.answer
 * @param {Array<{source: string, score: number}>} args.chunks
 * @param {{ minBestScore?: number, maxAnswerWords?: number }} args.options
 * @returns {Array<{code: string, severity: 'info'|'warn'|'error', message: string}>}
 */
function detectIssues({ question, answer, chunks, options = {} }) {
  const issues = [];
  const minBestScore = options.minBestScore ?? POLICY.minBestScore;
  const maxAnswerWords = options.maxAnswerWords ?? POLICY.maxAnswerWords;

  if (!answer || !answer.trim()) {
    issues.push({
      code: "EMPTY_ANSWER",
      severity: "error",
      message: "La génération a retourné une réponse vide.",
    });
    return issues;
  }

  if (!chunks || chunks.length === 0) {
    if (!isRefusal(answer)) {
      issues.push({
        code: "NO_CONTEXT_BUT_ANSWER",
        severity: "error",
        message:
          "Aucun chunk n'a été retrouvé mais le modèle a quand même produit une réponse: probable hallucination.",
      });
    }
    return issues;
  }

  const bestScore = chunks[0]?.score ?? 0;
  if (bestScore < minBestScore && !isRefusal(answer)) {
    issues.push({
      code: "LOW_RETRIEVAL_SCORE",
      severity: "warn",
      message: `Le meilleur chunk a un score faible (${bestScore.toFixed(
        3
      )} < ${minBestScore}); la réponse risque d'être peu fondée.`,
    });
  }

  const validation = validateCitations(answer, chunks);
  if (validation.hallucinated.length > 0) {
    issues.push({
      code: "HALLUCINATED_CITATION",
      severity: "error",
      message: `Citation(s) inconnue(s): ${validation.hallucinated.join(", ")}.`,
    });
  }
  if (validation.cited.length === 0 && !isRefusal(answer)) {
    issues.push({
      code: "MISSING_CITATION",
      severity: "info",
      message: "La réponse ne cite aucune source.",
    });
  }

  const wordCount = answer.trim().split(/\s+/).filter(Boolean).length;
  if (wordCount > maxAnswerWords) {
    issues.push({
      code: "ANSWER_TOO_LONG",
      severity: "warn",
      message: `Réponse de ${wordCount} mots > limite ${maxAnswerWords} (sera tronquée).`,
    });
  }

  return issues;
}

/**
 * Applique les garde-fous: si une issue ERROR est détectée, on remplace
 * la réponse par le fallback "je ne sais pas" pour rester conservateur.
 * Si la réponse est trop longue (warn), on la tronque proprement.
 *
 * @returns {{ text: string, issues: Array, blocked: boolean }}
 */
function applyGuardrails(args) {
  const issues = detectIssues(args);
  const hasError = issues.some((i) => i.severity === "error");

  if (hasError) {
    // On choisit le message de fallback le plus parlant selon l'erreur détectée.
    const codes = new Set(issues.map((i) => i.code));
    let text = FALLBACK_MESSAGES.noContext;
    if (codes.has("HALLUCINATED_CITATION")) text = FALLBACK_MESSAGES.hallucinated;
    else if (codes.has("EMPTY_ANSWER")) text = FALLBACK_MESSAGES.emptyAnswer;
    return { text, issues, blocked: true };
  }

  const maxAnswerWords =
    (args.options && args.options.maxAnswerWords) || POLICY.maxAnswerWords;
  const text = enforceMaxWords(args.answer, maxAnswerWords);
  return { text, issues, blocked: false };
}

/* -------------------------------------------------------------------------- */
/* Cache mémoire — évite les appels redondants pendant une même session       */
/* -------------------------------------------------------------------------- */

const _cache = new Map();
const CACHE_MAX = 50;

function _normKey(question) {
  return String(question || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function getCachedAnswer(question) {
  const key = _normKey(question);
  if (!key) return null;
  return _cache.get(key) || null;
}

function setCachedAnswer(question, payload) {
  const key = _normKey(question);
  if (!key) return;
  if (_cache.size >= CACHE_MAX) {
    // FIFO simple : supprime la plus ancienne entrée
    const firstKey = _cache.keys().next().value;
    if (firstKey !== undefined) _cache.delete(firstKey);
  }
  _cache.set(key, payload);
}

function clearCache() {
  _cache.clear();
}

module.exports = {
  POLICY,
  REFUSAL_PATTERNS,
  FALLBACK_MESSAGES,
  // Conservé pour compat avec scripts/test-citations.js
  NO_CONTEXT_FALLBACK: FALLBACK_MESSAGES.noContext,
  isRefusal,
  isQuestionTooVague,
  enforceMaxWords,
  detectIssues,
  applyGuardrails,
  getCachedAnswer,
  setCachedAnswer,
  clearCache,
};