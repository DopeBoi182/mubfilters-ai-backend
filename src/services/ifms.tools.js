const { mubGet } = require("./mubApi.client");

const REFERENCES_TTL_MS = 5 * 60 * 1000;
const MAX_PER_PAGE = 20;

const IFMS_TOOLS = [
  {
    type: "function",
    name: "get_employee_summary",
    description:
      "Get live employee headcount KPIs: totals, active/inactive, gender, employment status, and counts per department and jabatan. Use for questions about how many staff, composition, or distribution.",
    strict: false,
    parameters: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "search_employees",
    description:
      "Search the live employee directory by person name (not numeric id). Also use for team lists filtered by department name, jabatan name, employment status, gender, or active status. Use for contact lookup (phone, email, NIP) and questions like who works in Produksi or operator mesin.",
    strict: false,
    parameters: {
      type: "object",
      properties: {
        search: {
          type: "string",
          description: "Person name, NIP, or keyword. Never a numeric employee id.",
        },
        department: {
          type: "string",
          description: "Department name such as Produksi, HRD, or Quality Control.",
        },
        jabatan: {
          type: "string",
          description: "Job title name such as Operator Mesin or QC Inspector.",
        },
        status_karyawan: {
          type: "string",
          enum: ["Tetap", "Kontrak", "Magang"],
        },
        gender: {
          type: "string",
          enum: ["Laki-laki", "Perempuan"],
        },
        status: {
          type: "string",
          enum: ["active", "inactive"],
        },
      },
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "get_payroll_summary",
    description:
      "Get live payroll spend KPIs: total gross, net disbursed, deductions, monthly trend, earnings/deduction breakdown, and department payroll. Use for payroll summary, total pengeluaran gaji, and follow-ups like how much was spent for all of that.",
    strict: false,
    parameters: {
      type: "object",
      properties: {
        month_from: {
          type: "string",
          description: "Start period YYYY-MM",
        },
        month_to: {
          type: "string",
          description: "End period YYYY-MM",
        },
        status: {
          type: "string",
          enum: ["draft", "posted"],
          description: "Use posted for actual spend unless the user asks about drafts.",
        },
      },
      additionalProperties: false,
    },
  },
  {
    type: "function",
    name: "get_payroll_runs",
    description:
      "List payroll run periods (draft or posted), with totals per period. Use when the user asks which pay periods exist or whether a draft is unposted.",
    strict: false,
    parameters: {
      type: "object",
      properties: {
        period_month: {
          type: "string",
          description: "Specific period YYYY-MM",
        },
        year: {
          type: "string",
          description: "Year YYYY",
        },
        status: {
          type: "string",
          enum: ["draft", "posted"],
        },
      },
      additionalProperties: false,
    },
  },
];

let cachedReferences = null;
let cachedReferencesAt = 0;

function parseArgs(rawArgs) {
  if (!rawArgs) return {};
  if (typeof rawArgs === "object") return rawArgs;
  try {
    const parsed = JSON.parse(rawArgs);
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function sanitizeSearch(value) {
  const cleaned = String(value || "")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\S+@\S+/g, "")
    .replace(/mubfilters\.com/gi, "")
    .replace(/[^a-zA-Z0-9\u00C0-\u024F\s.'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);

  if (!cleaned) return undefined;
  if (/maaf|sorry|informasi tersebut|belum tersedia|silakan hubungi/i.test(cleaned)) {
    return undefined;
  }
  if (/^\d+$/.test(cleaned)) return undefined;
  return cleaned;
}

function pickEnum(value, allowed) {
  return allowed.includes(value) ? value : undefined;
}

function pickMonth(value) {
  return typeof value === "string" && /^\d{4}-\d{2}$/.test(value) ? value : undefined;
}

function pickYear(value) {
  const text = String(value || "");
  return /^\d{4}$/.test(text) ? text : undefined;
}

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (value && typeof value === "object" && Array.isArray(value.data)) return value.data;
  return [];
}

function extractNamedList(data, keys) {
  if (!data || typeof data !== "object") return [];
  for (const key of keys) {
    if (data[key]) return asArray(data[key]);
  }
  return [];
}

function itemName(item) {
  return (item && (item.name || item.nama || item.label)) || "";
}

function matchNamedItem(items, name) {
  const needle = String(name || "").toLowerCase().trim();
  if (!needle) return null;
  let best = null;
  let bestLen = 0;
  for (const item of items || []) {
    const label = itemName(item).toLowerCase();
    if (!label) continue;
    if ((needle.includes(label) || label.includes(needle)) && label.length > bestLen) {
      best = item;
      bestLen = label.length;
    }
  }
  return best;
}

async function getReferences() {
  const now = Date.now();
  if (cachedReferences && now - cachedReferencesAt < REFERENCES_TTL_MS) {
    return cachedReferences;
  }

  const payload = await mubGet("/api/employees/references");
  const data = payload && payload.data ? payload.data : payload;
  cachedReferences = {
    departments: extractNamedList(data, ["departments", "departemen", "department"]),
    jabatan: extractNamedList(data, ["jabatan", "positions", "job_titles", "jabatans"]),
  };
  cachedReferencesAt = now;
  return cachedReferences;
}

function compactPayload(payload) {
  if (!payload || typeof payload !== "object") return payload;
  return {
    success: payload.success,
    message: payload.message,
    data: payload.data,
    meta: payload.meta
      ? {
          current_page: payload.meta.current_page,
          per_page: payload.meta.per_page,
          total_records: payload.meta.total_records,
          last_page: payload.meta.last_page,
          summary: payload.meta.summary,
        }
      : undefined,
  };
}

async function searchEmployees(args) {
  const query = {
    per_page: MAX_PER_PAGE,
    sort_by: "name",
    sort_direction: "asc",
  };

  const search = sanitizeSearch(args.search);
  if (search) query.search = search;

  query.status_karyawan = pickEnum(args.status_karyawan, ["Tetap", "Kontrak", "Magang"]);
  query.gender = pickEnum(args.gender, ["Laki-laki", "Perempuan"]);
  query.status = pickEnum(args.status, ["active", "inactive"]);

  if (args.department || args.jabatan) {
    try {
      const refs = await getReferences();
      const department = matchNamedItem(refs.departments, args.department);
      const jabatan = matchNamedItem(refs.jabatan, args.jabatan);
      if (department && department.id != null) query.department_id = department.id;
      if (jabatan && jabatan.id != null) query.jabatan_id = jabatan.id;
    } catch (error) {
      console.error("Employee references lookup failed:", error.message || error);
    }
  }

  for (const key of Object.keys(query)) {
    if (query[key] === undefined || query[key] === "") delete query[key];
  }

  return compactPayload(await mubGet("/api/employees", query));
}

async function executeIfmsTool(name, rawArgs) {
  const args = parseArgs(rawArgs);
  console.log(`[MUB API] tool ${name} ${JSON.stringify(args)}`);

  switch (name) {
    case "get_employee_summary":
      return compactPayload(await mubGet("/api/employees/summary"));
    case "search_employees":
      return searchEmployees(args);
    case "get_payroll_summary": {
      const query = {
        month_from: pickMonth(args.month_from),
        month_to: pickMonth(args.month_to),
        status: pickEnum(args.status, ["draft", "posted"]) || "posted",
      };
      for (const key of Object.keys(query)) {
        if (!query[key]) delete query[key];
      }
      return compactPayload(await mubGet("/api/payroll/summary", query));
    }
    case "get_payroll_runs": {
      const query = {
        period_month: pickMonth(args.period_month),
        year: pickYear(args.year),
        status: pickEnum(args.status, ["draft", "posted"]),
        per_page: 15,
        sort_by: "period_month",
        sort_direction: "desc",
      };
      for (const key of Object.keys(query)) {
        if (!query[key]) delete query[key];
      }
      return compactPayload(await mubGet("/api/payroll/runs", query));
    }
    default:
      return { error: `Unknown tool: ${name}` };
  }
}

module.exports = {
  IFMS_TOOLS,
  executeIfmsTool,
};
