const { askModel, getApiKey } = require("./providers");
const { POLICY, FALLBACK_MESSAGES } = require("./guardrails");

/**
 * Module de génération pour la pipeline RAG.
 *
 * generateCompletion(question, context, options)
 *   - construit un prompt système ancré sur le contexte fourni
 *   - appelle un provider LLM (Groq par défaut, Mistral en fallback)
 *   - retourne une réponse fondée uniquement sur le contexte
 */

const GROUNDED_SYSTEM = `Tu es un assistant pédagogique qui répond à partir d'une documentation interne.

RÈGLES STRICTES, à suivre sans exception:
1. Réponds UNIQUEMENT à partir du contexte fourni dans le message utilisateur.
2. Si l'information n'est pas présente dans le contexte, réponds exactement:
   "Je ne trouve pas cette information dans le corpus disponible."
3. N'utilise jamais tes connaissances générales pour compléter une lacune du contexte.
4. Cite la ou les sources utilisées entre crochets en fin de réponse, par exemple [faq.txt].
5. Sois concis, factuel, et reste en français.
6. Limite ta réponse à ${POLICY.maxAnswerWords} mots maximum (garde-fou coût).`;

const NO_CONTEXT_FALLBACK = FALLBACK_MESSAGES.noContext;

const PROVIDER_CANDIDATES = [
  { providerId: "groq", model: "llama-3.1-8b-instant" },
  { providerId: "mistral", model: "mistral-small-latest" },
  { providerId: "huggingface", model: "meta-llama/Llama-3.2-3B-Instruct" },
];

/**
 * Liste les providers dont la clé API est présente, dans l'ordre de préférence.
 */
function listAvailableProviders() {
  return PROVIDER_CANDIDATES.filter((c) => getApiKey(c.providerId));
}

/**
 * Choisit un couple (providerId, model) disponible parmi ceux configurés.
 * Ordre de préférence: Groq (rapide) → Mistral → Hugging Face.
 */
function pickAvailableProvider() {
  const available = listAvailableProviders();
  if (available.length === 0) {
    throw new Error(
      "Aucune clé API de génération disponible (GROQ_API_KEY / MISTRAL_API_KEY / HUGGINGFACE_API_KEY)."
    );
  }
  return available[0];
}

/**
 * generateCompletion(question, context, options)
 *
 * @param {string} question - Question de l'utilisateur.
 * @param {string} context  - Bloc de contexte produit par retrieveContext().
 * @param {{ providerId?: string, model?: string, temperature?: number }} options
 * @returns {Promise<{ text: string, providerId: string, model: string, elapsedMs: number, grounded: boolean }>}
 */
async function generateCompletion(question, context, options = {}) {
  if (typeof question !== "string" || !question.trim()) {
    throw new Error("generateCompletion: 'question' doit être une chaîne non vide.");
  }

  // Si aucun contexte n'a été retrouvé, on court-circuite le LLM:
  // pas de contexte → pas d'invention.
  if (!context || !context.trim()) {
    return {
      text: NO_CONTEXT_FALLBACK,
      providerId: null,
      model: null,
      elapsedMs: 0,
      grounded: false,
    };
  }

  const fallback = pickAvailableProvider();
  const providerId = options.providerId || fallback.providerId;
  const model = options.model || fallback.model;
  const temperature = options.temperature ?? 0.2;

  const userMessage =
    `CONTEXTE:\n${context}\n\n` +
    `QUESTION: ${question}\n\n` +
    `Réponds en t'appuyant uniquement sur le CONTEXTE ci-dessus.`;

  const messages = [
    { role: "system", content: GROUNDED_SYSTEM },
    { role: "user", content: userMessage },
  ];

  // Étape 2 — provider indisponible: on tente le primaire puis on bascule
  // sur les autres providers disponibles. 1 seule génération réussie est
  // retournée à l'appelant (politique J5: 1 appel par requête).
  const tried = [{ providerId, model }];
  const others = listAvailableProviders().filter(
    (c) => c.providerId !== providerId
  );
  for (const c of others) tried.push(c);

  let lastError;
  for (const attempt of tried) {
    try {
      const result = await askModel({
        providerId: attempt.providerId,
        model: attempt.model,
        messages,
        temperature,
      });
      return {
        text: result.text,
        providerId: attempt.providerId,
        model: attempt.model,
        elapsedMs: result.elapsedMs,
        grounded: true,
        fallbackUsed: attempt.providerId !== providerId,
      };
    } catch (err) {
      lastError = err;
      // Sur erreur de paramètre (clé absente) ou erreur HTTP/réseau, on tente le suivant.
      // En revanche, si plus aucun provider n'est disponible, on remontera l'erreur.
    }
  }

  throw new Error(
    `Tous les providers ont échoué (${tried.map((t) => t.providerId).join(", ")}). ` +
      `Dernière erreur: ${lastError ? lastError.message : "inconnue"}`
  );
}

module.exports = {
  generateCompletion,
  GROUNDED_SYSTEM,
  NO_CONTEXT_FALLBACK,
  pickAvailableProvider,
  listAvailableProviders,
};