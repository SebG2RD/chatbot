/**
 * citations.js — Bonus 4 (préparation Jour 5)
 *
 * Outils pour extraire et valider les citations [source.txt] présentes
 * dans une réponse RAG, en les confrontant aux chunks réellement injectés
 * dans le contexte.
 *
 * Trois briques exposées:
 *   - extractCitations(text)         → liste des sources citées entre crochets
 *   - validateCitations(text, chunks)→ rapport de validation (vraies/fausses)
 *   - annotateAnswer(text, chunks)   → texte enrichi d'un marqueur ⚠️ si invalide
 */

/**
 * Récupère toutes les sources citées dans un texte sous la forme [xxx.txt].
 * Tolère plusieurs sources dans un même crochet: [a.txt, b.txt].
 *
 * @param {string} text
 * @returns {string[]} liste de noms de fichiers, dédupliquée et en ordre d'apparition
 */
function extractCitations(text) {
  if (!text) return [];
  const bracketRegex = /\[([^\[\]]+)\]/g;
  const filenameRegex = /[A-Za-z0-9_.-]+\.txt/g;
  const found = [];
  let m;
  while ((m = bracketRegex.exec(text)) !== null) {
    const filenames = m[1].match(filenameRegex) || [];
    for (const f of filenames) {
      if (!found.includes(f)) found.push(f);
    }
  }
  return found;
}

/**
 * Compare les sources citées dans la réponse avec les sources des chunks
 * effectivement injectés dans le contexte.
 *
 * @param {string} text   - réponse de generateCompletion
 * @param {Array<{source: string}>} chunks - chunks retournés par retrieveContext
 * @returns {{
 *   cited: string[],      // sources citées dans la réponse
 *   provided: string[],   // sources réellement fournies au LLM
 *   valid: string[],      // citations correctes (présentes dans provided)
 *   hallucinated: string[], // citations qui ne correspondent à AUCUN chunk fourni
 *   uncited: string[],    // sources fournies mais jamais citées
 *   ok: boolean,          // true si aucune citation hallucinée
 * }}
 */
function validateCitations(text, chunks) {
  const cited = extractCitations(text);
  const provided = [...new Set((chunks || []).map((c) => c.source))];
  const valid = cited.filter((c) => provided.includes(c));
  const hallucinated = cited.filter((c) => !provided.includes(c));
  const uncited = provided.filter((p) => !cited.includes(p));
  return {
    cited,
    provided,
    valid,
    hallucinated,
    uncited,
    ok: hallucinated.length === 0,
  };
}

/**
 * Renvoie le texte original avec, en cas d'incohérence détectée,
 * un bandeau d'avertissement en fin de réponse. Pratique pour un mode
 * "demo" où on veut que le bot signale lui-même un problème.
 *
 * @param {string} text
 * @param {Array} chunks
 * @returns {{ text: string, validation: object }}
 */
function annotateAnswer(text, chunks) {
  const validation = validateCitations(text, chunks);
  if (validation.ok && validation.cited.length > 0) {
    return { text, validation };
  }
  if (validation.hallucinated.length > 0) {
    const warning =
      `\n\n⚠️  Citation suspecte: ${validation.hallucinated.join(", ")} ` +
      `n'apparaît pas parmi les sources fournies (${validation.provided.join(", ") || "aucune"}).`;
    return { text: text + warning, validation };
  }
  return { text, validation };
}

module.exports = {
  extractCitations,
  validateCitations,
  annotateAnswer,
};
