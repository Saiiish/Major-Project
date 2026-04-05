import type { CloudLog } from "@/data/mockCloudLogs";

export interface CorpusStats {
  meanLatency: number;
  stdLatency: number;
  actionCounts: Map<string, number>;
}

export function buildCorpusStats(logs: CloudLog[]): CorpusStats {
  const latencies = logs.map((l) => l.latencyMs);
  const n = latencies.length || 1;
  const mean = latencies.reduce((a, b) => a + b, 0) / n;
  const variance = latencies.reduce((s, x) => s + (x - mean) ** 2, 0) / n;
  const std = Math.sqrt(variance) || 1;
  const actionCounts = new Map<string, number>();
  for (const l of logs) {
    const k = `${l.service}:${l.action}`;
    actionCounts.set(k, (actionCounts.get(k) ?? 0) + 1);
  }
  return { meanLatency: mean, stdLatency: std, actionCounts };
}

/**
 * Fixed-size feature vector aligned with src/data/lr_weights.json (interpretable ML path).
 */
export function auditFeatureVector(log: CloudLog, stats: CorpusStats, corpusSize: number): number[] {
  const z = (log.latencyMs - stats.meanLatency) / stats.stdLatency;
  const zLatencyNorm = Math.min(Math.max((Math.tanh(z / 2) + 1) / 2, 0), 1);
  const criticalSeverity = log.severity === "CRITICAL" ? 1 : 0;
  const failureWithError = log.status === "failure" && log.severity === "ERROR" ? 1 : 0;
  const key = `${log.service}:${log.action}`;
  const cnt = stats.actionCounts.get(key) ?? 0;
  const rareServiceAction = corpusSize > 30 && cnt <= 2 ? 1 : 0;
  const identityOrPolicyRiskToken =
    log.resource.includes("HIGH-RISK") || log.actor.toLowerCase().includes("suspicious") ? 1 : 0;
  const logLatencyNorm = Math.min(Math.log1p(log.latencyMs) / 10, 1);

  return [
    zLatencyNorm,
    criticalSeverity,
    failureWithError,
    rareServiceAction,
    identityOrPolicyRiskToken,
    logLatencyNorm,
  ];
}

export function logisticProbability(features: number[], weights: number[], bias: number): number {
  let z = bias;
  for (let i = 0; i < features.length; i++) {
    z += (weights[i] ?? 0) * (features[i] ?? 0);
  }
  return 1 / (1 + Math.exp(-z));
}
