import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { getLogsFor, type CloudLog } from "@/data/mockCloudLogs";
import lrConfig from "@/data/lr_weights.json";
import { detectAnomalies, type DetectedAnomaly } from "@/lib/anomalyDetector";
import { buildLocalTemplateExplanation } from "@/lib/localTemplateExplain";
import { auditFeatureVector, buildCorpusStats, logisticProbability } from "@/lib/mlFeatures";
import { explainWithOllama } from "@/lib/ollamaExplain";
import { attachGraphPipeline } from "@/lib/graph/attachGraphPipeline";
import type { CloudProvider } from "@/types/cloud";
import { CLOUD_LABELS } from "@/types/cloud";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ExplainProviderMode = "auto" | "ollama" | "gemini" | "local";
type ExplainEngineUsed = "ollama" | "gemini" | "local";

const PROVIDERS: CloudProvider[] = ["aws", "gcp", "azure"];
const DEFAULT_GEMINI_MODEL = "gemini-2.0-flash";
const DEFAULT_OLLAMA_URL = "http://127.0.0.1:11434";
const DEFAULT_OLLAMA_MODEL = "llama3.2";

function getExplainProvider(): ExplainProviderMode {
  const v = process.env.EXPLAIN_PROVIDER?.trim().toLowerCase();
  if (v === "ollama" || v === "gemini" || v === "local" || v === "auto") return v;
  /** Default: rules + logistic regression + template text (no network LLM). Use EXPLAIN_PROVIDER=ollama or auto when Ollama/Gemini are available. */
  return "local";
}

function getGeminiApiKey(): string | null {
  const fromEnv = process.env.GEMINI_API_KEY?.trim();
  if (fromEnv) return fromEnv;
  const candidates = [
    join(/* turbopackIgnore: true */ process.cwd(), "config", "gemini-api-key.local.txt"),
    join(/* turbopackIgnore: true */ process.cwd(), "gemini-api-key.local.txt"),
  ];
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    let raw: string;
    try {
      raw = readFileSync(p, "utf8");
    } catch {
      continue;
    }
    const line = raw
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find(
        (l) =>
          l.length > 20 &&
          !l.startsWith("#") &&
          !l.startsWith("Paste ") &&
          l !== "YOUR_KEY_HERE"
      );
    if (line) return line;
  }
  return null;
}

function isProvider(x: string): x is CloudProvider {
  return PROVIDERS.includes(x as CloudProvider);
}

function geminiFailureDetail(err: unknown): string {
  if (err && typeof err === "object" && "message" in err && typeof (err as Error).message === "string") {
    const m = (err as Error).message;
    return m.length > 200 ? `${m.slice(0, 200)}…` : m;
  }
  return String(err).slice(0, 200);
}

function batchForLlm(
  slice: DetectedAnomaly[],
  stats: ReturnType<typeof buildCorpusStats>,
  corpusSize: number
) {
  return slice.map((a) => {
    const feats = auditFeatureVector(a.log, stats, corpusSize);
    const mlRiskProbability = logisticProbability(feats, lrConfig.weights, lrConfig.bias);
    return {
      logId: a.logId,
      score: a.score,
      mlRiskProbability: Math.round(mlRiskProbability * 10_000) / 10_000,
      reasons: a.reasons,
      log: {
        ts: a.log.ts,
        service: a.log.service,
        action: a.log.action,
        severity: a.log.severity,
        status: a.log.status,
        latencyMs: a.log.latencyMs,
        actor: a.log.actor,
        resource: a.log.resource,
      },
    };
  });
}

function buildUserPrompt(cloud: CloudProvider, slice: DetectedAnomaly[], stats: ReturnType<typeof buildCorpusStats>, n: number) {
  const cloudLabel = CLOUD_LABELS[cloud];
  const payload = batchForLlm(slice, stats, n);
  return `Cloud: ${cloudLabel}\nEach row is already flagged as anomalous. mlRiskProbability is from a small logistic model on audit features (for context only).\nProduce one explanation per logId.\n\nRecords:\n${JSON.stringify(payload, null, 0)}`;
}

async function runGeminiExplanations(
  key: string,
  cloud: CloudProvider,
  slice: DetectedAnomaly[],
  stats: ReturnType<typeof buildCorpusStats>,
  n: number
): Promise<{ logId: string; explanation: string }[]> {
  const genAI = new GoogleGenerativeAI(key);
  const modelName = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const user = buildUserPrompt(cloud, slice, stats, n);
  const prompt = `You are a cloud security and reliability assistant. For each anomaly JSON object below, respond with a JSON array only (no markdown, no code fences), where each element has:
"logId" (string, same as input), "explanation" (string, 2-4 sentences: why this looks anomalous, likely benign vs suspicious interpretation, and concrete next steps like checks, IAM review, or rate limits).

${user}`;

  const parseExplanations = (text: string) => {
    const trimmed = text.trim();
    const jsonMatch = trimmed.match(/\[[\s\S]*\]/);
    const sliceJson = jsonMatch ? jsonMatch[0] : trimmed;
    const parsed = JSON.parse(sliceJson) as unknown;
    if (!Array.isArray(parsed)) throw new Error("Model response was not a JSON array.");
    return parsed.map((x: { logId?: string; explanation?: string }) => ({
      logId: String(x.logId ?? ""),
      explanation: String(x.explanation ?? ""),
    }));
  };

  const callGemini = async (jsonMime: boolean) => {
    const model = genAI.getGenerativeModel({
      model: modelName,
      generationConfig: {
        temperature: 0.2,
        ...(jsonMime ? { responseMimeType: "application/json" } : {}),
      },
    });
    const result = await model.generateContent(prompt);
    const response = result.response;
    const block = response.promptFeedback?.blockReason;
    if (block) throw new Error(`Prompt blocked by model (${block}).`);
    let text: string;
    try {
      text = response.text().trim();
    } catch {
      throw new Error("Empty model response (quota, safety filter, or API error).");
    }
    return parseExplanations(text);
  };

  try {
    return await callGemini(true);
  } catch (e1) {
    console.warn("Gemini (JSON mode) failed, retrying without responseMimeType:", e1);
    return await callGemini(false);
  }
}

export async function POST(req: Request) {
  try {
    let body: { cloud?: string };
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
    }

    const cloud = body.cloud;
    if (!cloud || !isProvider(cloud)) {
      return NextResponse.json(
        { error: "Missing or invalid cloud. Use aws, gcp, or azure." },
        { status: 400 }
      );
    }

    const logs = getLogsFor(cloud);
    const anomalies = detectAnomalies(logs);
    const stats = buildCorpusStats(logs);
    const geminiKey = getGeminiApiKey();
    const mode = getExplainProvider();
    const ollamaBase = process.env.OLLAMA_BASE_URL?.trim() || DEFAULT_OLLAMA_URL;
    const ollamaModel = process.env.OLLAMA_MODEL?.trim() || DEFAULT_OLLAMA_MODEL;

    const slice = anomalies.slice(0, 8);
    let aiRows: { logId: string; explanation: string }[] = [];
    let explainEngine: ExplainEngineUsed = "local";
    let ollamaError: string | null = null;

    const attachMl = () => {
      return anomalies.map((a) => {
        const feats = auditFeatureVector(a.log, stats, logs.length);
        const mlRiskProbability = logisticProbability(feats, lrConfig.weights, lrConfig.bias);
        return {
          ...a,
          mlRiskProbability: Math.round(mlRiskProbability * 10_000) / 10_000,
        };
      });
    };

    type AnomalyWithMl = DetectedAnomaly & { mlRiskProbability: number };

    const mergedBase: AnomalyWithMl[] = attachMl();

    const toDetected = (a: AnomalyWithMl): DetectedAnomaly => ({
      logId: a.logId,
      score: a.score,
      reasons: a.reasons,
      summary: a.summary,
      log: a.log,
    });

    const applyLocalFromRows = (rows: AnomalyWithMl[]) => {
      aiRows = rows.map((a) => ({
        logId: a.logId,
        explanation: buildLocalTemplateExplanation(toDetected(a), a.mlRiskProbability, CLOUD_LABELS[cloud]),
      }));
      explainEngine = "local";
    };

    const mergeAllExplanations = (rows: AnomalyWithMl[]) =>
      rows.map((a) => {
        const fromLlm = aiRows.find((e) => e.logId === a.logId)?.explanation?.trim();
        const aiExplanation =
          fromLlm && fromLlm.length > 0
            ? fromLlm
            : buildLocalTemplateExplanation(toDetected(a), a.mlRiskProbability, CLOUD_LABELS[cloud]);
        return {
          ...a,
          aiExplanation,
          explainSource: explainEngine,
        };
      });

    const tryOllama = async () => {
      const userMessage = buildUserPrompt(cloud, slice, stats, logs.length);
      return explainWithOllama({
        baseUrl: ollamaBase,
        model: ollamaModel,
        userMessage,
        timeoutMs: Number(process.env.OLLAMA_TIMEOUT_MS) || 180_000,
      });
    };

    const tryGemini = async () => {
      if (!geminiKey) throw new Error("No Gemini API key");
      return runGeminiExplanations(geminiKey, cloud, slice, stats, logs.length);
    };

    if (anomalies.length === 0) {
      const { anomalies: emptyWithGraph, graph } = await attachGraphPipeline(
        logs,
        cloud,
        [] as { logId: string; log: CloudLog }[]
      );
      return NextResponse.json({
        cloud,
        label: CLOUD_LABELS[cloud],
        totalLogs: logs.length,
        anomalyCount: 0,
        anomalies: emptyWithGraph,
        explainEngine: "local" as const,
        mlModelId: lrConfig.modelId,
        geminiConfigured: Boolean(geminiKey),
        ollamaBaseUrl: ollamaBase,
        ollamaModel,
        explainProviderMode: mode,
        graph,
      });
    }

    try {
      if (mode === "local") {
        applyLocalFromRows(mergedBase);
      } else if (mode === "ollama") {
        try {
          aiRows = await tryOllama();
          explainEngine = "ollama";
        } catch (e) {
          ollamaError = geminiFailureDetail(e);
          console.warn("Ollama failed, falling back to local templates:", e);
          applyLocalFromRows(mergedBase);
          aiRows = aiRows.map((r) => ({
            ...r,
            explanation:
              `Local LLM (Ollama) unavailable (${ollamaError}). ` +
              `Start Ollama and run: ollama pull ${ollamaModel}. ` +
              r.explanation,
          }));
        }
      } else if (mode === "gemini") {
        if (!geminiKey) {
          applyLocalFromRows(mergedBase);
          aiRows = aiRows.map((r) => ({
            ...r,
            explanation:
              "Gemini selected but no API key configured; using local ML narrative instead. " + r.explanation,
          }));
        } else {
          try {
            aiRows = await tryGemini();
            explainEngine = "gemini";
          } catch (e) {
            const detail = geminiFailureDetail(e);
            console.error("Gemini error", e);
            applyLocalFromRows(mergedBase);
            aiRows = aiRows.map((r) => ({
              ...r,
              explanation: `Gemini failed (${detail}). ` + r.explanation,
            }));
          }
        }
      } else {
        // auto: Ollama → Gemini → local
        try {
          aiRows = await tryOllama();
          explainEngine = "ollama";
        } catch (e1) {
          ollamaError = geminiFailureDetail(e1);
          console.warn("Auto: Ollama failed:", e1);
          if (geminiKey) {
            try {
              aiRows = await tryGemini();
              explainEngine = "gemini";
            } catch (e2) {
              console.warn("Auto: Gemini failed:", e2);
              applyLocalFromRows(mergedBase);
            }
          } else {
            applyLocalFromRows(mergedBase);
          }
        }
      }
    } catch (e) {
      console.error("Explanation pipeline error", e);
      applyLocalFromRows(mergedBase);
    }

    const merged = mergeAllExplanations(mergedBase);
    const { anomalies: withGraph, graph } = await attachGraphPipeline(logs, cloud, merged);

    return NextResponse.json({
      cloud,
      label: CLOUD_LABELS[cloud],
      totalLogs: logs.length,
      anomalyCount: anomalies.length,
      anomalies: withGraph,
      explainEngine,
      explainProviderMode: mode,
      mlModelId: lrConfig.modelId,
      geminiConfigured: Boolean(geminiKey),
      ollamaBaseUrl: ollamaBase,
      ollamaModel,
      ollamaError,
      graph,
    });
  } catch (err) {
    console.error("/api/analyze", err);
    const message = err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
