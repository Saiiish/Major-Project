import type { CloudLog } from "@/data/mockCloudLogs";
import type { CloudProvider } from "@/types/cloud";
import { syncAuditGraphToNeo4j } from "@/lib/neo4j/syncAuditGraph";
import { buildEntityGraphFromLogs } from "@/lib/graph/buildEntityGraph";
import { gnnRiskForLog, runSimpleGnn } from "@/lib/graph/simpleGnn";

export interface GraphApiPayload {
  entityNodes: number;
  entityEdges: number;
  gnnLayers: number;
  neo4j: {
    enabled: boolean;
    synced: boolean;
    message?: string;
    nodeCountWritten?: number;
    relCountWritten?: number;
    indexStatementsApplied?: string[];
    optimizationNotes: string[];
  };
}

/**
 * Runs 2-layer message-passing on the entity graph, optional Neo4j sync, and attaches gnnRiskScore per row.
 */
export async function attachGraphPipeline<T extends { logId: string; log: CloudLog }>(
  logs: CloudLog[],
  cloud: CloudProvider,
  merged: T[]
): Promise<{ anomalies: (T & { gnnRiskScore: number })[]; graph: GraphApiPayload }> {
  const entityGraph = buildEntityGraphFromLogs(logs);
  const { nodeRisk, layers: gnnLayers } = runSimpleGnn(entityGraph);

  let edgeSum = 0;
  for (const nb of entityGraph.adj) edgeSum += nb.length;
  const entityEdges = Math.floor(edgeSum / 2);

  const neoResult = await syncAuditGraphToNeo4j(logs, cloud);

  const anomalies = merged.map((a) => ({
    ...a,
    gnnRiskScore: gnnRiskForLog(a.log, entityGraph, nodeRisk),
  }));

  const graph: GraphApiPayload = {
    entityNodes: entityGraph.entities.length,
    entityEdges,
    gnnLayers,
    neo4j: {
      enabled: neoResult.enabled,
      synced: neoResult.synced,
      message: neoResult.message,
      nodeCountWritten: neoResult.nodeCountWritten,
      relCountWritten: neoResult.relCountWritten,
      indexStatementsApplied: neoResult.indexStatementsApplied,
      optimizationNotes: neoResult.optimizationNotes,
    },
  };

  return { anomalies, graph };
}
