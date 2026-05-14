import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import type {
  Application,
  DeploymentExecuteRequest,
  DeploymentManifest,
  DeploymentProcessManager,
} from "@shared/schema";
import { api, invalidateAll } from "@/lib/api";
import { Layout } from "@/components/layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Plus,
  Rocket,
} from "lucide-react";

type DeploymentFormState = {
  applicationId: string;
  applicationName: string;
  description: string;
  repository: string;
  version: string;
  ref: string;
  nodeId: string;
  envFileContents: string;
  runtime: string;
  schemaName: string;
  deployPath: string;
  installCommand: string;
  buildCommand: string;
  migrationCommand: string;
  startCommand: string;
  healthcheckUrl: string;
  processManager: DeploymentProcessManager;
  serviceName: string;
  port: string;
  envFileName: string;
  defaultRef: string;
};

const NEW_APPLICATION_VALUE = "__new__";

const DEFAULT_FORM: DeploymentFormState = {
  applicationId: "",
  applicationName: "",
  description: "",
  repository: "",
  version: "",
  ref: "",
  nodeId: "",
  envFileContents: "",
  runtime: "generic",
  schemaName: "",
  deployPath: "",
  installCommand: "",
  buildCommand: "",
  migrationCommand: "",
  startCommand: "",
  healthcheckUrl: "",
  processManager: "pm2",
  serviceName: "",
  port: "",
  envFileName: ".env",
  defaultRef: "main",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringValue(value: unknown) {
  return typeof value === "string" ? value : "";
}

function parseStoredManifest(application?: Application): Partial<DeploymentManifest> {
  if (!application || !isRecord(application.envVars)) {
    return {};
  }

  const candidate = application.envVars.deploymentManifest;
  return isRecord(candidate) ? (candidate as Partial<DeploymentManifest>) : {};
}

function toServiceName(value: string) {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 32) || "caredeploy-managed"
  );
}

function toOptionalNumber(value: string) {
  if (!value.trim()) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function toOptionalString(value: string) {
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function buildExecutePayload(form: DeploymentFormState): DeploymentExecuteRequest {
  const manifest: Partial<DeploymentManifest> = {};

  if (form.runtime.trim()) manifest.runtime = form.runtime.trim();
  if (form.schemaName.trim()) manifest.schemaName = form.schemaName.trim();
  if (form.deployPath.trim()) manifest.deployPath = form.deployPath.trim();
  if (form.installCommand.trim()) manifest.installCommand = form.installCommand.trim();
  if (form.buildCommand.trim()) manifest.buildCommand = form.buildCommand.trim();
  if (form.migrationCommand.trim()) manifest.migrationCommand = form.migrationCommand.trim();
  if (form.startCommand.trim()) manifest.startCommand = form.startCommand.trim();
  if (form.healthcheckUrl.trim()) manifest.healthcheckUrl = form.healthcheckUrl.trim();
  if (form.serviceName.trim()) manifest.serviceName = form.serviceName.trim();
  if (form.envFileName.trim()) manifest.envFileName = form.envFileName.trim();
  if (form.defaultRef.trim()) manifest.defaultRef = form.defaultRef.trim();
  manifest.processManager = form.processManager;

  const parsedPort = toOptionalNumber(form.port);
  if (parsedPort != null) manifest.port = parsedPort;

  return {
    applicationId: form.applicationId || undefined,
    applicationName: form.applicationName.trim(),
    description: toOptionalString(form.description),
    nodeId: form.nodeId,
    version: form.version.trim(),
    repository: form.repository.trim(),
    ref: toOptionalString(form.ref),
    envFileContents: toOptionalString(form.envFileContents),
    manifest,
  };
}

function getLastLogLine(logs?: string | null) {
  if (!logs) {
    return "";
  }

  const lines = logs
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  return lines.at(-1) ?? "";
}

export default function Deployments() {
  const [open, setOpen] = useState(false);
  const [selectedApplicationId, setSelectedApplicationId] = useState(NEW_APPLICATION_VALUE);
  const [form, setForm] = useState<DeploymentFormState>(DEFAULT_FORM);
  const { toast } = useToast();

  const { data: deployments, isLoading } = useQuery({
    queryKey: ["deployments"],
    queryFn: api.deployments.list,
    refetchInterval: 10000,
  });

  const { data: apps } = useQuery({
    queryKey: ["apps"],
    queryFn: api.apps.list,
  });

  const { data: nodes } = useQuery({
    queryKey: ["nodes"],
    queryFn: api.nodes.list,
  });

  const executeMutation = useMutation({
    mutationFn: (payload: DeploymentExecuteRequest) => api.deployments.execute(payload),
    onSuccess: () => {
      invalidateAll();
      setOpen(false);
      setSelectedApplicationId(NEW_APPLICATION_VALUE);
      setForm(DEFAULT_FORM);
      toast({
        title: "Deployment started",
        description: "CareDeploy is now cloning, building, and restarting the target app.",
      });
    },
    onError: (err: Error) => {
      toast({ title: "Deployment failed to start", description: err.message, variant: "destructive" });
    },
  });

  const appMap = useMemo(() => new Map((apps || []).map((app) => [app.id, app])), [apps]);
  const nodeMap = useMemo(() => new Map((nodes || []).map((node) => [node.id, node])), [nodes]);

  useEffect(() => {
    if (!open) {
      return;
    }

    setSelectedApplicationId(NEW_APPLICATION_VALUE);
    setForm(DEFAULT_FORM);
  }, [open]);

  function updateForm<K extends keyof DeploymentFormState>(key: K, value: DeploymentFormState[K]) {
    setForm((current) => ({
      ...current,
      [key]: value,
    }));
  }

  function handleApplicationChange(value: string) {
    setSelectedApplicationId(value);

    if (value === NEW_APPLICATION_VALUE) {
      setForm((current) => ({
        ...DEFAULT_FORM,
        nodeId: current.nodeId,
        version: current.version,
        ref: current.ref,
        envFileContents: current.envFileContents,
      }));
      return;
    }

    const application = apps?.find((candidate) => candidate.id === value);
    if (!application) {
      return;
    }

    const manifest = parseStoredManifest(application);

    setForm((current) => ({
      ...current,
      applicationId: application.id,
      applicationName: application.name,
      description: application.description ?? "",
      repository: application.repository ?? "",
      runtime: stringValue(manifest.runtime) || "generic",
      schemaName: stringValue(manifest.schemaName),
      deployPath: stringValue(manifest.deployPath),
      installCommand: stringValue(manifest.installCommand),
      buildCommand: stringValue(manifest.buildCommand),
      migrationCommand: stringValue(manifest.migrationCommand),
      startCommand: stringValue(manifest.startCommand),
      healthcheckUrl: stringValue(manifest.healthcheckUrl),
      processManager: manifest.processManager === "systemd" ? "systemd" : "pm2",
      serviceName:
        stringValue(manifest.serviceName) ||
        toServiceName(application.name),
      port:
        typeof manifest.port === "number"
          ? String(manifest.port)
          : application.port
            ? String(application.port)
            : "",
      envFileName: stringValue(manifest.envFileName) || ".env",
      defaultRef: stringValue(manifest.defaultRef) || "main",
    }));
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    executeMutation.mutate(buildExecutePayload(form));
  }

  const statusIcon = (status: string) => {
    switch (status) {
      case "success":
        return <CheckCircle2 className="w-4 h-4 text-terminal-green" />;
      case "failed":
        return <AlertTriangle className="w-4 h-4 text-terminal-red" />;
      case "running":
        return <Activity className="w-4 h-4 text-terminal-amber animate-pulse" />;
      default:
        return <Clock className="w-4 h-4 text-muted-foreground" />;
    }
  };

  const statusBadgeClasses: Record<string, string> = {
    success: "bg-terminal-green/10 text-terminal-green",
    failed: "bg-terminal-red/10 text-terminal-red",
    running: "bg-terminal-amber/10 text-terminal-amber",
    pending: "bg-muted text-muted-foreground",
  };

  const canSubmit =
    !executeMutation.isPending &&
    !!form.applicationName.trim() &&
    !!form.repository.trim() &&
    !!form.nodeId &&
    !!form.version.trim();

  return (
    <Layout>
      <div className="flex items-center justify-between mb-8">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-foreground">
            Deployments
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Launch new versions, deploy new apps, and track live rollout status from one place.
          </p>
        </div>

        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button data-testid="button-new-deployment" className="gap-2">
              <Plus className="w-4 h-4" />
              Automated Deployment
            </Button>
          </DialogTrigger>
          <DialogContent className="bg-card border-card-border max-w-4xl max-h-[90vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="font-display">Deploy App Or Version</DialogTitle>
            </DialogHeader>

            <form onSubmit={handleSubmit} className="space-y-6">
              <div className="rounded-xl border border-card-border bg-muted/20 p-4 text-sm text-muted-foreground">
                Any blank advanced field can come from the stored deployment manifest for an existing app
                or from a <span className="font-mono text-foreground">careflow.deploy.json</span> file inside
                the repository.
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Existing Application</Label>
                  <Select value={selectedApplicationId} onValueChange={handleApplicationChange}>
                    <SelectTrigger data-testid="select-deploy-app">
                      <SelectValue placeholder="Create new application deployment" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NEW_APPLICATION_VALUE}>Create new application</SelectItem>
                      {(apps || []).map((app) => (
                        <SelectItem key={app.id} value={app.id}>
                          {app.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label>Target Node</Label>
                  <Select value={form.nodeId} onValueChange={(value) => updateForm("nodeId", value)}>
                    <SelectTrigger data-testid="select-deploy-node">
                      <SelectValue placeholder="Select target node" />
                    </SelectTrigger>
                    <SelectContent>
                      {(nodes || []).map((node) => (
                        <SelectItem key={node.id} value={node.id}>
                          {node.name} ({node.location})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="applicationName">Application Name</Label>
                  <Input
                    data-testid="input-deploy-app-name"
                    id="applicationName"
                    value={form.applicationName}
                    onChange={(event) => {
                      const nextName = event.target.value;
                      updateForm("applicationName", nextName);

                      if (!form.serviceName || form.serviceName === toServiceName(form.applicationName)) {
                        updateForm("serviceName", toServiceName(nextName));
                      }
                    }}
                    placeholder="CareSet"
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="repository">Repository URL</Label>
                  <Input
                    data-testid="input-deploy-repository"
                    id="repository"
                    value={form.repository}
                    onChange={(event) => updateForm("repository", event.target.value)}
                    placeholder="https://github.com/org/repo.git"
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="version">Version Label</Label>
                  <Input
                    data-testid="input-deploy-version"
                    id="version"
                    value={form.version}
                    onChange={(event) => updateForm("version", event.target.value)}
                    placeholder="v1.2.3"
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="ref">Git Ref</Label>
                  <Input
                    data-testid="input-deploy-ref"
                    id="ref"
                    value={form.ref}
                    onChange={(event) => updateForm("ref", event.target.value)}
                    placeholder="main or refs/tags/v1.2.3"
                  />
                </div>

                <div className="space-y-2 md:col-span-2">
                  <Label htmlFor="description">Description</Label>
                  <Input
                    id="description"
                    value={form.description}
                    onChange={(event) => updateForm("description", event.target.value)}
                    placeholder="Short deployment notes for this application"
                  />
                </div>
              </div>

              <div className="rounded-xl border border-card-border p-4 space-y-4">
                <div>
                  <h3 className="font-display text-lg font-semibold text-foreground">Deployment Manifest</h3>
                  <p className="text-sm text-muted-foreground mt-1">
                    These values tell CareDeploy how to install, start, and health-check the app on IONOS.
                  </p>
                </div>

                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="runtime">Runtime</Label>
                    <Input
                      id="runtime"
                      value={form.runtime}
                      onChange={(event) => updateForm("runtime", event.target.value)}
                      placeholder="python-streamlit"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="schemaName">Database Schema</Label>
                    <Input
                      id="schemaName"
                      value={form.schemaName}
                      onChange={(event) => updateForm("schemaName", event.target.value)}
                      placeholder="careset"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="deployPath">Deploy Path</Label>
                    <Input
                      id="deployPath"
                      value={form.deployPath}
                      onChange={(event) => updateForm("deployPath", event.target.value)}
                      placeholder="/var/www/careflow/final_careflow/careset"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="serviceName">Process / Service Name</Label>
                    <Input
                      id="serviceName"
                      value={form.serviceName}
                      onChange={(event) => updateForm("serviceName", event.target.value)}
                      placeholder="CareSet"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="port">Port</Label>
                    <Input
                      id="port"
                      value={form.port}
                      onChange={(event) => updateForm("port", event.target.value)}
                      placeholder="9002"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label>Process Manager</Label>
                    <Select
                      value={form.processManager}
                      onValueChange={(value) => updateForm("processManager", value as DeploymentProcessManager)}
                    >
                      <SelectTrigger>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="pm2">PM2</SelectItem>
                        <SelectItem value="systemd">systemd</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="envFileName">Env File Name</Label>
                    <Input
                      id="envFileName"
                      value={form.envFileName}
                      onChange={(event) => updateForm("envFileName", event.target.value)}
                      placeholder=".env"
                    />
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="defaultRef">Default Ref</Label>
                    <Input
                      id="defaultRef"
                      value={form.defaultRef}
                      onChange={(event) => updateForm("defaultRef", event.target.value)}
                      placeholder="main"
                    />
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <Label htmlFor="healthcheckUrl">Health Check URL</Label>
                    <Input
                      id="healthcheckUrl"
                      value={form.healthcheckUrl}
                      onChange={(event) => updateForm("healthcheckUrl", event.target.value)}
                      placeholder="http://127.0.0.1:9002"
                    />
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <Label htmlFor="installCommand">Install Command</Label>
                    <Input
                      id="installCommand"
                      value={form.installCommand}
                      onChange={(event) => updateForm("installCommand", event.target.value)}
                      placeholder="uv sync"
                    />
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <Label htmlFor="buildCommand">Build Command</Label>
                    <Input
                      id="buildCommand"
                      value={form.buildCommand}
                      onChange={(event) => updateForm("buildCommand", event.target.value)}
                      placeholder="npm run build"
                    />
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <Label htmlFor="migrationCommand">Migration Command</Label>
                    <Input
                      id="migrationCommand"
                      value={form.migrationCommand}
                      onChange={(event) => updateForm("migrationCommand", event.target.value)}
                      placeholder="alembic upgrade head"
                    />
                  </div>

                  <div className="space-y-2 md:col-span-2">
                    <Label htmlFor="startCommand">Start Command</Label>
                    <Input
                      id="startCommand"
                      value={form.startCommand}
                      onChange={(event) => updateForm("startCommand", event.target.value)}
                      placeholder="uv run streamlit run app.py --server.address=0.0.0.0 --server.port=9002"
                    />
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="envFileContents">Env File Contents</Label>
                <textarea
                  id="envFileContents"
                  value={form.envFileContents}
                  onChange={(event) => updateForm("envFileContents", event.target.value)}
                  placeholder={"DATABASE_URL=...\nSSO_JWT_SECRET=...\nPORT=9002"}
                  className="min-h-40 w-full rounded-md border border-input bg-background px-3 py-2 text-sm font-mono text-foreground shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                />
                <p className="text-xs text-muted-foreground">
                  Secrets are written to the target app&apos;s env file during deployment, but they are not stored
                  back into CareDeploy metadata.
                </p>
              </div>

              <Button
                data-testid="button-submit-deployment"
                type="submit"
                className="w-full"
                disabled={!canSubmit}
              >
                {executeMutation.isPending ? "Starting deployment..." : "Run automated deployment"}
              </Button>
            </form>
          </DialogContent>
        </Dialog>
      </div>

      {isLoading ? (
        <div className="space-y-3">
          {[...Array(5)].map((_, index) => (
            <div key={index} className="h-24 bg-card border border-card-border rounded-xl animate-pulse" />
          ))}
        </div>
      ) : !deployments || deployments.length === 0 ? (
        <div className="bg-card border border-card-border rounded-xl p-16 text-center">
          <Rocket className="w-12 h-12 text-muted-foreground mx-auto mb-4" strokeWidth={1.2} />
          <h3 className="font-display text-lg font-semibold text-foreground mb-2">No deployments yet</h3>
          <p className="text-sm text-muted-foreground max-w-sm mx-auto">
            Start the first automated deployment to let CareDeploy pull code, build it, and restart the target app.
          </p>
        </div>
      ) : (
        <div className="bg-card border border-card-border rounded-xl overflow-hidden">
          <div className="grid grid-cols-[auto_1fr_1fr_auto_auto] gap-4 px-5 py-3 border-b border-card-border text-[10px] font-mono text-muted-foreground uppercase tracking-wider">
            <span>Status</span>
            <span>Application</span>
            <span>Target Node</span>
            <span>Version</span>
            <span>Started</span>
          </div>
          <div className="divide-y divide-card-border">
            {deployments.map((deployment) => {
              const application = appMap.get(deployment.applicationId);
              const node = nodeMap.get(deployment.nodeId);
              const lastLogLine = getLastLogLine(deployment.logs);

              return (
                <div
                  key={deployment.id}
                  data-testid={`row-deployment-${deployment.id}`}
                  className="px-5 py-4 hover:bg-muted/30 transition-colors"
                >
                  <div className="grid grid-cols-[auto_1fr_1fr_auto_auto] gap-4 items-start">
                    <div className="pt-0.5">{statusIcon(deployment.status)}</div>
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-foreground">
                        {application?.name || deployment.applicationId.slice(0, 8)}
                      </p>
                      <p className="text-xs text-muted-foreground font-mono">
                        {application?.repository || deployment.applicationId}
                      </p>
                      {lastLogLine ? (
                        <p className="text-xs text-muted-foreground line-clamp-2">
                          {lastLogLine}
                        </p>
                      ) : null}
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-medium text-foreground">
                        {node?.name || deployment.nodeId.slice(0, 8)}
                      </p>
                      <p className="text-xs text-muted-foreground font-mono">
                        {node?.location || deployment.nodeId}
                      </p>
                    </div>
                    <div className="space-y-2">
                      <span className="inline-flex rounded bg-muted px-2 py-1 text-xs font-mono text-foreground">
                        {deployment.version}
                      </span>
                      <span
                        className={`inline-flex rounded px-2 py-1 text-[11px] font-medium ${statusBadgeClasses[deployment.status] ?? statusBadgeClasses.pending}`}
                      >
                        {deployment.status}
                      </span>
                    </div>
                    <span className="text-xs text-muted-foreground font-mono whitespace-nowrap">
                      {deployment.startedAt ? new Date(deployment.startedAt).toLocaleString() : "--"}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </Layout>
  );
}
