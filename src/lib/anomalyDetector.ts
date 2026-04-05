import type { CloudLog } from "@/data/mockCloudLogs";

export interface DetectedAnomaly {
  logId: string;
  score: number;
  reasons: string[];
  summary: string;
  log: CloudLog;
}

function meanStd(values: number[]) {
  if (values.length === 0) return { mean: 0, std: 1 };
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const v = values.reduce((s, x) => s + (x - mean) ** 2, 0) / values.length;
  const std = Math.sqrt(v) || 1;
  return { mean, std };
}

export function detectAnomalies(logs: CloudLog[]): DetectedAnomaly[] {
  const latencies = logs.map((l) => l.latencyMs);
  const { mean, std } = meanStd(latencies);
  const actionCounts = new Map<string, number>();
  for (const l of logs) {
    const k = `${l.service}:${l.action}`;
    actionCounts.set(k, (actionCounts.get(k) ?? 0) + 1);
  }

  const out: DetectedAnomaly[] = [];

  for (const log of logs) {
    const reasons: string[] = [];
    let score = 0;

    const z = (log.latencyMs - mean) / std;
    if (z > 2.5) {
      reasons.push(`Latency spike (z≈${z.toFixed(1)} vs baseline)`);
      score += Math.min(40, 10 + z * 8);
    }

    if (log.severity === "CRITICAL") {
      reasons.push("CRITICAL severity event");
      score += 25;
    }

    if (log.status === "failure" && log.severity === "ERROR") {
      reasons.push("Failed operation with ERROR severity");
      score += 20;
    }

    const key = `${log.service}:${log.action}`;
    const cnt = actionCounts.get(key) ?? 0;
    if (cnt <= 2 && logs.length > 30) {
      reasons.push(`Rare action pattern (${key} appears ${cnt}x)`);
      score += 15;
    }

    if (log.resource.includes("HIGH-RISK") || log.actor.includes("suspicious")) {
      reasons.push("Policy / identity risk signal in resource or actor");
      score += 35;
    }

    if (score >= 35) {
      out.push({
        logId: log.id,
        score: Math.min(100, Math.round(score)),
        reasons,
        summary: reasons.slice(0, 2).join(" · "),
        log,
      });
    }
  }

  return out.sort((a, b) => b.score - a.score);
}
