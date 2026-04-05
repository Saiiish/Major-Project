import type { DetectedAnomaly } from "@/lib/anomalyDetector";

/**
 * Deterministic “explanation” layer when no external LLM is available.
 * Still grounded in detector reasons + ML probability for viva narrative.
 */
export function buildLocalTemplateExplanation(
  anomaly: DetectedAnomaly,
  mlRiskProbability: number,
  cloudLabel: string
): string {
  const pct = (mlRiskProbability * 100).toFixed(1);
  const intro =
    `${cloudLabel}: rule-based anomaly score ${anomaly.score}/100. ` +
    `A logistic regression layer (six audit-derived features; see src/data/lr_weights.json) ` +
    `assigns estimated risk probability ${pct}% for this event. ` +
    `Signals: ${anomaly.reasons.join("; ")}.`;

  const tail: string[] = [];
  if (
    anomaly.log.resource.includes("HIGH-RISK") ||
    anomaly.log.actor.toLowerCase().includes("suspicious")
  ) {
    tail.push(
      "Treat as identity/policy priority: confirm the principal, review recent IAM or RBAC changes, revoke unexpected grants, and open a security ticket if unauthorized."
    );
  } else if (anomaly.reasons.some((r) => r.toLowerCase().includes("latency"))) {
    tail.push(
      "Latency-focused: check upstream dependency health, throttling, and whether this matches a known deployment; add SLO alerts if the pattern repeats."
    );
  } else if (anomaly.reasons.some((r) => r.toLowerCase().includes("rare"))) {
    tail.push(
      "Rare API pattern: map the actor to a service account or break-glass role, verify change windows, and consider alerting on repeats of this service/action pair."
    );
  } else {
    tail.push(
      "Correlate with change management and automation schedules before escalation; document benign root cause if confirmed."
    );
  }

  return `${intro} ${tail.join(" ")}`;
}
