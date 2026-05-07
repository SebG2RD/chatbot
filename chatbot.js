const path = require("path");
const readline = require("readline/promises");
const dotenv = require("dotenv");
const {
  PROVIDERS,
  SELECTABLE_PROVIDER_IDS,
  normalizeProviderId,
  getApiKey,
  askModel,
} = require("./providers");
const { parseArgs, askChoice, wordCount } = require("./utils");
const { runToolUseMode } = require("./agent");
const { toolsDefinitions, executeToolCall } = require("./tools");
const { performRetrieval } = require("./retrieval");
const { answerQuestion } = require("./rag-pipeline");

dotenv.config({ path: path.resolve(__dirname, ".env"), quiet: true });

const SYSTEM_A =
  "Tu es un assistant pédagogique pour des étudiants Bac+3. Réponds clairement.";
const SYSTEM_B =
  "Tu es un assistant technique. Réponds avec plus de précision et donne un exemple si utile.";
const DEFAULT_SYSTEM = "Tu es un assistant pédagogique clair et concis.";

const SYSTEM_WITH_TOOLS = `Tu es un assistant intelligent capable d'utiliser des outils pour répondre aux questions.

Quand l'utilisateur demande quelque chose qui nécessite un outil:
- Une calculatrice pour les opérations mathématiques
- Une recherche météo pour obtenir les conditions météorologiques

IMPORTANT: Tu DOIS formater tes demandes d'outils avec ce format exact (sur une seule ligne):
<tool_call>{"name":"nomDeLoutil","params":{"param1":"valeur1","param2":"valeur2"}}</tool_call>

Exemples:
- Pour calculer 15 + 8: <tool_call>{"name":"calculator","params":{"a":15,"b":8,"operation":"addition"}}</tool_call>
- Pour la météo de Paris: <tool_call>{"name":"getWeather","params":{"city":"Paris"}}</tool_call>

Après avoir reçu le résultat de l'outil, intègre-le naturellement dans ta réponse.`;

const TOKEN_TEST_QUESTIONS = [
  "Explique le concept de token.",
  "Donne un exemple.",
  "Explique encore plus simplement.",
];

const SUMMARY_TEST_TEXT =
  "L’intelligence artificielle générative permet de produire du texte, des images, du code ou d’autres contenus à partir d’instructions données par l’utilisateur. Les grands modèles de langage sont capables de répondre à des questions, de reformuler un document, de résumer un cours ou de générer des idées. Cependant, ces modèles peuvent aussi produire des erreurs, inventer des faits ou donner des réponses très convaincantes mais inexactes. C’est pourquoi il est important de comprendre leurs limites, de vérifier les sorties et de bien concevoir les consignes envoyées au modèle.";

const TRANSLATE_TEST_TEXT =
  "Large language models can generate useful answers very quickly, but they do not truly understand the world as humans do. They predict likely sequences of tokens based on patterns learned during training. This is why they can be impressive and still make mistakes.";

function providerChoicesForMenu() {
  return SELECTABLE_PROVIDER_IDS.map((id) => ({
    label: `${PROVIDERS[id].label}${getApiKey(id) ? "" : " (clé manquante)"}`,
    value: id,
  }));
}

function modelChoicesForMenu(providerId) {
  return PROVIDERS[providerId].models.map((m) => ({
    label: `${m.label} — ${m.id}`,
    value: m.id,
  }));
}

async function resolveProviderAndModel(flags, rl, modeName) {
  let providerId = normalizeProviderId(flags.provider);
  if (!providerId) {
    providerId = await askChoice(rl, "Choix du provider", providerChoicesForMenu(), 0);
  }
  if (!providerId) {
    throw new Error("Aucun provider sélectionné.");
  }
  /** @type {string} */
  const selectedProviderId = providerId;

  const provider = PROVIDERS[selectedProviderId];
  if (!provider) throw new Error(`Provider inconnu: ${selectedProviderId}`);
  if (provider.unavailableReason) throw new Error(provider.unavailableReason);
  if (!getApiKey(selectedProviderId)) {
    throw new Error(`Clé manquante pour ${provider.label}: ${provider.envKey}`);
  }

  let model = flags.model;
  if (!model) {
    const defaultIndex = provider.models.findIndex((m) => m.id === provider.defaultModel);
    model = await askChoice(
      rl,
      `Choix du modèle (${provider.label})`,
      modelChoicesForMenu(selectedProviderId),
      defaultIndex >= 0 ? defaultIndex : 0
    );
  }

  console.log(`\nMode: ${modeName}`);
  console.log(`Provider: ${provider.label}`);
  console.log(`Modèle: ${model}\n`);
  return { providerId: selectedProviderId, model };
}

async function runOnce(flags, rl) {
  const { providerId, model } = await resolveProviderAndModel(flags, rl, "Mode simple");
  const messages = [
    { role: "system", content: DEFAULT_SYSTEM },
    { role: "user", content: "Explique ce qu'est un token." },
  ];
  const result = await askModel({ providerId, model, messages, onToken: undefined });
  console.log(result.text);
}


async function runHistoryDemo(flags, rl, withHistory) {
  const { providerId, model } = await resolveProviderAndModel(flags, rl, "Mode historique");
  const baseSystem = { role: "system", content: DEFAULT_SYSTEM };
  const history = [baseSystem];

  for (const q of TOKEN_TEST_QUESTIONS) {
    const payload = withHistory ? history : [baseSystem];
    payload.push({ role: "user", content: q });
    const result = await askModel({
      providerId,
      model,
      messages: payload,
      onToken: undefined,
    });
    console.log(`\nToi > ${q}`);
    console.log(`Assistant > ${result.text}\n`);
    if (withHistory) history.push({ role: "assistant", content: result.text });
  }
}

async function runSystemTest(flags, rl) {
  const { providerId, model } = await resolveProviderAndModel(flags, rl, "Test system prompt");
  const question = "Explique ce qu’est un token.";
  const variants = [
    { name: "Version A", system: SYSTEM_A },
    { name: "Version B", system: SYSTEM_B },
  ];

  for (const v of variants) {
    const messages = [
      { role: "system", content: v.system },
      { role: "user", content: question },
    ];
    const result = await askModel({ providerId, model, messages, onToken: undefined });
    console.log(`\n=== ${v.name} ===`);
    console.log(`System: ${v.system}`);
    console.log(`Réponse (${result.elapsedMs} ms):\n${result.text}\n`);
  }

  console.log(
    "Différence attendue: A plus pédagogique, B plus technique et plus détaillée."
  );
}

async function runSummary(flags, rl) {
  const { providerId, model } = await resolveProviderAndModel(flags, rl, "Mode résumé");
  const sourceText = flags.text || SUMMARY_TEST_TEXT;

  const messages = [
    {
      role: "system",
      content:
        "Tu es un assistant de synthèse. Tu réponds en français, clair et fiable.",
    },
    {
      role: "user",
      content:
        "Voici un texte:\n\n" +
        sourceText +
        "\n\n1) Fais un résumé en exactement 3 phrases.\n2) Puis fais un résumé en 5 points clés (liste à puces).",
    },
  ];
  const result = await askModel({ providerId, model, messages, onToken: undefined });
  console.log(result.text);
}

async function runTranslate(flags, rl) {
  const { providerId, model } = await resolveProviderAndModel(flags, rl, "Mode traduction");
  const sourceText = flags.text || TRANSLATE_TEST_TEXT;
  const messages = [
    {
      role: "system",
      content:
        "Tu es un assistant de traduction pédagogique. Réponds en français simple.",
    },
    {
      role: "user",
      content:
        "Traduis ce texte en français, puis reformule la traduction en français plus simple:\n\n" +
        sourceText,
    },
  ];
  const result = await askModel({ providerId, model, messages, onToken: undefined });
  console.log(result.text);
}

async function runCompare(flags) {
  const providers = ["groq", "mistral"];
  const question =
    flags.text || "Explique ce qu’est un token et donne un exemple concret pour un étudiant.";
  console.log("\nComparaison providers\n");
  for (const providerId of providers) {
    if (!getApiKey(providerId)) {
      console.log(`- ${PROVIDERS[providerId].label}: clé manquante`);
      continue;
    }
    const model = PROVIDERS[providerId].defaultModel;
    const messages = [
      { role: "system", content: SYSTEM_B },
      { role: "user", content: question },
    ];
    const result = await askModel({ providerId, model, messages, onToken: undefined });
    console.log(`Provider: ${PROVIDERS[providerId].label}`);
    console.log(`  Temps: ${result.elapsedMs} ms`);
    console.log(`  Longueur: ${wordCount(result.text)} mots`);
    console.log(`  Aperçu: ${result.text.slice(0, 160).replace(/\s+/g, " ")}...`);
    console.log("");
  }
}

/**
 * Extrait et exécute les appels d'outils du texte
 * @param {string} text - Texte contenant les demandes d'outils
 * @returns {Object} - {text: texte sans appels, toolCalls: []}
 */
function extractAndExecuteToolCalls(text) {
  const toolCallRegex = /<tool_call>(.*?)<\/tool_call>/g;
  const toolCalls = [];
  let cleanedText = text;

  let match;
  while ((match = toolCallRegex.exec(text)) !== null) {
    try {
      const toolData = JSON.parse(match[1]);
      const result = executeToolCall(toolData.name, toolData.params);
      toolCalls.push({
        name: toolData.name,
        params: toolData.params,
        result: result,
      });
    } catch (error) {
      console.error(`Erreur d'exécution d'outil: ${error.message}`);
    }
  }

  cleanedText = text.replace(toolCallRegex, "").trim();
  return { cleanedText, toolCalls };
}

/**
 * Appelle le modèle avec support des outils (boucle Tool Use)
 */
async function askModelWithTools(options) {
  const {
    providerId,
    model,
    messages,
    temperature = 0.6,
  } = options;

  const provider = PROVIDERS[providerId];
  const apiKey = getApiKey(providerId);

  let currentMessages = [...messages];
  let iterations = 0;
  const maxIterations = 5; // Limite pour éviter les boucles infinies

  while (iterations < maxIterations) {
    iterations++;

    // Appel à l'API
    const res = await fetch(provider.chatUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        messages: currentMessages,
        temperature,
        stream: false,
      }),
    });

    const data = await res.json();
    if (!res.ok) {
      throw new Error(`${provider.label} HTTP ${res.status}: ${JSON.stringify(data)}`);
    }

    const assistantResponse = data?.choices?.[0]?.message?.content?.trim();
    if (!assistantResponse) {
      throw new Error(`${provider.label}: réponse vide`);
    }

    // Chercher les appels d'outils
    const { cleanedText, toolCalls } = extractAndExecuteToolCalls(assistantResponse);

    // Si pas d'appel d'outil, c'est la réponse finale
    if (toolCalls.length === 0) {
      return {
        text: assistantResponse,
        toolsCalled: [],
      };
    }

    // Ajouter la réponse de l'assistant au contexte
    currentMessages.push({
      role: "assistant",
      content: assistantResponse,
    });

    // Ajouter les résultats des outils
    let toolResultsMessage = "Résultats des outils exécutés:\n";
    for (const call of toolCalls) {
      toolResultsMessage += `\n- Outil: ${call.name}\n  Paramètres: ${JSON.stringify(
        call.params
      )}\n  Résultat: ${JSON.stringify(call.result)}`;
    }

    currentMessages.push({
      role: "user",
      content: toolResultsMessage,
    });
  }

  return {
    text: "Nombre maximum d'itérations atteint.",
    toolsCalled: [],
  };
}

function shouldUseTools(userInput) {
  const text = String(userInput || "").toLowerCase();
  if (!text) return false;

  const weatherPattern =
    /\b(m[ée]t[ée]o|temps|temp[ée]rature|pluie|soleil|nuage|vent)\b/.test(text);

  const mathWordsPattern =
    /\b(calcule|calcul|addition|soustraction|multiplication|division|plus|moins|fois|divis[ée] par)\b/.test(
      text
    );

  const mathSymbolsPattern =
    /[\d)]\s*[\+\-\*x×\/]\s*[\d(]/.test(text) ||
    /[\d)]\s*(plus|moins|fois|divis[ée] par)\s*[\d(]/.test(text);

  return weatherPattern || mathWordsPattern || mathSymbolsPattern;
}

async function runInteractive(flags, rl) {
  const { providerId, model } = await resolveProviderAndModel(flags, rl, "Chat interactif simple");
  const history = [{ role: "system", content: DEFAULT_SYSTEM }];

  console.log("=".repeat(60));
  console.log("CHATBOT SIMPLE (SANS OUTILS)");
  console.log("=".repeat(60));
  console.log("Tape ta question. Commandes: /history (voir l'historique), quit (sortir).\n");

  while (true) {
    const input = (await rl.question("Toi > ")).trim();
    if (!input || /^quit$/i.test(input) || /^exit$/i.test(input)) break;

    if (input === "/history") {
      console.log("\n--- Historique courant ---");
      history.forEach((msg, index) => {
        const roleLabel =
          msg.role === "system"
            ? "System"
            : msg.role === "assistant"
              ? "Assistant"
              : "Toi";
        console.log(`${index + 1}. [${roleLabel}] ${msg.content}`);
      });
      console.log("--- Fin historique ---\n");
      continue;
    }

    history.push({ role: "user", content: input });

    try {
      const result = await askModel({
        providerId,
        model,
        messages: history,
        stream: Boolean(flags.stream),
        onToken: flags.stream ? (chunk) => process.stdout.write(chunk) : undefined,
      });

      if (flags.stream) {
        process.stdout.write("\n");
      } else {
        console.log("=".repeat(60));
        console.log(result.text);
        console.log("=".repeat(60));
      }

      history.push({ role: "assistant", content: result.text });
    } catch (error) {
      console.error(`Erreur: ${error.message}`);
    }
  }

  console.log("\nAu revoir!");
}

async function runInteractiveWithTools(flags, rl) {
  const { providerId, model } = await resolveProviderAndModel(flags, rl, "Chat interactif avec outils");
  // Historique principal: reste neutre pour eviter des appels d'outils inutiles.
  const history = [{ role: "system", content: DEFAULT_SYSTEM }];

  console.log("=".repeat(60));
  console.log("CHATBOT AVEC OUTILS - Assistant intelligent");
  console.log("=".repeat(60));
  console.log("\nOutils disponibles:");
  toolsDefinitions.forEach((tool) => {
    console.log(`\n📌 ${tool.name}`);
    console.log(`   Description: ${tool.description}`);
    console.log(`   Paramètres:`);
    Object.entries(tool.parameters.properties).forEach(([key, prop]) => {
      console.log(`     - ${key}: ${prop.type} (${prop.description})`);
    });
  });
  console.log("\n" + "=".repeat(60));
  console.log("Tape ta question. Commandes: /history (voir l'historique), quit (sortir).\n");

  while (true) {
    const input = (await rl.question("Toi > ")).trim();
    if (!input || /^quit$/i.test(input) || /^exit$/i.test(input)) break;

    if (input === "/history") {
      console.log("\n--- Historique courant ---");
      history.forEach((msg, index) => {
        const roleLabel =
          msg.role === "system"
            ? "System"
            : msg.role === "assistant"
              ? "Assistant"
              : "Toi";
        console.log(`${index + 1}. [${roleLabel}] ${msg.content}`);
      });
      console.log("--- Fin historique ---\n");
      continue;
    }

    console.log("\n[Étape 1] Question reçue: " + input);

    try {
      // Étape 2: Router la requete vers mode outille ou reponse normale.
      console.log("[Étape 2] Envoi au modèle...");
      const useTools = shouldUseTools(input);
      let result;

      if (useTools) {
        const toolMessages = [
          { role: "system", content: SYSTEM_WITH_TOOLS },
          ...history.slice(1),
          { role: "user", content: input },
        ];
        result = await askModelWithTools({
          providerId,
          model,
          messages: toolMessages,
        });
      } else {
        const normalMessages = [...history, { role: "user", content: input }];
        result = await askModel({
          providerId,
          model,
          messages: normalMessages,
          stream: false,
        });
      }

      // Étape 6: Produire la réponse finale
      console.log("[Étape 6] Réponse finale:");
      console.log("=".repeat(60));
      console.log(result.text);
      console.log("=".repeat(60));

      // Ajouter l'echange dans l'historique principal
      history.push({ role: "user", content: input });
      history.push({ role: "assistant", content: result.text });

    } catch (error) {
      console.error(`Erreur: ${error.message}`);
    }
  }

  console.log("\nAu revoir!");
}

/**
 * Mode RAG (Retrieval-Augmented Generation)
 * Pipeline vectorielle: retrieveContext() + generateCompletion()
 * Branchée sur l'index construit par `node create-index.js`.
 */
async function runRAGMode(flags, rl) {
  const { providerId, model } = await resolveProviderAndModel(flags, rl, "Chat avec RAG (vectoriel)");

  console.log("=".repeat(70));
  console.log("🧠 CHATBOT RAG — Pipeline vectorielle sur corpus privé");
  console.log("=".repeat(70));
  console.log("\n📚 Corpus indexé: data/syllabus.txt, data/faq.txt, data/projet.txt");
  console.log("🔍 Embeddings: mistral-embed   |   Similarité: cosinus");
  console.log("🛡️  Garde-fous J5: top-k≤3, ≤120 mots, refus questions vagues, cache.");
  console.log("💡 Le bot répond uniquement à partir des documents indexés.");
  console.log("\n" + "=".repeat(70));
  console.log("Tape ta question. Commandes: quit (sortir).\n");

  while (true) {
    const input = (await rl.question("Toi > ")).trim();
    if (!input || /^quit$/i.test(input) || /^exit$/i.test(input)) break;

    console.log("\n[Étape 1] Question reçue: " + input);

    try {
      // Toute la politique J5 (top-k≤3, refus questions vagues, garde-fous, cache)
      // est centralisée dans answerQuestion(). On évite ainsi la duplication.
      console.log("[Étape 2] 🔍 retrieveContext + generateCompletion...");
      const r = await answerQuestion(input, { providerId, model });

      if (r.cached) console.log("   ♻️  réponse servie depuis le cache (0 appel API).");

      console.log("[Étape 3] 💬 Réponse finale:");
      console.log("=".repeat(70));
      console.log(r.answer);
      console.log("=".repeat(70));

      if (r.chunks.length === 0) {
        console.log("\n📚 Sources: (aucune au-dessus du seuil)");
      } else {
        console.log("\n📚 Sources utilisées:");
        r.chunks.forEach((c, i) => {
          const sec = c.section ? ` — ${c.section}` : "";
          console.log(`   ${i + 1}. ${c.source}${sec}  (score=${c.score.toFixed(3)})`);
        });
      }

      if (r.citations && r.citations.hallucinated.length > 0) {
        console.log(
          `\n⚠️  Citation hallucinée: ${r.citations.hallucinated.join(", ")} ` +
            `(absente des sources fournies)`
        );
      }
      if (r.issues && r.issues.length > 0) {
        console.log("\n🛡️  Garde-fous:");
        r.issues.forEach((i) =>
          console.log(`   [${i.severity.toUpperCase()}] ${i.code} — ${i.message}`)
        );
        if (r.blocked) {
          console.log("   → réponse remplacée par le fallback.");
        }
      }
    } catch (error) {
      console.error(`❌ Erreur RAG: ${error.message}`);
      if (/Index introuvable/i.test(error.message)) {
        console.error("👉 Reconstruis l'index avec:  node create-index.js");
      } else if (/Cl[ée] (?:API )?manquante|GROQ_API_KEY|MISTRAL_API_KEY/i.test(error.message)) {
        console.error("👉 Vérifie ton .env (au moins une clé provider valide).");
      }
    }
  }

  console.log("\nAu revoir!");
}

/**
 * Mode RAG legacy (Jour 3) — retrieval par mots-clés sur document-source.txt.
 * Conservé pour comparaison avec la pipeline vectorielle.
 */
async function runRAGKeywordsMode(flags, rl) {
  const { providerId, model } = await resolveProviderAndModel(flags, rl, "Chat avec RAG (mots-clés, legacy)");

  console.log("=".repeat(70));
  console.log("🧠 CHATBOT RAG (LEGACY) - Retrieval par mots-clés");
  console.log("=".repeat(70));

  while (true) {
    const input = (await rl.question("Toi > ")).trim();
    if (!input || /^quit$/i.test(input) || /^exit$/i.test(input)) break;

    try {
      const retrievalResult = performRetrieval(input);
      if (retrievalResult.relevantCount === 0) {
        console.log("Je n'ai pas trouvé d'information pertinente.");
        continue;
      }
      const result = await askModel({
        providerId,
        model,
        messages: [{ role: "system", content: retrievalResult.ragPrompt }],
        temperature: 0.6,
      });
      console.log("=".repeat(70));
      console.log(result.text);
      console.log("=".repeat(70));
    } catch (error) {
      console.error(`❌ Erreur: ${error.message}`);
    }
  }
  console.log("\nAu revoir!");
}

function printHelp() {
  console.log(`
node chatbot.js                           # chat interactif avec outils (Tool Use)
node chatbot.js --simple                  # chat interactif simple (sans outils)
node chatbot.js --rag                     # chat RAG vectoriel sur corpus privé (Jour 4)
node chatbot.js --rag-keywords            # chat RAG legacy par mots-clés (Jour 3)
node chatbot.js --once                    # test simple
node chatbot.js --demo                    # test historique
node chatbot.js --demo-sans-historique    # sans historique
node chatbot.js --system-test             # comparer 2 system prompts
node chatbot.js --summary                 # résumé
node chatbot.js --translate               # traduction
node chatbot.js --compare                 # comparer 2 providers
node chatbot.js --tools                   # assistant avec outils (mode dédié)

Options:
  --provider <groq|mistral|huggingface|chatgpt|claude>
  --model <id>
  --text "<texte personnalisé>"
  --system "<consigne système personnalisée>"
  --stream (affichage progressif de la réponse en mode chat interactif)
`);
}

async function main() {
  const flags = parseArgs(process.argv);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    const mode = flags.mode;
    if (mode === "--help" || mode === "-h") {
      printHelp();
      return;
    }
    if (mode === "--once") {
      await runOnce(flags, rl);
      return;
    }
    if (mode === "--demo") {
      await runHistoryDemo(flags, rl, true);
      return;
    }
    if (mode === "--demo-sans-historique") {
      await runHistoryDemo(flags, rl, false);
      return;
    }
    if (mode === "--system-test") {
      await runSystemTest(flags, rl);
      return;
    }
    if (mode === "--summary") {
      await runSummary(flags, rl);
      return;
    }
    if (mode === "--translate") {
      await runTranslate(flags, rl);
      return;
    }
    if (mode === "--compare") {
      await runCompare(flags);
      return;
    }
    if (mode === "--tools") {
      await runToolUseMode(flags, rl);
      return;
    }
    if (mode === "--rag") {
      await runRAGMode(flags, rl);
      return;
    }
    if (mode === "--rag-keywords") {
      await runRAGKeywordsMode(flags, rl);
      return;
    }
    if (mode === "--simple") {
      await runInteractive(flags, rl);
      return;
    }
    if (mode) throw new Error(`Mode inconnu: ${mode}. Utilise --help`);

    // Mode par défaut: interactif avec outils
    await runInteractiveWithTools(flags, rl);
  } finally {
    rl.close();
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
