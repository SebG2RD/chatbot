function parseArgs(argv) {
  const raw = argv.slice(2);
  const flags = {
    provider: null,
    model: null,
    mode: null,
    system: null,
    text: null,
    stream: false,
  };

  for (let i = 0; i < raw.length; i++) {
    const cur = raw[i];
    const next = raw[i + 1];

    if (cur === "--provider" && next) {
      flags.provider = next.trim();
      i++;
    } else if (cur === "--model" && next) {
      flags.model = next.trim();
      i++;
    } else if (cur === "--mode" && next) {
      flags.mode = next.trim();
      i++;
    } else if (cur === "--system" && next) {
      flags.system = next.trim();
      i++;
    } else if (cur === "--text" && next) {
      flags.text = next;
      i++;
    } else if (cur === "--stream") {
      flags.stream = true;
    } else if (!flags.mode && cur.startsWith("--")) {
      flags.mode = cur;
    }
  }
  return flags;
}

async function askChoice(rl, title, choices, defaultIndex = 0) {
  console.log(`\n--- ${title} ---\n`);
  choices.forEach((c, i) => console.log(`  ${i + 1}) ${c.label}`));
  console.log(`  0) Défaut: ${choices[defaultIndex].label}\n`);

  const input = (await rl.question("Ton choix > ")).trim();
  if (!input || input === "0") return choices[defaultIndex].value;
  const n = parseInt(input, 10);
  if (!Number.isNaN(n) && n >= 1 && n <= choices.length) {
    return choices[n - 1].value;
  }
  console.log("Choix invalide, défaut appliqué.");
  return choices[defaultIndex].value;
}

function wordCount(text) {
  return String(text)
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

module.exports = {
  parseArgs,
  askChoice,
  wordCount,
};
