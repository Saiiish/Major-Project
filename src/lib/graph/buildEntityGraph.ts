import type { CloudLog } from "@/data/mockCloudLogs";
import type { EntityGraph, EntityKind, GraphEntity } from "@/lib/graph/types";

const F = 8;

function severityNum(s: CloudLog["severity"]): number {
  switch (s) {
    case "CRITICAL":
      return 3;
    case "ERROR":
      return 2;
    case "WARN":
      return 1;
    default:
      return 0;
  }
}

function entityId(kind: EntityKind, raw: string): string {
  const safe = raw.slice(0, 400);
  return `${kind}:${safe}`;
}

type Agg = {
  kind: EntityKind;
  count: number;
  sevSum: number;
  failCount: number;
  latSum: number;
  riskHits: number;
};

/**
 * Builds a heterogeneous graph: actors, services, resources as nodes;
 * edges connect entities that co-occur in the same log (triangle per event).
 */
export function buildEntityGraphFromLogs(logs: CloudLog[]): EntityGraph {
  const aggs = new Map<string, Agg>();
  const edges = new Set<string>();

  const touch = (id: string, kind: EntityKind, log: CloudLog) => {
    let a = aggs.get(id);
    if (!a) {
      a = { kind, count: 0, sevSum: 0, failCount: 0, latSum: 0, riskHits: 0 };
      aggs.set(id, a);
    }
    a.count += 1;
    a.sevSum += severityNum(log.severity);
    if (log.status === "failure") a.failCount += 1;
    a.latSum += log.latencyMs;
    if (log.resource.includes("HIGH-RISK") || log.actor.toLowerCase().includes("suspicious")) {
      a.riskHits += 1;
    }
  };

  const addEdge = (a: string, b: string) => {
    if (a === b) return;
    const k = a < b ? `${a}||${b}` : `${b}||${a}`;
    edges.add(k);
  };

  for (const log of logs) {
    const idA = entityId("actor", log.actor);
    const idS = entityId("service", log.service);
    const idR = entityId("resource", log.resource);
    touch(idA, "actor", log);
    touch(idS, "service", log);
    touch(idR, "resource", log);
    addEdge(idA, idS);
    addEdge(idS, idR);
    addEdge(idA, idR);
  }

  const maxCount = Math.max(1, ...[...aggs.values()].map((x) => x.count));
  const maxLat = Math.max(1, ...[...aggs.values()].map((x) => x.latSum / Math.max(1, x.count)));

  const entities: GraphEntity[] = [];
  const idToIndex = new Map<string, number>();

  for (const [id, a] of aggs) {
    const idx = entities.length;
    idToIndex.set(id, idx);
    const failRate = a.failCount / Math.max(1, a.count);
    const meanLat = a.latSum / Math.max(1, a.count);
    const meanSev = a.sevSum / Math.max(1, a.count);
    const riskRate = a.riskHits / Math.max(1, a.count);

    const typeActor = a.kind === "actor" ? 1 : 0;
    const typeSvc = a.kind === "service" ? 1 : 0;
    const typeRes = a.kind === "resource" ? 1 : 0;

    const features: number[] = [
      typeActor,
      typeSvc,
      typeRes,
      a.count / maxCount,
      meanSev / 3,
      failRate,
      Math.min(meanLat / maxLat, 1),
      riskRate,
    ];
    while (features.length < F) features.push(0);
    entities.push({ id, kind: a.kind, features: features.slice(0, F) });
  }

  const n = entities.length;
  const adj: number[][] = Array.from({ length: n }, () => []);

  for (const key of edges) {
    const [u, v] = key.split("||");
    const iu = idToIndex.get(u);
    const iv = idToIndex.get(v);
    if (iu === undefined || iv === undefined) continue;
    adj[iu]!.push(iv);
    adj[iv]!.push(iu);
  }

  return { entities, adj, idToIndex };
}
