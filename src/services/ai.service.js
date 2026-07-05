const OpenAI = require("openai");
const fs = require("fs");
const path = require("path");

const FALLBACK_MESSAGES = {
  id: "Maaf, informasi tersebut belum tersedia di mubfilters.com. Silakan hubungi info@mubfilters.com atau +62341-3906005.",
  en: "Sorry, that information is not available on mubfilters.com. Please contact info@mubfilters.com or +62341-3906005.",
};

function resolveReplyLanguage(userPrompt, preferredLanguage = "id") {
  const normalizedPreferred = preferredLanguage === "en" ? "en" : "id";
  const text = (userPrompt || "").toLowerCase();

  const englishMarkers =
    /\b(where|what|how|who|when|why|hello|hi|address|location|contact|phone|email|product|filter|delivery|price|stock|visit|export)\b/i;
  const indonesianMarkers =
    /\b(dimana|di mana|apa|bagaimana|siapa|kapan|mengapa|halo|tolong|alamat|lokasi|kontak|telepon|produk|filter|pengiriman|harga|stok|kunjungan|ekspor)\b/i;

  const looksEnglish = englishMarkers.test(text);
  const looksIndonesian = indonesianMarkers.test(text);

  if (looksEnglish && !looksIndonesian) return "en";
  if (looksIndonesian && !looksEnglish) return "id";
  return normalizedPreferred;
}

function getFallbackMessage(language) {
  return FALLBACK_MESSAGES[language === "en" ? "en" : "id"];
}

const STOPWORDS = new Set([
  "a",
  "an",
  "and",
  "are",
  "as",
  "at",
  "be",
  "by",
  "for",
  "from",
  "has",
  "have",
  "how",
  "i",
  "in",
  "is",
  "it",
  "of",
  "on",
  "or",
  "that",
  "the",
  "to",
  "we",
  "what",
  "when",
  "where",
  "who",
  "why",
  "you",
  "dengan",
  "dan",
  "di",
  "ke",
  "yang",
  "untuk",
  "pada",
  "dari",
  "apa",
  "bagaimana",
  "kami",
  "anda",
  "saya",
  "ini",
  "itu",
  "ya",
  "kah",
  "the",
]);

const INTENT_KEYWORDS = {
  contact: [
    "lokasi",
    "alamat",
    "address",
    "dimana",
    "di mana",
    "kontak",
    "contact",
    "telepon",
    "phone",
    "email",
    "hubungi",
    "telp",
    "pabrik",
    "factory",
    "malang",
    "karangpandan",
  ],
  products: [
    "produk",
    "product",
    "filter",
    "filters",
    "mono",
    "acetate",
    "menthol",
    "capsule",
    "super",
    "slim",
    "rokok",
    "cigarette",
    "layanan",
    "service",
    "services",
  ],
  company: [
    "perusahaan",
    "company",
    "mub",
    "mulia",
    "usaha",
    "bersama",
    "tentang",
    "about",
    "sejarah",
    "history",
    "didirikan",
    "founded",
  ],
  operations: [
    "custom",
    "spesifikasi",
    "specification",
    "produksi",
    "production",
    "kapasitas",
    "capacity",
    "pengiriman",
    "delivery",
    "kirim",
    "export",
    "ekspor",
    "stok",
    "stock",
    "harga",
    "price",
    "kunjungan",
    "visit",
  ],
  quality: [
    "kualitas",
    "quality",
    "iso",
    "qc",
    "quality control",
    "standar",
    "standard",
  ],
};

const CHUNK_INTENTS = {
  "Contact details": "contact",
  "Company": "company",
  "Services / products": "products",
  "Core capabilities": "operations",
  "Operations and logistics": "operations",
  "Quality and standards": "quality",
  "FAQ-derived policy highlights": "operations",
};

let cachedKnowledgePath = null;
let cachedKnowledgeText = null;
let cachedKnowledgeChunks = [];

function normalizeToken(token) {
  return token
    .replace(/(nya|ku|mu|kah)$/u, "")
    .replace(/^(di|ke)/u, "")
    .trim();
}

function tokenize(value) {
  return (value || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .flatMap((token) => {
      const normalized = normalizeToken(token);
      const tokens = [];
      if (token && token.length > 1 && !STOPWORDS.has(token)) tokens.push(token);
      if (normalized && normalized.length > 1 && normalized !== token && !STOPWORDS.has(normalized)) {
        tokens.push(normalized);
      }
      return tokens;
    });
}

function detectIntents(text) {
  const normalizedText = (text || "").toLowerCase();
  const intents = new Set();

  for (const [intent, keywords] of Object.entries(INTENT_KEYWORDS)) {
    if (keywords.some((keyword) => normalizedText.includes(keyword))) {
      intents.add(intent);
    }
  }

  return intents;
}

function getChunkIntent(chunk) {
  const header = chunk.split("\n")[0].replace(/:$/, "").trim();
  return CHUNK_INTENTS[header] || null;
}

function resolveKnowledgePath() {
  const configuredPath = process.env.AI_KNOWLEDGE_FILE || "src/knowledge/mubfilters.com.txt";
  const projectRoot = path.join(__dirname, "..", "..");
  return path.isAbsolute(configuredPath)
    ? configuredPath
    : path.join(projectRoot, configuredPath);
}

function loadKnowledgeBase() {
  const knowledgePath = resolveKnowledgePath();
  if (cachedKnowledgePath === knowledgePath && cachedKnowledgeText) {
    return { knowledgeText: cachedKnowledgeText, chunks: cachedKnowledgeChunks };
  }

  if (!fs.existsSync(knowledgePath)) {
    throw new Error(`AI knowledge file not found: ${knowledgePath}`);
  }

  const knowledgeText = fs.readFileSync(knowledgePath, "utf8").trim();
  if (!knowledgeText) {
    throw new Error(`AI knowledge file is empty: ${knowledgePath}`);
  }

  const chunks = knowledgeText
    .split(/\n{2,}/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);

  cachedKnowledgePath = knowledgePath;
  cachedKnowledgeText = knowledgeText;
  cachedKnowledgeChunks = chunks;

  return { knowledgeText, chunks };
}

function selectRelevantKnowledge(chunks, userPrompt, historyMessages = [], maxChunks = 8) {
  const recentHistory = historyMessages
    .slice(-4)
    .map((message) => message.content)
    .join(" ");
  const searchText = `${recentHistory} ${userPrompt}`.trim();

  const promptTokens = tokenize(searchText);
  const promptSet = new Set(promptTokens);
  const intents = detectIntents(searchText);

  const ranked = chunks
    .map((chunk) => {
      const chunkTokens = tokenize(chunk);
      let score = chunkTokens.reduce(
        (total, token) => total + (promptSet.has(token) ? 1 : 0),
        0
      );

      const chunkIntent = getChunkIntent(chunk);
      if (chunkIntent && intents.has(chunkIntent)) {
        score += 3;
      }

      return {
        chunk,
        score,
      };
    })
    .sort((a, b) => b.score - a.score);

  const selected = ranked.filter((entry) => entry.score > 0).slice(0, maxChunks);

  if (selected.length === 0 && intents.size > 0) {
    const intentMatched = ranked
      .filter((entry) => {
        const chunkIntent = getChunkIntent(entry.chunk);
        return chunkIntent && intents.has(chunkIntent);
      })
      .slice(0, maxChunks);

    return {
      chunks: intentMatched.map((entry) => entry.chunk),
      hasOverlap: intentMatched.length > 0,
    };
  }

  return {
    chunks: selected.map((entry) => entry.chunk),
    hasOverlap: selected.length > 0,
  };
}

async function generateAssistantReply(historyMessages, userPrompt, preferredLanguage = "id") {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is not configured");
  }

  const replyLanguage = resolveReplyLanguage(userPrompt, preferredLanguage);
  const fallbackMessage = getFallbackMessage(replyLanguage);

  const client = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
  });

  const contextLines = historyMessages
    .slice(-10)
    .map((message) => `${message.role}: ${message.content}`)
    .join("\n");

  const { chunks } = loadKnowledgeBase();
  const relevantKnowledge = selectRelevantKnowledge(chunks, userPrompt, historyMessages);
  if (!relevantKnowledge.hasOverlap) {
    return fallbackMessage;
  }

  const languageInstruction =
    replyLanguage === "en"
      ? "Reply in English."
      : "Reply in Bahasa Indonesia.";

  const knowledgeContext = relevantKnowledge.chunks.join("\n\n");
  const input = [
    "You are MUB Filters website assistant.",
    "Rules:",
    "1) Only use facts from KNOWLEDGE_CONTEXT.",
    "2) If the answer is not clearly in KNOWLEDGE_CONTEXT, return EXACTLY this sentence:",
    `"${fallbackMessage}"`,
    "3) Do not add external facts, assumptions, or made-up details.",
    "4) Keep answers concise and practical.",
    `5) ${languageInstruction}`,
    "6) For follow-up questions like location/contact/product, use conversation history plus KNOWLEDGE_CONTEXT.",
    "7) Translate knowledge facts naturally into the reply language when needed.",
    "",
    "KNOWLEDGE_CONTEXT:",
    knowledgeContext,
    "",
    contextLines ? `Conversation history:\n${contextLines}` : "No previous history.",
    `User: ${userPrompt}`,
    "Assistant:",
  ].join("\n\n");

  const response = await client.responses.create({
    model: process.env.OPENAI_MODEL || "gpt-4.1-mini",
    input,
  });

  return response.output_text || "I could not generate a response.";
}

module.exports = { generateAssistantReply };
