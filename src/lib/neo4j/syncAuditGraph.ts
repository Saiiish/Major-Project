import neo4j, { type Driver, type Session } from "neo4j-driver";
import type { CloudLog } from "@/data/mockCloudLogs";
import type { CloudProvider } from "@/types/cloud";

export interface Neo4jSyncResult {
  enabled: boolean;
  synced: boolean;
  message?: string;
  /** Cypher optimization notes for viva / docs */
  optimizationNotes: string[];
  nodeCountWritten?: number;
  relCountWritten?: number;
  indexStatementsApplied?: string[];
}

function getNeo4jConfig(): { uri: string; user: string; password: string } | null {
  const uri = process.env.NEO4J_URI?.trim();
  const user = process.env.NEO4J_USER?.trim() || "neo4j";
  const password = process.env.NEO4J_PASSWORD?.trim();
  if (!uri || !password) return null;
  return { uri, user, password };
}

async function ensureIndexes(session: Session): Promise<string[]> {
  const applied: string[] = [];
  const stmts = [
    "CREATE INDEX guardian_actor_key IF NOT EXISTS FOR (a:GuardianActor) ON (a.key)",
    "CREATE INDEX guardian_service_key IF NOT EXISTS FOR (s:GuardianService) ON (s.key)",
    "CREATE INDEX guardian_resource_key IF NOT EXISTS FOR (r:GuardianResource) ON (r.key)",
    "CREATE INDEX guardian_event_id IF NOT EXISTS FOR (e:GuardianEvent) ON (e.logId)",
  ];
  for (const cypher of stmts) {
    try {
      await session.run(cypher);
      applied.push(cypher.split(" IF ")[0] ?? cypher);
    } catch (e) {
      console.warn("Neo4j index statement skipped:", cypher, e);
    }
  }
  return applied;
}

/**
 * Batch MERGE with UNWIND (fewer round-trips than per-row MERGE — query optimization).
 */
export async function syncAuditGraphToNeo4j(
  logs: CloudLog[],
  provider: CloudProvider
): Promise<Neo4jSyncResult> {
  const optimizationNotes = [
    "Batch load: single UNWIND $rows instead of one transaction per log (reduces network round-trips).",
    "Secondary indexes on GuardianActor.key, GuardianService.key, GuardianResource.key, GuardianEvent.logId speed up MERGE and neighborhood queries.",
    "Use parameters ($rows) so the query plan caches; avoid string-concatenated Cypher.",
    "In Neo4j Browser you can run PROFILE on MATCH (a:GuardianActor)-[:INVOKED]->(e:GuardianEvent) RETURN a LIMIT 25 to inspect db hits.",
  ];

  const cfg = getNeo4jConfig();
  if (!cfg) {
    return {
      enabled: false,
      synced: false,
      message: "Set NEO4J_URI and NEO4J_PASSWORD in .env.local to enable Neo4j sync.",
      optimizationNotes,
    };
  }

  let driver: Driver | null = null;
  try {
    driver = neo4j.driver(cfg.uri, neo4j.auth.basic(cfg.user, cfg.password));
    await driver.verifyConnectivity();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      enabled: true,
      synced: false,
      message: `Neo4j connection failed: ${msg}`,
      optimizationNotes,
    };
  }

  const session = driver.session();
  let nodeCountWritten = 0;
  let relCountWritten = 0;
  let indexStatementsApplied: string[] = [];

  try {
    indexStatementsApplied = await ensureIndexes(session);

    const rows = logs.map((log) => ({
      logId: log.id,
      provider,
      ts: log.ts,
      service: log.service,
      action: log.action,
      severity: log.severity,
      status: log.status,
      latencyMs: log.latencyMs,
      actor: log.actor.slice(0, 500),
      resource: log.resource.slice(0, 500),
      region: log.region,
    }));

    const res = await session.run(
      `
      UNWIND $rows AS row
      MERGE (e:GuardianEvent { logId: row.logId })
      SET e.provider = row.provider,
          e.ts = row.ts,
          e.action = row.action,
          e.severity = row.severity,
          e.status = row.status,
          e.latencyMs = row.latencyMs,
          e.region = row.region
      MERGE (a:GuardianActor { key: row.actor })
      SET a.lastProvider = row.provider
      MERGE (s:GuardianService { key: row.service })
      SET s.lastProvider = row.provider
      MERGE (r:GuardianResource { key: row.resource })
      SET r.lastProvider = row.provider
      MERGE (a)-[:INVOKED { ts: row.ts, severity: row.severity }]->(e)
      MERGE (e)-[:ON_SERVICE]->(s)
      MERGE (e)-[:ON_RESOURCE]->(r)
      RETURN count(DISTINCT e) AS events
      `,
      { rows }
    );

    const events = res.records[0]?.get("events");
    nodeCountWritten = typeof events?.toNumber === "function" ? events.toNumber() : Number(events) || rows.length;
    relCountWritten = rows.length * 4;

    return {
      enabled: true,
      synced: true,
      message: `Synced ${rows.length} events into Neo4j (${provider}).`,
      optimizationNotes,
      nodeCountWritten,
      relCountWritten,
      indexStatementsApplied,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      enabled: true,
      synced: false,
      message: `Neo4j write failed: ${msg}`,
      optimizationNotes,
      indexStatementsApplied,
    };
  } finally {
    await session.close();
    await driver.close();
  }
}
