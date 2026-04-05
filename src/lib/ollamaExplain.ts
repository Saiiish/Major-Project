export interface OllamaExplanationRow {
  logId: string;
  explanation: string;
}

const SYSTEM =
  "You are a cloud security assistant. You ONLY explain pre-flagged audit anomalies. " +
  'Reply with a single JSON object (no markdown, no code fences) of the form: {"explanations":[{"logId":"string","explanation":"string"}]}. ' +
  "Each explanation must be 2-4 sentences: why the row looks unusual, benign vs suspicious hypotheses, and concrete next checks (IAM review, tickets, rate limits, key rotation).";

function parseExplanationsPayload(text: string): OllamaExplanationRow[] {
  const trimmed = text.trim();
  const objMatch = trimmed.match(/\{[\s\S]*\}/);
  const slice = objMatch ? objMatch[0] : trimmed;
  const parsed = JSON.parse(slice) as { explanations?: unknown };
  const arr = parsed.explanations;
  if (!Array.isArray(arr)) {
    throw new Error("Ollama JSON missing explanations array.");
  }
  return arr.map((x: { logId?: string; explanation?: string }) => ({
    logId: String(x.logId ?? ""),
    explanation: String(x.explanation ?? ""),
  }));
}

/**
 * Calls a local Ollama instance (same machine). Task-scoped via SYSTEM prompt.
 * @see https://github.com/ollama/ollama/blob/main/docs/api.md
 */
export async function explainWithOllama(params: {
  baseUrl: string;
  model: string;
  userMessage: string;
  timeoutMs?: number;
}): Promise<OllamaExplanationRow[]> {
  const url = `${params.baseUrl.replace(/\/$/, "")}/api/chat`;
  const timeoutMs = params.timeoutMs ?? 180_000;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const tryRequest = async (useJsonFormat: boolean) => {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: controller.signal,
      body: JSON.stringify({
        model: params.model,
        stream: false,
        ...(useJsonFormat ? { format: "json" } : {}),
        messages: [
          { role: "system", content: SYSTEM },
          { role: "user", content: params.userMessage },
        ],
      }),
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Ollama HTTP ${res.status}: ${errBody.slice(0, 400)}`);
    }
    const json = (await res.json()) as { message?: { content?: string } };
    const text = json.message?.content?.trim() ?? "";
    if (!text) throw new Error("Ollama returned empty message content.");
    return parseExplanationsPayload(text);
  };

  try {
    try {
      return await tryRequest(true);
    } catch {
      return await tryRequest(false);
    }
  } finally {
    clearTimeout(timer);
  }
}
