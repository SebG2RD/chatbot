/**
 * Vérifie si une de tes clés API répond (sans construire un chatbot complet).
 *
 * Usage (à la racine du projet) :
 *   node scripts/test-api.js           → teste Groq par défaut
 *   node scripts/test-api.js groq
 *   node scripts/test-api.js mistral
 *   node scripts/test-api.js huggingface
 *   node scripts/test-api.js all       → teste les trois, une après l’autre
 */

const path = require("path");
const dotenv = require("dotenv");

const envPath = path.resolve(__dirname, "..", ".env");
const result = dotenv.config({ path: envPath, quiet: true });
if (result.error) {
  console.error("Impossible de charger .env :", result.error.message);
  process.exit(1);
}

/** Message court pour l’API : on veut juste une preuve que ça parle au serveur */
const PING_MESSAGE = "Réponds uniquement par le mot : OK";

async function testGroq() {
  const key = process.env.GROQ_API_KEY;
  if (!key)
    return { ok: false, label: "Groq", detail: "GROQ_API_KEY absente du .env" };

  const res = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: "llama-3.3-70b-versatile",
      messages: [{ role: "user", content: PING_MESSAGE }],
      max_tokens: 8,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      label: "Groq",
      detail: `HTTP ${res.status} — ${JSON.stringify(data)}`,
    };
  }
  const text = data.choices?.[0]?.message?.content ?? "";
  return { ok: true, label: "Groq", detail: text.trim() };
}

async function testMistral() {
  const key = process.env.MISTRAL_API_KEY;
  if (!key)
    return {
      ok: false,
      label: "Mistral",
      detail: "MISTRAL_API_KEY absente du .env",
    };

  const res = await fetch("https://api.mistral.ai/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: "mistral-small-latest",
      messages: [{ role: "user", content: PING_MESSAGE }],
      max_tokens: 8,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      label: "Mistral",
      detail: `HTTP ${res.status} — ${JSON.stringify(data)}`,
    };
  }
  const text = data.choices?.[0]?.message?.content ?? "";
  return { ok: true, label: "Mistral", detail: text.trim() };
}

/** Hugging Face : on vérifie seulement que la clé est reconnue (pas d’appel à un modèle lourd). */
async function testHuggingFace() {
  const key = process.env.HUGGINGFACE_API_KEY;
  if (!key) {
    return {
      ok: false,
      label: "Hugging Face",
      detail: "HUGGINGFACE_API_KEY absente du .env",
    };
  }

  const res = await fetch("https://huggingface.co/api/whoami-v2", {
    headers: { Authorization: `Bearer ${key}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return {
      ok: false,
      label: "Hugging Face",
      detail: `HTTP ${res.status} — ${JSON.stringify(data)}`,
    };
  }
  const name = data.name || data.id || "compte reconnu";
  return { ok: true, label: "Hugging Face", detail: `Clé valide (${name})` };
}

function printResult(r) {
  if (r.ok) {
    console.log(`✓ ${r.label} : ça fonctionne.`);
    console.log(`  Détail : ${r.detail}`);
  } else {
    console.log(`✗ ${r.label} : ne répond pas comme prévu.`);
    console.log(`  Raison : ${r.detail}`);
  }
}

async function main() {
  const arg = (process.argv[2] || "groq").toLowerCase();

  const runners = {
    groq: testGroq,
    mistral: testMistral,
    huggingface: testHuggingFace,
    hf: testHuggingFace,
  };

  if (arg === "all") {
    console.log("Test des trois fournisseurs (Groq, Mistral, Hugging Face)…\n");
    let anyOk = false;
    for (const name of ["groq", "mistral", "huggingface"]) {
      try {
        const r = await runners[name]();
        printResult(r);
        if (r.ok) anyOk = true;
      } catch (e) {
        console.log(`✗ ${name} : erreur réseau ou exception —`, e.message);
      }
      console.log("");
    }
    console.log(
      anyOk
        ? "Au moins une API a répondu correctement."
        : "Aucune des trois n’a réussi.",
    );
    process.exit(anyOk ? 0 : 1);
    return;
  }

  const fn = runners[arg];
  if (!fn) {
    console.error(
      "Usage : node scripts/test-api.js [ groq | mistral | huggingface | all ]",
    );
    process.exit(1);
  }

  console.log(`Test de l’API « ${arg} »…\n`);
  try {
    const r = await fn();
    printResult(r);
    process.exit(r.ok ? 0 : 1);
  } catch (e) {
    console.error("Erreur (réseau ou autre) :", e.message);
    process.exit(1);
  }
}

main();
