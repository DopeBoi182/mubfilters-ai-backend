const REQUEST_TIMEOUT_MS = 4000;
const DEFAULT_BASE_URL = "https://mubfilters.cloud";

let cachedToken = null;
let loginPromise = null;

function getBaseUrl() {
  return (process.env.MUB_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, "");
}

function extractToken(payload) {
  if (!payload || typeof payload !== "object") return null;
  return (
    payload.token ||
    payload.access_token ||
    (payload.data && (payload.data.token || payload.data.access_token)) ||
    null
  );
}

function logMub(message) {
  console.log(`[MUB API] ${message}`);
}

function assertAllowedGetPath(pathname) {
  if (
    pathname === "/api/employees" ||
    pathname === "/api/employees/summary" ||
    pathname === "/api/employees/references" ||
    pathname === "/api/payroll/summary" ||
    pathname === "/api/payroll/references" ||
    pathname === "/api/payroll/runs"
  ) {
    return;
  }

  throw new Error(`MUB API path is not allowed: ${pathname}`);
}

async function parseJson(response) {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

async function login() {
  const email = process.env.MUB_API_EMAIL;
  const password = process.env.MUB_API_PASSWORD;
  if (!email || !password) {
    throw new Error("MUB_API_EMAIL and MUB_API_PASSWORD are not configured");
  }

  const loginUrl = `${getBaseUrl()}/api/user/login`;
  logMub(`POST ${loginUrl}`);
  const startedAt = Date.now();

  let response;
  try {
    response = await fetch(loginUrl, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ email, password }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    logMub(`POST ${loginUrl} -> failed (${Date.now() - startedAt}ms): ${error.message}`);
    throw error;
  }

  logMub(`POST ${loginUrl} -> ${response.status} (${Date.now() - startedAt}ms)`);

  const payload = await parseJson(response);
  if (!response.ok) {
    throw new Error(`MUB login failed with status ${response.status}`);
  }

  const token = extractToken(payload);
  if (!token) {
    throw new Error("MUB login did not return a token");
  }

  cachedToken = token;
  return token;
}

async function getToken(force = false) {
  if (!force && cachedToken) return cachedToken;
  if (loginPromise) return loginPromise;

  loginPromise = login().finally(() => {
    loginPromise = null;
  });
  return loginPromise;
}

async function mubGet(pathname, query = {}, { retryOn401 = true } = {}) {
  assertAllowedGetPath(pathname);

  const token = await getToken();
  const url = new URL(`${getBaseUrl()}${pathname}`);
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    url.searchParams.set(key, String(value));
  }

  const requestUrl = url.toString();
  logMub(`GET ${requestUrl}`);
  const startedAt = Date.now();

  let response;
  try {
    response = await fetch(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        Authorization: `Bearer ${token}`,
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    logMub(`GET ${requestUrl} -> failed (${Date.now() - startedAt}ms): ${error.message}`);
    throw error;
  }

  logMub(`GET ${requestUrl} -> ${response.status} (${Date.now() - startedAt}ms)`);

  if (response.status === 401 && retryOn401) {
    logMub(`GET ${requestUrl} unauthorized, refreshing token and retrying once`);
    cachedToken = null;
    await getToken(true);
    return mubGet(pathname, query, { retryOn401: false });
  }

  const payload = await parseJson(response);
  if (!response.ok) {
    throw new Error(`MUB API ${pathname} failed with status ${response.status}`);
  }

  return payload;
}

module.exports = { mubGet };
