export const DEFAULT_MODEL_ACCURATE = "gemini-3.8-flash";
export const DEFAULT_MODEL_FAST = "gemini-3.5-flash-lite";
export const DEFAULT_MODEL_EMBED = "gemini-embedding-2";

export const DEFAULT_ACCURATE_FALLBACKS = [
  "gemini-4-hydrogen",
  "gemini-3.6-flash",
  "gemini-3-flash-preview",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
];

export const DEFAULT_FAST_FALLBACKS = [
  "gemini-3.1-flash-lite",
  "gemini-3.1-flash-lite-preview",
  "gemini-3.6-flash",
  "gemini-3.8-flash",
  "gemini-4-hydrogen",
  "gemini-3-flash-preview",
];

const COOLDOWN_MS = {
  transient: 60 * 1000,
  dailyQuota: 15 * 60 * 1000,
  unavailable: 60 * 60 * 1000,
};

const defaultCooldowns = new Map();

export function parseModelList(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.map((m) => String(m || "").trim()).filter(Boolean);
  }
  return String(raw)
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
}

export function buildModelChain({ primaryEnv, fallbacksEnv, defaultPrimary, defaultFallbacks }) {
  const primaryList = parseModelList(primaryEnv);
  const envFallbacks = parseModelList(fallbacksEnv);

  const primary = primaryList[0] || defaultPrimary;
  const extraPrimary = primaryList.slice(1);
  const fallbacks = envFallbacks.length > 0 ? envFallbacks : defaultFallbacks;

  const seen = new Set();
  const chain = [];
  for (const model of [primary, ...extraPrimary, ...fallbacks]) {
    if (model && !seen.has(model)) {
      seen.add(model);
      chain.push(model);
    }
  }
  return chain;
}

export function isLiteModel(model) {
  return typeof model === "string" && model.toLowerCase().includes("flash-lite");
}

export function classifyGeminiError(err) {
  const rawStatus = err?.status ?? err?.statusCode ?? err?.code;
  const status = typeof rawStatus === "number" ? rawStatus : Number.parseInt(rawStatus, 10);
  const msg = String(err?.message || err || "").toLowerCase();

  const isAuthError =
    status === 401 ||
    msg.includes("api_key_invalid") ||
    msg.includes("api key not valid") ||
    msg.includes("unauthenticated");

  if (isAuthError) {
    return {
      isAuthError: true,
      isModelUnavailable: false,
      isDailyQuota: false,
      isRetryableLimit: false,
      reason: "authentication_error",
    };
  }

  const isModelUnavailable =
    status === 404 ||
    status === 403 ||
    msg.includes("not_found") ||
    msg.includes("not found for api version") ||
    msg.includes("not supported for generatecontent") ||
    msg.includes("permission_denied") ||
    msg.includes("model not found");

  const hasRateOrQuotaSignal =
    status === 429 ||
    msg.includes("429") ||
    msg.includes("resource_exhausted") ||
    msg.includes("rate limit") ||
    msg.includes("quota");

  const isDailyQuota =
    hasRateOrQuotaSignal &&
    (msg.includes("perday") ||
      msg.includes("daily") ||
      msg.includes("limit: 0") ||
      msg.includes("generaterequestsperday") ||
      msg.includes("quota exceeded for metric"));

  const isTransientLimit =
    hasRateOrQuotaSignal ||
    status === 503 ||
    status === 500 ||
    status === 502 ||
    status === 504 ||
    msg.includes("503") ||
    msg.includes("unavailable") ||
    msg.includes("high demand") ||
    msg.includes("overloaded") ||
    msg.includes("etimedout") ||
    msg.includes("econnreset") ||
    msg.includes("fetch failed");

  let reason = "unknown";
  if (isModelUnavailable) reason = "model_unavailable";
  else if (isDailyQuota) reason = "daily_quota_exhausted";
  else if (isTransientLimit) reason = "rate_limit_or_unavailable";

  return {
    isAuthError: false,
    isModelUnavailable,
    isDailyQuota,
    isRetryableLimit: isTransientLimit,
    reason,
  };
}

export function clearModelCooldowns(cooldowns = defaultCooldowns) {
  cooldowns.clear();
}

export function orderModelsByHealth(models, now = Date.now(), cooldowns = defaultCooldowns) {
  const healthy = [];
  const softCooldown = [];

  for (const model of models) {
    const entry = cooldowns.get(model);
    if (!entry || entry.until <= now) {
      if (entry && entry.until <= now) {
        cooldowns.delete(model);
      }
      healthy.push(model);
    } else if (!entry.hardUnavailable) {
      softCooldown.push(model);
    }
  }

  const ordered = [...healthy, ...softCooldown];
  return ordered.length > 0 ? ordered : [...models];
}

export async function executeWithModelFallback({
  models,
  run,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = () => Date.now(),
  cooldowns = defaultCooldowns,
  retryDelayMs = 2000,
  onFallback = null,
}) {
  if (!Array.isArray(models) || models.length === 0) {
    throw new Error("No Gemini models configured.");
  }

  const ordered = orderModelsByHealth(models, now(), cooldowns);
  const transientFailed = [];
  let lastError = null;

  for (let i = 0; i < ordered.length; i += 1) {
    const model = ordered[i];
    try {
      const result = await run(model);
      cooldowns.delete(model);
      return { result, modelUsed: model };
    } catch (err) {
      const info = classifyGeminiError(err);
      if (info.isAuthError || (!info.isModelUnavailable && !info.isDailyQuota && !info.isRetryableLimit)) {
        throw err;
      }

      lastError = err;
      const ttl = info.isModelUnavailable
        ? COOLDOWN_MS.unavailable
        : info.isDailyQuota
          ? COOLDOWN_MS.dailyQuota
          : COOLDOWN_MS.transient;

      cooldowns.set(model, {
        until: now() + ttl,
        hardUnavailable: info.isModelUnavailable,
      });

      if (info.isRetryableLimit && !info.isDailyQuota && !info.isModelUnavailable) {
        transientFailed.push(model);
      }

      if (typeof onFallback === "function") {
        const nextModel = ordered[i + 1] || null;
        onFallback({ failedModel: model, nextModel, reason: info.reason, error: err });
      }
    }
  }

  if (transientFailed.length > 0) {
    await sleep(retryDelayMs);
    for (const model of transientFailed) {
      try {
        const result = await run(model);
        cooldowns.delete(model);
        return { result, modelUsed: model };
      } catch (err) {
        const info = classifyGeminiError(err);
        if (info.isAuthError || (!info.isModelUnavailable && !info.isDailyQuota && !info.isRetryableLimit)) {
          throw err;
        }
        lastError = err;
      }
    }
  }

  throw lastError;
}
