import type { ContractDetail, ContractLevel } from "./types";

export interface InferenceHealth {
  status: "ok";
  model: string;
  modelLoaded: boolean;
  riskScoringCommit?: string;
}

export interface AnalyzeInput {
  id?: string;
  title: string;
  text: string;
}

export const HEALTH_TIMEOUT_MS = 10_000;
export const ANALYZE_TIMEOUT_MS = 180_000;

export class InferenceError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "InferenceError";
  }
}

export class InferenceNotConfiguredError extends InferenceError {
  constructor() {
    super("NEXT_PUBLIC_INFERENCE_URL is not set.");
    this.name = "InferenceNotConfiguredError";
  }
}

export class InferenceTimeoutError extends InferenceError {
  constructor(public readonly timeoutMs: number) {
    super(`The model service did not respond within ${Math.round(timeoutMs / 1000)}s.`);
    this.name = "InferenceTimeoutError";
  }
}

export class InferenceAbortedError extends InferenceError {
  constructor() {
    super("Request cancelled.");
    this.name = "InferenceAbortedError";
  }
}

export class InferenceNetworkError extends InferenceError {
  constructor(cause: unknown) {
    super("Could not reach the model service (network or CORS error).", { cause });
    this.name = "InferenceNetworkError";
  }
}

export class InferenceHttpError extends InferenceError {
  constructor(
    public readonly status: number,
    public readonly detail: string,
  ) {
    super(detail ? `Model service returned ${status}: ${detail}` : `Model service returned ${status}.`);
    this.name = "InferenceHttpError";
  }
}

export class InferenceResponseError extends InferenceError {
  constructor(reason: string) {
    super(`Unexpected response from the model service: ${reason}.`);
    this.name = "InferenceResponseError";
  }
}

export function getInferenceUrl(): string | null {
  // Must be referenced literally so Next inlines it into the client bundle.
  const raw = process.env.NEXT_PUBLIC_INFERENCE_URL?.trim();
  return raw ? raw.replace(/\/+$/, "") : null;
}

// The timeout and caller's signal cover the whole exchange, including reading the body.
async function request<T>(
  path: string,
  init: RequestInit,
  timeoutMs: number,
  signal: AbortSignal | undefined,
  read: (res: Response) => Promise<T>,
): Promise<T> {
  const base = getInferenceUrl();
  if (!base) throw new InferenceNotConfiguredError();
  if (signal?.aborted) throw new InferenceAbortedError();

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });

  try {
    let res: Response;
    try {
      res = await fetch(`${base}${path}`, { ...init, signal: controller.signal });
    } catch (err) {
      if (timedOut) throw new InferenceTimeoutError(timeoutMs);
      if (signal?.aborted) throw new InferenceAbortedError();
      throw new InferenceNetworkError(err);
    }
    try {
      return await read(res);
    } catch (err) {
      if (timedOut) throw new InferenceTimeoutError(timeoutMs);
      if (signal?.aborted) throw new InferenceAbortedError();
      throw err;
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

async function errorDetail(res: Response): Promise<string> {
  try {
    const body = await res.text();
    try {
      const json = JSON.parse(body) as { detail?: unknown; error?: unknown; message?: unknown };
      const d = json.detail ?? json.error ?? json.message;
      if (typeof d === "string") return d.slice(0, 300);
    } catch {}
    return /^\s*</.test(body) ? "" : body.slice(0, 300);
  } catch {
    return "";
  }
}

async function readJson(res: Response): Promise<unknown> {
  try {
    return await res.json();
  } catch {
    throw new InferenceResponseError("body is not JSON");
  }
}

export async function checkHealth(opts: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<InferenceHealth> {
  const body = (await request("/health", { method: "GET" }, opts.timeoutMs ?? HEALTH_TIMEOUT_MS, opts.signal, async (res) => {
    if (!res.ok) throw new InferenceHttpError(res.status, await errorDetail(res));
    return readJson(res);
  })) as Partial<InferenceHealth> | null;
  if (!body || body.status !== "ok") throw new InferenceResponseError("health status is not ok");
  return {
    status: "ok",
    model: typeof body.model === "string" ? body.model : "unknown",
    modelLoaded: body.modelLoaded === true,
    riskScoringCommit: typeof body.riskScoringCommit === "string" ? body.riskScoringCommit : undefined,
  };
}

const LEVELS: readonly ContractLevel[] = ["Low", "Medium", "High", "Review Required"];

export function validateContractDetail(value: unknown): ContractDetail {
  if (!value || typeof value !== "object") throw new InferenceResponseError("not an object");
  const v = value as Record<string, unknown>;
  if (typeof v.text !== "string") throw new InferenceResponseError("missing text");
  if (!Array.isArray(v.findings)) throw new InferenceResponseError("findings is not an array");
  if (!Array.isArray(v.groups)) throw new InferenceResponseError("groups is not an array");
  if (!Array.isArray(v.notDetected)) throw new InferenceResponseError("notDetected is not an array");
  if (!Array.isArray(v.detectedCategories)) throw new InferenceResponseError("detectedCategories is not an array");
  const t = v.triage as Record<string, unknown> | undefined;
  if (!t || typeof t !== "object") throw new InferenceResponseError("missing triage");
  if (!LEVELS.includes(t.level as ContractLevel)) throw new InferenceResponseError(`unknown triage level "${String(t.level)}"`);
  if (t.score !== null && typeof t.score !== "number") throw new InferenceResponseError("triage score is not a number or null");
  for (const f of v.findings as unknown[]) {
    const fi = f as Record<string, unknown> | null;
    if (!fi || typeof fi.start !== "number" || typeof fi.end !== "number" || typeof fi.category !== "string") {
      throw new InferenceResponseError("malformed finding");
    }
  }
  return { ...(value as ContractDetail), id: typeof v.id === "string" && v.id ? v.id : `uploaded-${Date.now().toString(36)}` };
}

export async function analyzeContract(
  input: AnalyzeInput,
  signal?: AbortSignal,
  timeoutMs: number = ANALYZE_TIMEOUT_MS,
): Promise<ContractDetail> {
  const body = await request(
    "/analyze",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) },
    timeoutMs,
    signal,
    async (res) => {
      if (!res.ok) throw new InferenceHttpError(res.status, await errorDetail(res));
      return readJson(res);
    },
  );
  return validateContractDetail(body);
}
