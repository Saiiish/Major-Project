/** Entity graph built from audit logs (actors, services, resources). */

export type EntityKind = "actor" | "service" | "resource";

export interface GraphEntity {
  id: string;
  kind: EntityKind;
  /** 8-dim interpretable features (normalized). */
  features: number[];
}

export interface EntityGraph {
  entities: GraphEntity[];
  /** Undirected adjacency by entity index. */
  adj: number[][];
  /** Map canonical id → row index in entities/adj. */
  idToIndex: Map<string, number>;
}
