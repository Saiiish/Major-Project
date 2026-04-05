"use client";

import { motion, AnimatePresence } from "framer-motion";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Pie,
  PieChart,
  Cell,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Legend,
} from "recharts";
import {
  Activity,
  AlertTriangle,
  Cloud,
  LayoutDashboard,
  LogIn,
  Network,
  Radar,
  Sparkles,
} from "lucide-react";
import { useMemo, useState } from "react";
import {
  aggregateByService,
  aggregateSeverity,
  getAllLogs,
  getLogsFor,
  timeSeriesRequests,
  type CloudLog,
} from "@/data/mockCloudLogs";
import type { CloudProvider } from "@/types/cloud";
import { CLOUD_LABELS } from "@/types/cloud";

type Tab = "overview" | "anomalies" | "graph";

const COLORS = ["#38bdf8", "#a78bfa", "#34d399", "#fb923c", "#f472b6", "#fbbf24"];

const providerAccent: Record<CloudProvider, string> = {
  aws: "#ff9900",
  gcp: "#4285f4",
  azure: "#0078d4",
};

interface AnalyzeResponse {
  cloud: CloudProvider;
  label: string;
  totalLogs: number;
  anomalyCount: number;
  geminiConfigured: boolean;
  explainEngine?: "ollama" | "gemini" | "local";
  explainProviderMode?: string;
  mlModelId?: string;
  ollamaBaseUrl?: string;
  ollamaModel?: string;
  ollamaError?: string | null;
  graph?: {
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
  };
  anomalies: {
    logId: string;
    score: number;
    reasons: string[];
    summary: string;
    log: CloudLog;
    mlRiskProbability?: number;
    gnnRiskScore?: number;
    explainSource?: string;
    aiExplanation: string | null;
  }[];
}

export function Dashboard() {
  const [tab, setTab] = useState<Tab>("overview");
  const [ssoModalOpen, setSsoModalOpen] = useState(false);
  const [ssoLoggedIn, setSsoLoggedIn] = useState(false);
  const [filter, setFilter] = useState<CloudProvider | "all">("all");
  const [anomalyCloud, setAnomalyCloud] = useState<CloudProvider>("aws");
  const [loading, setLoading] = useState(false);
  const [analyzeResult, setAnalyzeResult] = useState<AnalyzeResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const logs = useMemo(() => {
    if (filter === "all") return getAllLogs();
    return getLogsFor(filter);
  }, [filter]);

  const byService = useMemo(() => aggregateByService(logs), [logs]);
  const bySeverity = useMemo(() => aggregateSeverity(logs), [logs]);
  const series = useMemo(() => timeSeriesRequests(logs, 8), [logs]);

  const runAnalyze = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cloud: anomalyCloud }),
      });
      const raw = await res.text();
      const trimmed = raw.trimStart();
      if (!trimmed) {
        setError(
          `Empty response from server (HTTP ${res.status}). Ensure "npm run dev" is running and try again.`
        );
        return;
      }
      const looksJson =
        trimmed.startsWith("{") ||
        trimmed.startsWith("[") ||
        (res.headers.get("content-type") || "").includes("application/json");

      if (!looksJson || trimmed.startsWith("<")) {
        setError(
          `Server returned HTML (HTTP ${res.status}), not JSON. Run the app with "npm run dev" or "npm run start" from the project folder so API routes work. If you opened the site from a static file preview or a different port, use http://localhost:3000 instead.`
        );
        return;
      }

      let data: AnalyzeResponse & { error?: string };
      try {
        data = JSON.parse(raw) as AnalyzeResponse & { error?: string };
      } catch {
        setError(`Invalid JSON from server (HTTP ${res.status}). First characters: ${raw.slice(0, 160)}…`);
        return;
      }

      if (!res.ok) throw new Error(data.error || "Analysis failed");
      setAnalyzeResult(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Request failed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-hidden text-zinc-100">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_120%_80%_at_50%_-20%,rgba(56,189,248,0.25),transparent),radial-gradient(ellipse_80%_50%_at_100%_50%,rgba(167,139,250,0.15),transparent),radial-gradient(ellipse_60%_40%_at_0%_80%,rgba(52,211,153,0.12),transparent)]" />
      <div className="pointer-events-none absolute inset-0 bg-[url('data:image/svg+xml,%3Csvg viewBox=%220 0 256 256%22 xmlns=%22http://www.w3.org/2000/svg%22%3E%3Cfilter id=%22n%22%3E%3CfeTurbulence type=%22fractalNoise%22 baseFrequency=%220.8%22 numOctaves=%224%22 stitchTiles=%22stitch%22/%3E%3C/filter%3E%3Crect width=%22100%25%22 height=%22100%25%22 filter=%22url(%23n)%22 opacity=%220.04%22/%3E%3C/svg%3E')]" />

      <header className="relative z-10 border-b border-white/10 bg-white/5 backdrop-blur-xl">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-4 sm:px-6">
          <div className="flex items-center gap-3">
            <motion.div
              className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400/30 to-violet-500/30 ring-1 ring-white/20"
              animate={{ rotate: [0, 2, -2, 0] }}
              transition={{ duration: 6, repeat: Infinity }}
            >
              <Radar className="h-6 w-6 text-sky-300" />
            </motion.div>
            <div>
              <h1 className="text-lg font-semibold tracking-tight sm:text-xl">Cloud Guardian</h1>
              <p className="text-xs text-zinc-400">
                Multi-cloud observability · ML · GNN-style graph · Neo4j
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {(["all", "aws", "gcp", "azure"] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-all sm:text-sm ${
                  filter === k
                    ? "bg-white/15 text-white ring-1 ring-white/25"
                    : "bg-white/5 text-zinc-400 hover:bg-white/10"
                }`}
              >
                {k === "all" ? "All clouds" : k.toUpperCase()}
              </button>
            ))}
            <motion.button
              type="button"
              onClick={() => setSsoModalOpen(true)}
              className="ml-1 flex items-center gap-2 rounded-full bg-gradient-to-r from-emerald-500/30 to-cyan-500/30 px-4 py-2 text-sm font-medium ring-1 ring-emerald-400/30 hover:from-emerald-500/40 hover:to-cyan-500/40"
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.98 }}
            >
              <LogIn className="h-4 w-4" />
              {ssoLoggedIn ? "SSO: demo@university.edu" : "Sign in (SSO mock)"}
            </motion.button>
          </div>
        </div>

        <nav className="mx-auto flex max-w-7xl gap-1 border-t border-white/5 px-4 sm:px-6">
          {(
            [
              { id: "overview" as const, label: "Dashboard", icon: LayoutDashboard },
              { id: "anomalies" as const, label: "Anomaly detection", icon: AlertTriangle },
              { id: "graph" as const, label: "Graph & Neo4j", icon: Network },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`relative flex items-center gap-2 px-4 py-3 text-sm font-medium transition-colors ${
                tab === item.id ? "text-white" : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              <item.icon className="h-4 w-4" />
              {item.label}
              {tab === item.id && (
                <motion.span
                  layoutId="tabline"
                  className="absolute bottom-0 left-2 right-2 h-0.5 rounded-full bg-gradient-to-r from-sky-400 to-violet-400"
                />
              )}
            </button>
          ))}
        </nav>
      </header>

      <main className="relative z-10 mx-auto max-w-7xl px-4 py-8 sm:px-6">
        <AnimatePresence mode="wait">
          {tab === "overview" && (
            <motion.div
              key="overview"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.25 }}
              className="space-y-8"
            >
              <div className="grid gap-4 sm:grid-cols-3">
                <StatCard
                  title="Events (window)"
                  value={logs.length.toLocaleString()}
                  sub="Mock ingestion · last 14 days"
                  icon={<Activity className="h-5 w-5 text-sky-300" />}
                />
                <StatCard
                  title="Providers"
                  value="3"
                  sub="AWS · GCP · Azure"
                  icon={<Cloud className="h-5 w-5 text-violet-300" />}
                />
                <StatCard
                  title="Anomalies (last run)"
                  value={analyzeResult ? String(analyzeResult.anomalyCount) : "—"}
                  sub={analyzeResult ? `${CLOUD_LABELS[analyzeResult.cloud]}` : "Run detection in tab"}
                  icon={<Sparkles className="h-5 w-5 text-amber-300" />}
                />
              </div>

              <div className="grid gap-6 lg:grid-cols-3">
                <GlassPanel className="lg:col-span-2" title="Request volume (bucketed)">
                  <div className="h-64 w-full min-w-0 min-h-[240px] pt-2">
                    <ResponsiveContainer width="100%" height="100%">
                      <AreaChart data={series}>
                        <defs>
                          <linearGradient id="g1" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#38bdf8" stopOpacity={0.5} />
                            <stop offset="100%" stopColor="#38bdf8" stopOpacity={0} />
                          </linearGradient>
                        </defs>
                        <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
                        <XAxis dataKey="ts" tick={{ fill: "#a1a1aa", fontSize: 11 }} />
                        <YAxis tick={{ fill: "#a1a1aa", fontSize: 11 }} />
                        <Tooltip
                          contentStyle={{
                            background: "rgba(15,23,42,0.92)",
                            border: "1px solid rgba(255,255,255,0.1)",
                            borderRadius: 12,
                          }}
                        />
                        <Area
                          type="monotone"
                          dataKey="count"
                          stroke="#38bdf8"
                          fill="url(#g1)"
                          strokeWidth={2}
                        />
                      </AreaChart>
                    </ResponsiveContainer>
                  </div>
                </GlassPanel>

                <GlassPanel title="Severity mix">
                  <div className="h-64 w-full min-w-0 min-h-[240px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={bySeverity}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={48}
                          outerRadius={72}
                          paddingAngle={3}
                        >
                          {bySeverity.map((_, i) => (
                            <Cell key={i} fill={COLORS[i % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            background: "rgba(15,23,42,0.92)",
                            border: "1px solid rgba(255,255,255,0.1)",
                            borderRadius: 12,
                          }}
                        />
                        <Legend />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </GlassPanel>
              </div>

              <GlassPanel title="Top services (log volume)">
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="h-56 w-full min-w-0 min-h-[220px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie
                          data={byService.slice(0, 8)}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          outerRadius={78}
                          label
                        >
                          {byService.map((_, i) => (
                            <Cell key={i} fill={COLORS[i % COLORS.length]} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            background: "rgba(15,23,42,0.92)",
                            border: "1px solid rgba(255,255,255,0.1)",
                            borderRadius: 12,
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <ul className="flex flex-col justify-center gap-2 text-sm">
                    {byService.slice(0, 8).map((s, i) => (
                      <motion.li
                        key={s.name}
                        initial={{ opacity: 0, x: -8 }}
                        animate={{ opacity: 1, x: 0 }}
                        transition={{ delay: i * 0.04 }}
                        className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 ring-1 ring-white/10"
                      >
                        <span className="truncate font-medium text-zinc-200">{s.name}</span>
                        <span className="tabular-nums text-zinc-400">{s.value}</span>
                      </motion.li>
                    ))}
                  </ul>
                </div>
              </GlassPanel>

              {analyzeResult && analyzeResult.anomalies.length > 0 && (
                <GlassPanel title="Flagged anomalies (from last scan)">
                  <ul className="space-y-3">
                    {analyzeResult.anomalies.slice(0, 6).map((a, i) => (
                      <motion.li
                        key={a.logId}
                        initial={{ opacity: 0, y: 6 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: i * 0.05 }}
                        className="rounded-xl border border-amber-500/20 bg-amber-500/5 p-4"
                      >
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span
                            className="rounded-md px-2 py-0.5 text-xs font-semibold uppercase"
                            style={{
                              background: `${providerAccent[analyzeResult.cloud]}22`,
                              color: providerAccent[analyzeResult.cloud],
                            }}
                          >
                            {analyzeResult.cloud}
                          </span>
                          <span className="text-zinc-300">{a.log.service}</span>
                          <span className="text-zinc-500">·</span>
                          <span className="font-mono text-xs text-zinc-400">{a.log.action}</span>
                          <span className="ml-auto rounded-full bg-white/10 px-2 py-0.5 text-xs">
                            score {a.score}
                          </span>
                        </div>
                        <p className="mt-2 text-sm text-zinc-400">{a.summary}</p>
                      </motion.li>
                    ))}
                  </ul>
                </GlassPanel>
              )}
            </motion.div>
          )}

          {tab === "anomalies" && (
            <motion.div
              key="anomalies"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="space-y-6"
            >
              <GlassPanel title="Run detector + AI explanation">
                <p className="mb-4 text-sm text-zinc-400">
                  Pick a cloud. The backend uses <strong className="text-zinc-300">rules + logistic regression</strong>{" "}
                  (ML on audit features; weights in <code className="text-zinc-500">src/data/lr_weights.json</code>
                  ), then explains each finding with a <strong className="text-zinc-300">local Ollama LLM</strong> when
                  running (<code className="text-zinc-500">EXPLAIN_PROVIDER</code>), or Gemini if you configure a key,
                  or deterministic local text if neither is available.
                </p>
                <div className="flex flex-wrap items-end gap-4">
                  <div>
                    <label className="mb-1 block text-xs font-medium uppercase tracking-wide text-zinc-500">
                      Platform
                    </label>
                    <select
                      value={anomalyCloud}
                      onChange={(e) => setAnomalyCloud(e.target.value as CloudProvider)}
                      className="rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm outline-none ring-0 focus:border-sky-400/50"
                    >
                      {(["aws", "gcp", "azure"] as const).map((c) => (
                        <option key={c} value={c}>
                          {CLOUD_LABELS[c]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <motion.button
                    type="button"
                    onClick={runAnalyze}
                    disabled={loading}
                    className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500/80 to-violet-600/80 px-6 py-2.5 text-sm font-semibold text-white shadow-lg shadow-sky-500/20 disabled:opacity-50"
                    whileHover={{ scale: loading ? 1 : 1.02 }}
                    whileTap={{ scale: loading ? 1 : 0.98 }}
                  >
                    {loading ? "Running…" : "Run anomaly scan"}
                  </motion.button>
                </div>
                {error && (
                  <p className="mt-4 text-sm text-red-400" role="alert">
                    {error}
                  </p>
                )}
              </GlassPanel>

              {analyzeResult && (
                <GlassPanel title={`Results · ${analyzeResult.label}`}>
                  <p className="mb-4 text-sm text-zinc-400">
                    {analyzeResult.totalLogs} logs analyzed ·{" "}
                    <span className="text-amber-300">{analyzeResult.anomalyCount} anomalies</span>
                    {analyzeResult.mlModelId ? (
                      <span className="text-cyan-400"> · ML: {analyzeResult.mlModelId}</span>
                    ) : null}
                    {analyzeResult.explainEngine === "ollama" ? (
                      <span className="text-emerald-400"> · Explanations: local LLM (Ollama)</span>
                    ) : analyzeResult.explainEngine === "gemini" ? (
                      <span className="text-emerald-400"> · Explanations: Gemini API</span>
                    ) : (
                      <span className="text-zinc-500"> · Explanations: local ML + templates</span>
                    )}
                  </p>
                  <ul className="space-y-4">
                    {analyzeResult.anomalies.map((a, i) => (
                      <motion.li
                        key={a.logId}
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: i * 0.06 }}
                        className="rounded-2xl border border-white/10 bg-white/5 p-5 backdrop-blur-md"
                      >
                        <div className="flex flex-wrap gap-2 text-xs">
                          <span className="rounded-lg bg-black/30 px-2 py-1 font-mono text-zinc-300">
                            {new Date(a.log.ts).toLocaleString()}
                          </span>
                          <span className="rounded-lg bg-violet-500/20 px-2 py-1 text-violet-200">
                            {a.log.service}
                          </span>
                          <span className="rounded-lg bg-sky-500/20 px-2 py-1 text-sky-200">
                            {a.log.action}
                          </span>
                          <span className="ml-auto rounded-lg bg-amber-500/20 px-2 py-1 font-semibold text-amber-200">
                            score {a.score}
                          </span>
                          {typeof a.mlRiskProbability === "number" ? (
                            <span className="rounded-lg bg-cyan-500/20 px-2 py-1 font-semibold text-cyan-200">
                              ML p≈{(a.mlRiskProbability * 100).toFixed(1)}%
                            </span>
                          ) : null}
                          {typeof a.gnnRiskScore === "number" ? (
                            <span className="rounded-lg bg-fuchsia-500/20 px-2 py-1 font-semibold text-fuchsia-200">
                              GNN {a.gnnRiskScore}%
                            </span>
                          ) : null}
                        </div>
                        <p className="mt-3 text-sm text-zinc-300">{a.reasons.join(" · ")}</p>
                        <div className="mt-4 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-4">
                          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-300/90">
                            AI guidance
                            {a.explainSource ? (
                              <span className="ml-2 font-normal normal-case text-zinc-500">
                                ({a.explainSource})
                              </span>
                            ) : null}
                          </p>
                          <p className="mt-2 text-sm leading-relaxed text-zinc-200">
                            {a.aiExplanation || "No explanation returned."}
                          </p>
                        </div>
                      </motion.li>
                    ))}
                  </ul>
                </GlassPanel>
              )}
            </motion.div>
          )}

          {tab === "graph" && (
            <motion.div
              key="graph"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              className="space-y-6"
            >
              <GlassPanel title="Entity graph & GNN-style reasoning">
                <p className="mb-4 text-sm text-zinc-400">
                  Each scan builds an <strong className="text-zinc-300">actor–service–resource</strong> graph from
                  mock logs, runs <strong className="text-zinc-300">two layers of mean aggregation + ReLU</strong>{" "}
                  (a lightweight GCN-style prototype in TypeScript), and attaches a{" "}
                  <strong className="text-zinc-300">GNN risk %</strong> per anomaly by pooling the involved entities.
                  Results appear after you run <strong className="text-zinc-300">Anomaly detection</strong>.
                </p>
                {!analyzeResult?.graph ? (
                  <p className="text-sm text-amber-300/90">
                    No graph payload yet — open the Anomaly tab, pick a cloud, and run a scan.
                  </p>
                ) : (
                  <ul className="space-y-2 text-sm text-zinc-300">
                    <li>
                      <span className="text-zinc-500">Entity nodes: </span>
                      {analyzeResult.graph.entityNodes}
                    </li>
                    <li>
                      <span className="text-zinc-500">Undirected edges (co-occurrence): </span>
                      {analyzeResult.graph.entityEdges}
                    </li>
                    <li>
                      <span className="text-zinc-500">Message-passing layers: </span>
                      {analyzeResult.graph.gnnLayers}
                    </li>
                  </ul>
                )}
              </GlassPanel>

              <GlassPanel title="Neo4j sync & query optimization">
                <p className="mb-4 text-sm text-zinc-400">
                  When <code className="text-zinc-500">NEO4J_URI</code> and{" "}
                  <code className="text-zinc-500">NEO4J_PASSWORD</code> are set, the API batch-loads the same audit view
                  into Neo4j using a single parameterized <code className="text-zinc-500">UNWIND</code> (fewer round-trips
                  than per-row queries) and ensures secondary indexes on merge keys for faster MERGE and traversals.
                </p>
                {!analyzeResult?.graph ? (
                  <p className="text-sm text-zinc-500">Run a scan to see Neo4j status from the last request.</p>
                ) : (
                  <div className="space-y-4 text-sm">
                    <p>
                      <span className="text-zinc-500">Neo4j: </span>
                      {!analyzeResult.graph.neo4j.enabled ? (
                        <span className="text-zinc-400">disabled (env not set)</span>
                      ) : analyzeResult.graph.neo4j.synced ? (
                        <span className="text-emerald-400">synced</span>
                      ) : (
                        <span className="text-amber-300">not synced — {analyzeResult.graph.neo4j.message}</span>
                      )}
                    </p>
                    {analyzeResult.graph.neo4j.message && analyzeResult.graph.neo4j.synced ? (
                      <p className="text-zinc-400">{analyzeResult.graph.neo4j.message}</p>
                    ) : null}
                    {analyzeResult.graph.neo4j.indexStatementsApplied &&
                    analyzeResult.graph.neo4j.indexStatementsApplied.length > 0 ? (
                      <div>
                        <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                          Indexes applied (optimization)
                        </p>
                        <ul className="list-inside list-disc font-mono text-xs text-zinc-500">
                          {analyzeResult.graph.neo4j.indexStatementsApplied.map((s) => (
                            <li key={s}>{s}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    <div>
                      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-zinc-500">
                        Optimization notes (for report / viva)
                      </p>
                      <ul className="list-inside list-disc space-y-1 text-zinc-400">
                        {analyzeResult.graph.neo4j.optimizationNotes.map((n) => (
                          <li key={n}>{n}</li>
                        ))}
                      </ul>
                    </div>
                  </div>
                )}
              </GlassPanel>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      <AnimatePresence>
        {ssoModalOpen && (
          <motion.div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setSsoModalOpen(false)}
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-3xl border border-white/15 bg-zinc-900/90 p-8 shadow-2xl ring-1 ring-white/10 backdrop-blur-xl"
            >
              <h3 className="text-lg font-semibold">Single sign-on (prototype)</h3>
              <p className="mt-2 text-sm text-zinc-400">
                In production this would be OIDC/SAML with your IdP. Here we simulate a successful
                login so you can narrate SSO in your demo.
              </p>
              <button
                type="button"
                className="mt-6 w-full rounded-xl bg-white py-3 text-sm font-semibold text-zinc-900"
                onClick={() => {
                  setSsoLoggedIn(true);
                  setSsoModalOpen(false);
                }}
              >
                Continue as demo@university.edu
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function GlassPanel({
  title,
  children,
  className = "",
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={`rounded-3xl border border-white/10 bg-white/5 p-6 shadow-xl shadow-black/20 backdrop-blur-xl ring-1 ring-white/10 ${className}`}
    >
      <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-zinc-400">{title}</h2>
      {children}
    </motion.section>
  );
}

function StatCard({
  title,
  value,
  sub,
  icon,
}: {
  title: string;
  value: string;
  sub: string;
  icon: React.ReactNode;
}) {
  return (
    <motion.div
      whileHover={{ y: -2 }}
      className="rounded-3xl border border-white/10 bg-gradient-to-br from-white/10 to-white/5 p-5 backdrop-blur-xl ring-1 ring-white/10"
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{title}</p>
          <p className="mt-2 text-3xl font-semibold tabular-nums tracking-tight">{value}</p>
          <p className="mt-1 text-xs text-zinc-500">{sub}</p>
        </div>
        <div className="rounded-2xl bg-white/10 p-2 ring-1 ring-white/10">{icon}</div>
      </div>
    </motion.div>
  );
}
