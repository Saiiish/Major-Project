import type { CloudProvider } from "@/types/cloud";

export type LogSeverity = "INFO" | "WARN" | "ERROR" | "CRITICAL";

export interface CloudLog {
  id: string;
  ts: string;
  provider: CloudProvider;
  service: string;
  action: string;
  resource: string;
  region: string;
  severity: LogSeverity;
  latencyMs: number;
  status: "success" | "failure";
  actor: string;
  ipPrefix: string;
  bytesTransferred: number;
}

function mulberry32(seed: number) {
  return function () {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const awsServices = [
  "ec2",
  "s3",
  "lambda",
  "iam",
  "cloudtrail",
  "kms",
  "rds",
  "eks",
];
const gcpServices = [
  "compute",
  "storage",
  "bigquery",
  "iam",
  "cloudfunctions",
  "logging",
  "gke",
  "secretmanager",
];
const azureServices = [
  "Microsoft.Compute",
  "Microsoft.Storage",
  "Microsoft.Network",
  "Microsoft.Authorization",
  "Microsoft.KeyVault",
  "Microsoft.Sql",
  "Microsoft.OperationalInsights",
];

const awsActions: Record<string, string[]> = {
  ec2: ["RunInstances", "TerminateInstances", "DescribeInstances", "ModifySecurityGroup"],
  s3: ["GetObject", "PutObject", "DeleteBucket", "ListBucket"],
  lambda: ["InvokeFunction", "UpdateFunctionCode", "CreateFunction"],
  iam: ["CreateUser", "AttachUserPolicy", "GetUser", "ListUsers"],
  cloudtrail: ["LookupEvents", "StartLogging"],
  kms: ["Decrypt", "Encrypt", "DescribeKey"],
  rds: ["CreateDBInstance", "DeleteDBInstance", "ModifyDBInstance"],
  eks: ["CreateCluster", "DescribeCluster"],
};

const gcpActions: Record<string, string[]> = {
  compute: ["instances.insert", "instances.delete", "firewalls.patch"],
  storage: ["storage.objects.create", "storage.objects.get", "storage.buckets.delete"],
  bigquery: ["jobs.insert", "datasets.delete", "tables.update"],
  iam: ["SetIamPolicy", "serviceAccounts.create"],
  cloudfunctions: ["cloudfunctions.functions.update", "cloudfunctions.functions.invoke"],
  logging: ["logging.logEntries.write"],
  gke: ["container.clusters.create"],
  secretmanager: ["secretmanager.secrets.addVersion"],
};

const azureActions: Record<string, string[]> = {
  "Microsoft.Compute": ["virtualMachines/write", "virtualMachines/delete", "virtualMachines/start/action"],
  "Microsoft.Storage": ["storageAccounts/listKeys/action", "blobServices/containers/delete"],
  "Microsoft.Network": ["networkSecurityGroups/write"],
  "Microsoft.Authorization": ["roleAssignments/write", "roleDefinitions/delete"],
  "Microsoft.KeyVault": ["vaults/secrets/setSecret/action"],
  "Microsoft.Sql": ["servers/firewallRules/write"],
  "Microsoft.OperationalInsights": ["workspaces/write"],
};

const regions = {
  aws: ["us-east-1", "eu-west-1", "ap-south-1", "us-west-2"],
  gcp: ["us-central1", "europe-west1", "asia-south1", "us-west1"],
  azure: ["eastus", "westeurope", "southeastasia", "centralus"],
};

function buildLogs(
  provider: CloudProvider,
  seed: number,
  count: number,
  injectAnomalies: boolean
): CloudLog[] {
  const rand = mulberry32(seed);
  const services =
    provider === "aws" ? awsServices : provider === "gcp" ? gcpServices : azureServices;
  const actionMap =
    provider === "aws" ? awsActions : provider === "gcp" ? gcpActions : azureActions;
  const regList = regions[provider];
  const logs: CloudLog[] = [];
  const base = new Date("2026-03-01T00:00:00Z").getTime();

  for (let i = 0; i < count; i++) {
    const svc = services[Math.floor(rand() * services.length)];
    const actions = actionMap[svc] ?? ["unknown"];
    const action = actions[Math.floor(rand() * actions.length)] ?? actions[0];
    const region = regList[Math.floor(rand() * regList.length)] ?? regList[0];
    const hourOffset = Math.floor(rand() * 24 * 14);
    const ts = new Date(base + hourOffset * 3600_000 + i * 60_000 + Math.floor(rand() * 50_000));

    let latencyMs = 20 + Math.floor(rand() * 180);
    let severity: LogSeverity = "INFO";
    let status: "success" | "failure" = rand() > 0.04 ? "success" : "failure";
    if (status === "failure") severity = rand() > 0.5 ? "ERROR" : "WARN";

    const actor =
      provider === "aws"
        ? `arn:aws:iam::555012345678:user/${["dev-ci", "dba-team", "sec-ops", "app-svc"][Math.floor(rand() * 4)]}`
        : provider === "gcp"
          ? `serviceAccount:pipeline-${Math.floor(rand() * 5)}@proj.iam.gserviceaccount.com`
          : `user:${["alice@contoso.com", "bob@contoso.com", "spn-deploy@tenant"][Math.floor(rand() * 3)]}`;

    if (injectAnomalies && i % 47 === 0) {
      latencyMs = 1200 + Math.floor(rand() * 4000);
      severity = "CRITICAL";
    }
    if (injectAnomalies && i % 61 === 0) {
      status = "failure";
      severity = "ERROR";
    }
    if (injectAnomalies && i === 33) {
      latencyMs = 8900;
      severity = "CRITICAL";
      status = "failure";
    }

    logs.push({
      id: `${provider}-${seed}-${i}`,
      ts: ts.toISOString(),
      provider,
      service: svc,
      action,
      resource:
        provider === "aws"
          ? `arn:aws:${svc}:us-east-1:555012345678:${svc === "s3" ? "bucket/app-logs" : "resource/r-" + i}`
          : provider === "gcp"
            ? `projects/demo-proj/${svc}/global/${action.split(".")[0]}-${i}`
            : `/subscriptions/aaaa/resourceGroups/rg-prod/providers/${svc}/main-${i}`,
      region,
      severity,
      latencyMs,
      status,
      actor,
      ipPrefix: `10.${Math.floor(rand() * 200)}.${Math.floor(rand() * 200)}.x`,
      bytesTransferred: Math.floor(rand() * 2_000_000),
    });
  }

  if (injectAnomalies) {
    logs.push({
      id: `${provider}-injected-priv-esc`,
      ts: new Date(base + 3 * 24 * 3600_000).toISOString(),
      provider,
      service: provider === "aws" ? "iam" : provider === "gcp" ? "iam" : "Microsoft.Authorization",
      action:
        provider === "aws"
          ? "AttachUserPolicy"
          : provider === "gcp"
            ? "SetIamPolicy"
            : "roleAssignments/write",
      resource: "HIGH-RISK: Administrator policy attached",
      region: regList[0]!,
      severity: "CRITICAL",
      latencyMs: 45,
      status: "success",
      actor: "arn:aws:iam::555012345678:user/suspicious-temp",
      ipPrefix: "198.51.100.x",
      bytesTransferred: 1200,
    });
  }

  return logs.sort((a, b) => new Date(a.ts).getTime() - new Date(b.ts).getTime());
}

const CACHE: Record<CloudProvider, CloudLog[]> = {
  aws: buildLogs("aws", 101, 220, true),
  gcp: buildLogs("gcp", 202, 200, true),
  azure: buildLogs("azure", 303, 210, true),
};

export function getLogsFor(provider: CloudProvider): CloudLog[] {
  return CACHE[provider];
}

export function getAllLogs(): CloudLog[] {
  return [...CACHE.aws, ...CACHE.gcp, ...CACHE.azure].sort(
    (a, b) => new Date(a.ts).getTime() - new Date(b.ts).getTime()
  );
}

export function aggregateByService(logs: CloudLog[]) {
  const m = new Map<string, number>();
  for (const l of logs) {
    m.set(l.service, (m.get(l.service) ?? 0) + 1);
  }
  return [...m.entries()].map(([name, value]) => ({ name, value }));
}

export function aggregateSeverity(logs: CloudLog[]) {
  const order: LogSeverity[] = ["INFO", "WARN", "ERROR", "CRITICAL"];
  const m = new Map<LogSeverity, number>();
  for (const s of order) m.set(s, 0);
  for (const l of logs) m.set(l.severity, (m.get(l.severity) ?? 0) + 1);
  return order.map((name) => ({ name, value: m.get(name) ?? 0 }));
}

export function timeSeriesRequests(logs: CloudLog[], bucketHours = 6) {
  const byBucket = new Map<string, number>();
  for (const l of logs) {
    const d = new Date(l.ts);
    d.setMinutes(0, 0, 0);
    const h = Math.floor(d.getHours() / bucketHours) * bucketHours;
    d.setHours(h);
    const key = d.toISOString();
    byBucket.set(key, (byBucket.get(key) ?? 0) + 1);
  }
  return [...byBucket.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([ts, count]) => ({ ts: ts.slice(5, 16).replace("T", " "), count }));
}
