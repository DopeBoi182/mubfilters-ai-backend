const OpenAI = require("openai");
const fs = require("fs");
const path = require("path");
const { IFMS_TOOLS, executeIfmsTool } = require("./ifms.tools");
const { EXPENSE_TOOLS, executeExpenseTool } = require("./expense.tools");
const IFMS_TOOL_NAMES = new Set(IFMS_TOOLS.map((tool) => tool.name));
const EXPENSE_TOOL_NAMES = new Set(EXPENSE_TOOLS.map((tool) => tool.name));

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

function getJakartaDateString() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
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

function extractFunctionCalls(response) {
  return (response.output || []).filter((item) => item.type === "function_call");
}

function buildConversationInput(historyMessages, userPrompt) {
  const input = historyMessages.slice(-10).map((message) => ({
    role: message.role === "assistant" ? "assistant" : "user",
    content: message.content,
  }));
  input.push({ role: "user", content: userPrompt });
  return input;
}

async function executeToolByName(name, rawArgs, userId) {
  if (IFMS_TOOL_NAMES.has(name)) {
    return executeIfmsTool(name, rawArgs);
  }

  if (EXPENSE_TOOL_NAMES.has(name)) {
    return executeExpenseTool(name, rawArgs, userId);
  }

  return { error: `Unknown tool: ${name}` };
}

async function generateAssistantReply(
  historyMessages,
  userPrompt,
  preferredLanguage = "id",
  userId
) {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is not configured");
  }

  const replyLanguage = resolveReplyLanguage(userPrompt, preferredLanguage);
  const fallbackMessage = getFallbackMessage(replyLanguage);
  const languageInstruction =
    replyLanguage === "en"
      ? "Reply in English."
      : "Reply in Bahasa Indonesia.";
  const todayInJakarta = getJakartaDateString();

  const { chunks } = loadKnowledgeBase();
  const relevantKnowledge = selectRelevantKnowledge(chunks, userPrompt, historyMessages);
  const knowledgeContext = relevantKnowledge.hasOverlap
    ? relevantKnowledge.chunks.join("\n\n")
    : "None.";

  const instructions = [
    "You are the MUB Filters assistant.",
    "First understand the user question and conversation history.",
    "Then choose the best tool when live data is needed.",
    "Node.js will execute the tool as an HTTP call. You never invent URLs.",
    `Today in Asia/Jakarta is ${todayInJakarta}.`,
    "Rules:",
    "1) For staff counts, names, phones, emails, departments, and jabatan, call get_employee_summary or search_employees.",
    "2) Find people by name with search_employees.search. Do not look up numeric employee ids.",
    "3) For payroll spend, gaji totals, net/gross, and pay periods, call get_payroll_summary or get_payroll_runs.",
    "4) For personal expense questions (expense transaksi, pengeluaran saya, total pengeluaran pribadi, selama ini, yesterday/kemarin, exact date), ALWAYS call get_expenses first.",
    "5) For all-time totals like 'selama ini' or 'total semua', call get_expenses with no date filters.",
    "6) If user asks another person's expenses (e.g. 'pengeluaran kaka' or 'expenses for Vaughan'), call get_expenses with target_username set to that username.",
    "7) Interpret relative dates using Asia/Jakarta. For yesterday/kemarin use today minus one day.",
    "8) For follow-ups such as 'berapa pengeluaran untuk itu semua' after payroll, call get_payroll_summary.",
    "9) For website facts (factory address, products, company phone, delivery policy), do not call tools. Use KNOWLEDGE_CONTEXT.",
    "10) If a personal expense tool result is empty, answer that there is no expense data yet. Do not ask for date range.",
    "11) If neither a tool result nor KNOWLEDGE_CONTEXT contains the answer, return EXACTLY this sentence:",
    `"${fallbackMessage}"`,
    "12) Do not invent NIK, bank details, home address, or salary numbers that are not in a tool result.",
    "13) Keep answers concise and practical.",
    `14) ${languageInstruction}`,
    "",
    "KNOWLEDGE_CONTEXT:",
    knowledgeContext,
  ].join("\n");

  const client = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
  });

  const model = process.env.OPENAI_MODEL || "gpt-4.1-mini";
  const tools = [...IFMS_TOOLS, ...EXPENSE_TOOLS];
  let response = await client.responses.create({
    model,
    instructions,
    input: buildConversationInput(historyMessages, userPrompt),
    tools,
  });

  const maxToolRounds = 3;
  for (let round = 0; round < maxToolRounds; round += 1) {
    const toolCalls = extractFunctionCalls(response);
    if (toolCalls.length === 0) break;

    const toolOutputs = [];
    for (const toolCall of toolCalls) {
      try {
        const result = await executeToolByName(toolCall.name, toolCall.arguments, userId);
        toolOutputs.push({
          type: "function_call_output",
          call_id: toolCall.call_id,
          output: JSON.stringify(result),
        });
      } catch (error) {
        console.error(`Tool ${toolCall.name} failed:`, error.message || error);
        toolOutputs.push({
          type: "function_call_output",
          call_id: toolCall.call_id,
          output: JSON.stringify({ error: error.message || "Tool call failed" }),
        });
      }
    }

    response = await client.responses.create({
      model,
      previous_response_id: response.id,
      input: toolOutputs,
      tools,
    });
  }

  return response.output_text || fallbackMessage;
}

module.exports = { generateAssistantReply };
