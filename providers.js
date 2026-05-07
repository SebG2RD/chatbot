const PROVIDERS = {
  groq: {
    label: "Groq",
    chatUrl: "https://api.groq.com/openai/v1/chat/completions",
    envKey: "GROQ_API_KEY",
    defaultModel: "llama-3.1-8b-instant",
    models: [
      { id: "llama-3.1-8b-instant", label: "Llama 3.1 8B (rapide)" },
      { id: "llama-3.3-70b-versatile", label: "Llama 3.3 70B (polyvalent)" },
      { id: "mixtral-8x7b-32768", label: "Mixtral 8x7B" },
    ],
  },
  mistral: {
    label: "Mistral AI",
    chatUrl: "https://api.mistral.ai/v1/chat/completions",
    envKey: "MISTRAL_API_KEY",
    defaultModel: "mistral-small-latest",
    models: [
      { id: "mistral-small-latest", label: "Mistral Small (récent)" },
      { id: "mistral-large-latest", label: "Mistral Large" },
      { id: "open-mistral-7b", label: "Open Mistral 7B" },
    ],
  },
  huggingface: {
    label: "Hugging Face",
    chatUrl: "https://router.huggingface.co/v1/chat/completions",
    envKey: "HUGGINGFACE_API_KEY",
    altEnvKeys: ["HF_TOKEN"],
    defaultModel: "meta-llama/Llama-3.2-3B-Instruct",
    models: [
      { id: "meta-llama/Llama-3.2-3B-Instruct", label: "Llama 3.2 3B" },
      { id: "Qwen/Qwen2.5-7B-Instruct", label: "Qwen 2.5 7B" },
      { id: "openai/gpt-oss-120b", label: "GPT-OSS 120B" },
    ],
  },
  // Noms reconnus en ligne de commande.
  chatgpt: {
    label: "ChatGPT (non configuré ici)",
    unavailableReason:
      "provider=chatgpt est reconnu, mais ce projet n'a pas OPENAI_API_KEY configurée.",
  },
  claude: {
    label: "Claude (non configuré ici)",
    unavailableReason:
      "provider=claude est reconnu, mais ce projet n'a pas ANTHROPIC_API_KEY configurée.",
  },
};

const SELECTABLE_PROVIDER_IDS = ["groq", "mistral", "huggingface"];

function normalizeProviderId(value) {
  if (!value) return null;
  const v = String(value).toLowerCase();
  if (v === "hf") return "huggingface";
  if (Object.prototype.hasOwnProperty.call(PROVIDERS, v)) return v;
  return null;
}

function getApiKey(providerId) {
  const p = PROVIDERS[providerId];
  if (!p || !p.envKey) return null;
  let key = process.env[p.envKey];
  if (!key && Array.isArray(p.altEnvKeys)) {
    for (const alt of p.altEnvKeys) {
      if (process.env[alt]) {
        key = process.env[alt];
        break;
      }
    }
  }
  return key || null;
}

/**
 * @param {{
 *  providerId: any,
 *  model: string,
 *  messages: Array<{role: string, content: string}>,
 *  temperature?: number,
 *  stream?: boolean,
 *  onToken?: ((chunk: string) => void)
 * }} options
 */
async function askModel(options) {
  const {
    providerId,
    model,
    messages,
    temperature = 0.6,
    stream = false,
    onToken = undefined,
  } = options;
  const p = PROVIDERS[providerId];
  if (!p) throw new Error(`Provider inconnu: ${providerId}`);
  if (p.unavailableReason) throw new Error(p.unavailableReason);

  const apiKey = getApiKey(providerId);
  if (!apiKey) {
    throw new Error(`Clé API manquante: ${p.envKey} (.env)`);
  }

  const startedAt = Date.now();
  const res = await fetch(p.chatUrl, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({ model, messages, temperature, stream }),
  });
  const elapsedMs = Date.now() - startedAt;

  if (!stream) {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`${p.label} HTTP ${res.status}: ${JSON.stringify(data)}`);
    }

    const text = data?.choices?.[0]?.message?.content?.trim();
    if (!text) {
      throw new Error(`${p.label}: réponse vide ou format inattendu`);
    }
    return { text, elapsedMs, raw: data };
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => "");
    throw new Error(`${p.label} HTTP ${res.status}: ${errText}`);
  }

  if (!res.body) {
    throw new Error(`${p.label}: stream indisponible (body vide).`);
  }

  const decoder = new TextDecoder();
  const reader = res.body.getReader();
  let buffer = "";
  let builtText = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || !trimmed.startsWith("data:")) continue;
      const payload = trimmed.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;

      try {
        const json = JSON.parse(payload);
        const delta = json?.choices?.[0]?.delta?.content;
        if (typeof delta === "string" && delta.length > 0) {
          builtText += delta;
          if (typeof onToken === "function") onToken(delta);
        }
      } catch (_) {
        // Ignore les fragments JSON partiels/non standards.
      }
    }
  }

  if (!builtText.trim()) {
    throw new Error(`${p.label}: stream terminé sans contenu.`);
  }

  return { text: builtText.trim(), elapsedMs, raw: null };
}

module.exports = {
  PROVIDERS,
  SELECTABLE_PROVIDER_IDS,
  normalizeProviderId,
  getApiKey,
  askModel,
};
