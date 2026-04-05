import type { EntityGraph } from "@/lib/graph/types";

const F = 8;

function relu(x: number): number {
  return Math.max(0, x);
}

/** Fixed 8×16 weight (layer 1): concat(self, neighbor_mean) → hidden. Prototype “learned” weights for demo. */
const W1: number[][] = [
  [0.35, 0.12, -0.08, 0.22, 0.18, -0.14, 0.09, 0.11, 0.28, 0.05, -0.06, 0.19, 0.07, -0.1, 0.13, 0.04],
  [-0.05, 0.31, 0.14, -0.09, 0.22, 0.17, -0.12, 0.08, 0.06, 0.29, 0.11, -0.07, 0.15, 0.1, -0.04, 0.12],
  [0.18, -0.07, 0.26, 0.13, -0.11, 0.24, 0.09, -0.06, 0.21, 0.08, 0.27, -0.05, 0.1, 0.14, -0.09, 0.06],
  [0.12, 0.19, 0.07, -0.15, 0.31, 0.06, 0.18, -0.08, -0.04, 0.22, 0.1, 0.25, -0.07, 0.09, 0.16, -0.11],
  [0.08, -0.12, 0.21, 0.29, -0.06, 0.14, 0.11, 0.19, -0.09, 0.07, 0.23, 0.1, -0.13, 0.28, 0.05, -0.08],
  [-0.11, 0.24, -0.05, 0.17, 0.09, 0.31, -0.07, 0.14, 0.12, -0.08, 0.06, 0.27, 0.19, -0.04, 0.1, 0.15],
  [0.22, 0.08, -0.13, 0.26, 0.07, -0.09, 0.3, 0.11, -0.06, 0.18, 0.14, -0.1, 0.25, 0.06, -0.07, 0.12],
  [0.1, 0.27, 0.16, -0.04, -0.12, 0.2, 0.08, 0.29, 0.13, -0.09, 0.07, 0.11, -0.15, 0.24, 0.18, -0.06],
];

/** 1×8 readout: risk direction in embedding space */
const wRisk = [0.45, 0.52, 0.38, 0.61, 0.55, 0.48, 0.41, 0.59];

function matvec16(row: number[], vec16: number[]): number {
  let s = 0;
  for (let j = 0; j < 16; j++) s += (row[j] ?? 0) * (vec16[j] ?? 0);
  return s;
}

function neighborMean(adj: number[][], H: number[][], v: number): number[] {
  const nb = adj[v] ?? [];
  if (nb.length === 0) return Array(F).fill(0);
  const acc = Array(F).fill(0);
  for (const u of nb) {
    for (let k = 0; k < F; k++) acc[k] += H[u]![k] ?? 0;
  }
  const d = nb.length;
  return acc.map((x) => x / d);
}

/**
 * Two rounds of mean aggregation + linear + ReLU (GCN-style message passing prototype).
 * Returns a scalar risk score per node in [0, 1] after sigmoid.
 */
export function runSimpleGnn(graph: EntityGraph): { nodeRisk: number[]; layers: number } {
  const { entities, adj } = graph;
  const n = entities.length;
  if (n === 0) return { nodeRisk: [], layers: 2 };

  let H: number[][] = entities.map((e) => [...e.features]);

  for (let layer = 0; layer < 2; layer++) {
    const Hnext: number[][] = [];
    for (let v = 0; v < n; v++) {
      const nm = neighborMean(adj, H, v);
      const concat16: number[] = [];
      for (let k = 0; k < F; k++) concat16.push(H[v]![k] ?? 0);
      for (let k = 0; k < F; k++) concat16.push(nm[k] ?? 0);
      const out: number[] = [];
      for (let i = 0; i < F; i++) {
        out.push(relu(matvec16(W1[i]!, concat16) + 0.02));
      }
      Hnext.push(out);
    }
    H = Hnext;
  }

  const nodeRisk = H.map((row) => {
    let z = 0;
    for (let k = 0; k < F; k++) z += (wRisk[k] ?? 0) * (row[k] ?? 0);
    return 1 / (1 + Math.exp(-z));
  });

  return { nodeRisk, layers: 2 };
}

export function gnnRiskForLog(
  log: { actor: string; service: string; resource: string },
  graph: EntityGraph,
  nodeRisk: number[]
): number {
  const keys = [
    `actor:${log.actor.slice(0, 400)}`,
    `service:${log.service.slice(0, 400)}`,
    `resource:${log.resource.slice(0, 400)}`,
  ];
  const vals: number[] = [];
  for (const k of keys) {
    const i = graph.idToIndex.get(k);
    if (i !== undefined && nodeRisk[i] !== undefined) vals.push(nodeRisk[i]!);
  }
  if (vals.length === 0) return 0;
  const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
  return Math.round(avg * 1000) / 10;
}
