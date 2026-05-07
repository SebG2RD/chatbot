const path = require("path");
const readline = require("readline/promises");
const dotenv = require("dotenv");
const {
  PROVIDERS,
  SELECTABLE_PROVIDER_IDS,
  normalizeProviderId,
  getApiKey,
} = require("./providers");
const { parseArgs, askChoice, wordCount } = require("./utils");
const { toolsDefinitions, executeToolCall } = require("./tools");

dotenv.config({ path: path.resolve(__dirname, ".env"), quiet: true });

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

async function resolveProviderAndModel(flags, rl) {
  let providerId = normalizeProviderId(flags.provider);
  if (!providerId) {
    providerId = await askChoice(rl, "Choix du provider", providerChoicesForMenu(), 0);
  }
  if (!providerId) {
    throw new Error("Aucun provider sélectionné.");
  }

  const provider = PROVIDERS[providerId];
  if (!provider) throw new Error(`Provider inconnu: ${providerId}`);
  if (provider.unavailableReason) throw new Error(provider.unavailableReason);
  if (!getApiKey(providerId)) {
    throw new Error(`Clé manquante pour ${provider.label}: ${provider.envKey}`);
  }

  let model = flags.model;
  if (!model) {
    const defaultIndex = provider.models.findIndex((m) => m.id === provider.defaultModel);
    model = await askChoice(
      rl,
      `Choix du modèle (${provider.label})`,
      modelChoicesForMenu(providerId),
      defaultIndex >= 0 ? defaultIndex : 0
    );
  }

  console.log(`\nProvider: ${provider.label}`);
  console.log(`Modèle: ${model}\n`);
  return { providerId, model };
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
    console.log(`\n[Appel au modèle - Itération ${iterations}]`);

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

    console.log(`\n[Réponse du modèle]:\n${assistantResponse}\n`);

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
      console.log(`✓ Outil exécuté: ${call.name}`);
      console.log(`  Paramètres: ${JSON.stringify(call.params)}`);
      console.log(`  Résultat: ${JSON.stringify(call.result)}\n`);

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

/**
 * Mode interactif avec Tool Use
 */
async function runToolUseMode(flags, rl) {
  const { providerId, model } = await resolveProviderAndModel(flags, rl);

  console.log("=".repeat(60));
  console.log("MODE TOOL USE - Assistant avec outils");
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

  const history = [
    { role: "system", content: SYSTEM_WITH_TOOLS },
  ];

  let running = true;
  while (running) {
    console.log("\nQue voulez-vous demander? (ou 'quit' pour quitter)");
    const userInput = await rl.question("> ");

    if (userInput.toLowerCase() === "quit") {
      running = false;
      continue;
    }

    history.push({ role: "user", content: userInput });

    try {
      const result = await askModelWithTools({
        providerId,
        model,
        messages: history,
      });

      // Ajouter la réponse finale à l'historique
      history.push({
        role: "assistant",
        content: result.text,
      });

      console.log("\n" + "=".repeat(60));
      console.log("RÉPONSE FINALE:");
      console.log("=".repeat(60));
      console.log(result.text);
    } catch (error) {
      console.error(`Erreur: ${error.message}`);
    }
  }

  console.log("\nAu revoir!");
}

/**
 * Fonction principale
 */
async function main() {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const flags = parseArgs(process.argv.slice(2));
    await runToolUseMode(flags, rl);
  } catch (error) {
    console.error(`Erreur: ${error.message}`);
    process.exit(1);
  } finally {
    rl.close();
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  askModelWithTools,
  extractAndExecuteToolCalls,
  runToolUseMode,
};
