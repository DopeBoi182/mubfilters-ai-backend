const OpenAI = require("openai");
const fs = require("fs");
const path = require("path");

const FALLBACK_MESSAGE =
  "Maaf, informasi tersebut belum tersedia di mubfilters.com. Silakan hubungi info@mubfilters.com atau +62341-3906005.";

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
]);

let cachedKnowledgePath = null;
let cachedKnowledgeText = null;
let cachedKnowledgeChunks = [];

function tokenize(value) {
  return (value || "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter((token) => token && token.length > 1 && !STOPWORDS.has(token));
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

function selectRelevantKnowledge(chunks, userPrompt, maxChunks = 8) {
  const promptTokens = tokenize(userPrompt);
  const promptSet = new Set(promptTokens);

  const ranked = chunks
    .map((chunk) => {
      const chunkTokens = tokenize(chunk);
      const overlap = chunkTokens.reduce(
        (total, token) => total + (promptSet.has(token) ? 1 : 0),
        0
      );

      return {
        chunk,
        overlap,
      };
    })
    .sort((a, b) => b.overlap - a.overlap);

  const withOverlap = ranked.filter((entry) => entry.overlap > 0).slice(0, maxChunks);
  return {
    chunks: withOverlap.map((entry) => entry.chunk),
    hasOverlap: withOverlap.length > 0,
  };
}

async function generateAssistantReply(historyMessages, userPrompt) {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is not configured");
  }

  const client = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY,
  });

  const contextLines = historyMessages
    .slice(-10)
    .map((message) => `${message.role}: ${message.content}`)
    .join("\n");

  const { chunks } = loadKnowledgeBase();
  const relevantKnowledge = selectRelevantKnowledge(chunks, userPrompt);
  if (!relevantKnowledge.hasOverlap) {
    return FALLBACK_MESSAGE;
  }

  const knowledgeContext = relevantKnowledge.chunks.join("\n\n");
  const input = [
    "You are MUB Filters website assistant.",
    "Rules:",
    "1) Only use facts from KNOWLEDGE_CONTEXT.",
    "2) If the answer is not clearly in KNOWLEDGE_CONTEXT, return EXACTLY this sentence:",
    `"${FALLBACK_MESSAGE}"`,
    "3) Do not add external facts, assumptions, or made-up details.",
    "4) Keep answers concise and practical.",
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
