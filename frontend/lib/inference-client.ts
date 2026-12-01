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
export const ANALYZE_TIMEOUT_MS = 300_000;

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

export class InferenceServiceError extends InferenceError {
  constructor(detail: string | null) {
    super(detail || "The model service reported an error.");
    this.name = "InferenceServiceError";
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

function parseEventStream(body: string): unknown {
  let event = "";
  for (const line of body.split(/\r?\n/)) {
    if (line.startsWith("event:")) {
      event = line.slice(6).trim();
    } else if (line.startsWith("data:") && (event === "complete" || event === "error")) {
      let data: unknown;
      try {
        data = JSON.parse(line.slice(5));
      } catch {
        throw new InferenceResponseError("event data is not JSON");
      }
      if (event === "error") {
        const message = typeof data === "string" ? data : (data as { error?: unknown } | null)?.error;
        throw new InferenceServiceError(typeof message === "string" ? message.slice(0, 300) : null);
      }
      if (!Array.isArray(data)) throw new InferenceResponseError("result is not an array");
      return data[0];
    }
  }
  throw new InferenceResponseError("stream ended without a result");
}

// Gradio's REST protocol: POST queues the call and returns an event id; GET streams the result as SSE.
async function callGradio(api: string, data: unknown[], timeoutMs: number, signal?: AbortSignal): Promise<unknown> {
  const deadline = Date.now() + timeoutMs;
  const eventId = await request(
    `/gradio_api/call/${api}`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ data }) },
    timeoutMs,
    signal,
    async (res) => {
      if (!res.ok) throw new InferenceHttpError(res.status, await errorDetail(res));
      const body = (await readJson(res)) as { event_id?: unknown } | null;
      if (typeof body?.event_id !== "string") throw new InferenceResponseError("missing event_id");
      return body.event_id;
    },
  );
  try {
    return await request(`/gradio_api/call/${api}/${eventId}`, { method: "GET" }, Math.max(1, deadline - Date.now()), signal, async (res) => {
      if (!res.ok) throw new InferenceHttpError(res.status, await errorDetail(res));
      return parseEventStream(await res.text());
    });
  } catch (err) {
    throw err instanceof InferenceTimeoutError ? new InferenceTimeoutError(timeoutMs) : err;
  }
}

export async function checkHealth(opts: { signal?: AbortSignal; timeoutMs?: number } = {}): Promise<InferenceHealth> {
  const body = (await callGradio("health", [], opts.timeoutMs ?? HEALTH_TIMEOUT_MS, opts.signal)) as Partial<InferenceHealth> | null;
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
  const body = await callGradio("analyze", [input.title, input.text, input.id ?? ""], timeoutMs, signal);
  return validateContractDetail(body);
}
