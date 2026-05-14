import type { Express, Request, Response } from "express";
import fs from "fs/promises";
import path from "path";
import { spawn } from "child_process";
import {
  deploymentExecuteSchema,
  deploymentManifestSchema,
  type Application,
  type DeploymentExecuteRequest,
  type DeploymentManifest,
} from "@shared/schema";
import { storage } from "./storage";

const DEPLOYMENT_MANIFEST_FILES = ["careflow.deploy.json"];
const HEALTHCHECK_INTERVAL_MS = 2000;
const HEALTHCHECK_TIMEOUT_MS = 30000;
const LOG_LIMIT = 64000;

type JsonRecord = Record<string, unknown>;

type CommandResult = {
  stdout: string;
  stderr: string;
  exitCode: number;
};

type DeploymentExecutionContext = {
  application: Application;
  request: DeploymentExecuteRequest;
  deploymentId: string;
  nodeName: string;
};

function automationLog(message: string) {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [deploy] ${message}`);
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRecord(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function truncateLogs(text: string) {
  if (text.length <= LOG_LIMIT) {
    return text;
  }

  return text.slice(text.length - LOG_LIMIT);
}

function sanitizeName(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48) || "caredeploy-managed";
}

function quoteShellArg(value: string) {
  if (process.platform === "win32") {
    return `'${value.replace(/'/g, "''")}'`;
  }

  return `'${value.replace(/'/g, `'\\''`)}'`;
}

function getPm2Binary() {
  if (process.env.PM2_COMMAND?.trim()) {
    return process.env.PM2_COMMAND.trim();
  }

  return process.platform === "win32" ? "pm2.cmd" : "pm2";
}

function quoteWindowsCmdArg(value: string) {
  return `"${value.replace(/"/g, '\\"')}"`;
}

function getShell(command: string) {
  if (process.platform === "win32") {
    return {
      executable: "powershell",
      args: ["-NoProfile", "-Command", command],
    };
  }

  return {
    executable: "bash",
    args: ["-lc", command],
  };
}

async function pathExists(targetPath: string) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

async function runCommand(
  command: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  allowFailure = false,
): Promise<CommandResult> {
  const shell = getShell(command);

  return new Promise((resolve, reject) => {
    const child = spawn(shell.executable, shell.args, {
      cwd,
      env: {
        ...process.env,
        ...env,
      },
      stdio: ["ignore", "pipe", "pipe"],
    });

    let stdout = "";
    let stderr = "";

    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString();
    });

    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString();
    });

    child.on("error", (error) => {
      reject(error);
    });

    child.on("close", (code) => {
      const result: CommandResult = {
        stdout,
        stderr,
        exitCode: code ?? 0,
      };

      if ((code ?? 0) === 0 || allowFailure) {
        resolve(result);
        return;
      }

      const error = new Error(
        [
          `Command failed with exit code ${code ?? 0}.`,
          command,
          stderr.trim(),
        ]
          .filter(Boolean)
          .join("\n"),
      );
      reject(error);
    });
  });
}

function getStoredManifest(application?: Application) {
  if (!application || !isRecord(application.envVars)) {
    return {};
  }

  const candidate = application.envVars.deploymentManifest;
  if (!isRecord(candidate)) {
    return {};
  }

  const parsed = deploymentManifestSchema.partial().safeParse(candidate);
  return parsed.success ? parsed.data : {};
}

function mergeManifest(
  ...manifests: Array<Partial<DeploymentManifest> | undefined | null>
): Partial<DeploymentManifest> {
  return manifests.reduce<Partial<DeploymentManifest>>((combined, current) => {
    if (!current) {
      return combined;
    }

    return {
      ...combined,
      ...Object.fromEntries(
        Object.entries(current).filter(([, value]) => value !== undefined),
      ),
    };
  }, {});
}

function resolveDeploymentRef(
  request: DeploymentExecuteRequest,
  manifest: Partial<DeploymentManifest>,
) {
  return (
    request.ref?.trim() ||
    request.version.trim() ||
    manifest.defaultRef?.trim() ||
    "main"
  );
}

async function readRepoManifest(deployPath: string) {
  for (const fileName of DEPLOYMENT_MANIFEST_FILES) {
    const manifestPath = path.join(deployPath, fileName);
    if (!(await pathExists(manifestPath))) {
      continue;
    }

    const raw = await fs.readFile(manifestPath, "utf8");
    const parsedJson = JSON.parse(raw);
    const parsed = deploymentManifestSchema.partial().safeParse(parsedJson);

    if (!parsed.success) {
      throw new Error(`Invalid ${fileName}: ${parsed.error.message}`);
    }

    return parsed.data;
  }

  return {};
}

function serializeLogs(logs: string[]) {
  return truncateLogs(logs.join("\n"));
}

async function waitForHealth(url: string) {
  const startedAt = Date.now();
  let lastError = "Health check timed out";

  while (Date.now() - startedAt < HEALTHCHECK_TIMEOUT_MS) {
    try {
      const response = await fetch(url);
      if (response.ok) {
        return;
      }

      lastError = `Health check returned ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }

    await sleep(HEALTHCHECK_INTERVAL_MS);
  }

  throw new Error(lastError);
}

async function runLoggedCommand(
  logs: string[],
  deploymentId: string,
  label: string,
  command: string,
  cwd: string,
  env: NodeJS.ProcessEnv,
  allowFailure = false,
) {
  logs.push(`> ${label}: ${command}`);
  await storage.updateDeployment(deploymentId, {
    logs: serializeLogs(logs),
  });

  const result = await runCommand(command, cwd, env, allowFailure);

  if (result.stdout.trim()) {
    logs.push(result.stdout.trim());
  }

  if (result.stderr.trim()) {
    logs.push(result.stderr.trim());
  }

  await storage.updateDeployment(deploymentId, {
    logs: serializeLogs(logs),
  });

  return result;
}

async function ensureRepositoryCheckout(
  logs: string[],
  context: DeploymentExecutionContext,
  deployPath: string,
  ref: string,
) {
  const parentPath = path.dirname(deployPath);
  await fs.mkdir(parentPath, { recursive: true });

  const gitDirectory = path.join(deployPath, ".git");
  const quotedRepository = quoteShellArg(context.request.repository);
  const quotedDeployPath = quoteShellArg(deployPath);
  const quotedRef = quoteShellArg(ref);

  if (!(await pathExists(gitDirectory))) {
    await runLoggedCommand(
      logs,
      context.deploymentId,
      "Clone repository",
      `git clone ${quotedRepository} ${quotedDeployPath}`,
      parentPath,
      process.env,
    );
  }

  await runLoggedCommand(
    logs,
    context.deploymentId,
    "Update origin",
    `git remote set-url origin ${quotedRepository}`,
    deployPath,
    process.env,
  );

  const targetedFetch = await runLoggedCommand(
    logs,
    context.deploymentId,
    "Fetch selected ref",
    `git fetch origin ${quotedRef} --tags`,
    deployPath,
    process.env,
    true,
  );

  if (targetedFetch.exitCode === 0) {
    await runLoggedCommand(
      logs,
      context.deploymentId,
      "Checkout selected ref",
      `git checkout -B ${quoteShellArg(`caredeploy-${sanitizeName(context.application.name)}`)} FETCH_HEAD`,
      deployPath,
      process.env,
    );
    return;
  }

  await runLoggedCommand(
    logs,
    context.deploymentId,
    "Fetch repository",
    "git fetch --all --tags --prune",
    deployPath,
    process.env,
  );

  await runLoggedCommand(
    logs,
    context.deploymentId,
    "Checkout requested ref",
    `git checkout ${quotedRef}`,
    deployPath,
    process.env,
  );
}

async function restartManagedService(
  logs: string[],
  context: DeploymentExecutionContext,
  manifest: DeploymentManifest,
  deployPath: string,
) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PORT: manifest.port != null ? String(manifest.port) : process.env.PORT,
  };

  if (manifest.processManager === "systemd") {
    const quotedServiceName = quoteShellArg(manifest.serviceName);
    await runLoggedCommand(
      logs,
      context.deploymentId,
      "Reload systemd",
      "sudo systemctl daemon-reload",
      deployPath,
      env,
    );
    await runLoggedCommand(
      logs,
      context.deploymentId,
      "Enable systemd service",
      `sudo systemctl enable ${quotedServiceName}`,
      deployPath,
      env,
    );
    await runLoggedCommand(
      logs,
      context.deploymentId,
      "Restart systemd service",
      `sudo systemctl restart ${quotedServiceName}`,
      deployPath,
      env,
    );
    return;
  }

  const quotedServiceName = quoteShellArg(manifest.serviceName);
  const pm2Binary = getPm2Binary();
  const serviceExists = await runLoggedCommand(
    logs,
    context.deploymentId,
    "Check PM2 service",
    `${pm2Binary} describe ${quotedServiceName}`,
    deployPath,
    env,
    true,
  );

  if (serviceExists.exitCode === 0) {
    await runLoggedCommand(
      logs,
      context.deploymentId,
      "Restart PM2 service",
      `${pm2Binary} restart ${quotedServiceName} --update-env`,
      deployPath,
      env,
    );
  } else {
    const pm2StartCommand =
      process.platform === "win32"
        ? `${pm2Binary} start cmd.exe --name ${quotedServiceName} --cwd ${quoteShellArg(deployPath)} -- /d /s /c ${quoteWindowsCmdArg(manifest.startCommand)}`
        : `${pm2Binary} start bash --name ${quotedServiceName} --cwd ${quoteShellArg(deployPath)} -- -lc ${quoteShellArg(manifest.startCommand)}`;

    await runLoggedCommand(
      logs,
      context.deploymentId,
      "Start PM2 service",
      pm2StartCommand,
      deployPath,
      env,
    );
  }

  await runLoggedCommand(
    logs,
    context.deploymentId,
    "Persist PM2 process list",
    `${pm2Binary} save`,
    deployPath,
    env,
  );
}

function buildApplicationEnvVars(
  application: Application,
  manifest: DeploymentManifest,
  request: DeploymentExecuteRequest,
  deployedRef: string,
) {
  const currentEnvVars = isRecord(application.envVars) ? application.envVars : {};

  return {
    ...currentEnvVars,
    deploymentManifest: manifest,
    deploymentMetadata: {
      lastVersion: request.version,
      lastRef: deployedRef,
      lastRepository: request.repository,
      lastDeployedAt: new Date().toISOString(),
    },
  };
}

async function executeDeployment(context: DeploymentExecutionContext) {
  const logs: string[] = [];
  const deploymentStartedAt = new Date();

  const pushMessage = async (message: string) => {
    automationLog(message);
    logs.push(message);
    await storage.updateDeployment(context.deploymentId, {
      logs: serializeLogs(logs),
    });
  };

  try {
    await storage.updateDeployment(context.deploymentId, {
      status: "running",
      startedAt: deploymentStartedAt,
      logs: "",
    });

    await storage.updateApplication(context.application.id, {
      status: "deploying",
    });

    const storedManifest = getStoredManifest(context.application);
    const initialManifest = mergeManifest(storedManifest, context.request.manifest);
    const initialRef = resolveDeploymentRef(context.request, initialManifest);

    if (!initialManifest.deployPath) {
      throw new Error("deployPath is required for the first deployment of an application.");
    }

    await pushMessage(
      `Preparing deployment ${context.request.applicationName} ${context.request.version} on node ${context.nodeName}`,
    );

    await ensureRepositoryCheckout(logs, context, initialManifest.deployPath, initialRef);

    const repoManifest = await readRepoManifest(initialManifest.deployPath);
    const mergedManifest = mergeManifest(storedManifest, repoManifest, context.request.manifest);
    const parsedManifest = deploymentManifestSchema.safeParse(mergedManifest);

    if (!parsedManifest.success) {
      throw new Error(parsedManifest.error.message);
    }

    const manifest = parsedManifest.data;
    const deployedRef = resolveDeploymentRef(context.request, manifest);

    if (manifest.deployPath !== initialManifest.deployPath) {
      await pushMessage(`Resolved deploy path from manifest: ${manifest.deployPath}`);
    }

    if (context.request.envFileContents?.trim()) {
      const envFilePath = path.join(manifest.deployPath, manifest.envFileName);
      await fs.writeFile(envFilePath, context.request.envFileContents, "utf8");
      await pushMessage(`Updated ${manifest.envFileName} in ${manifest.deployPath}`);
    }

    if (manifest.installCommand?.trim()) {
      await runLoggedCommand(
        logs,
        context.deploymentId,
        "Install dependencies",
        manifest.installCommand,
        manifest.deployPath,
        process.env,
      );
    }

    if (manifest.buildCommand?.trim()) {
      await runLoggedCommand(
        logs,
        context.deploymentId,
        "Build application",
        manifest.buildCommand,
        manifest.deployPath,
        process.env,
      );
    }

    if (manifest.migrationCommand?.trim()) {
      await runLoggedCommand(
        logs,
        context.deploymentId,
        "Run migrations",
        manifest.migrationCommand,
        manifest.deployPath,
        process.env,
      );
    }

    await restartManagedService(logs, context, manifest, manifest.deployPath);

    if (manifest.healthcheckUrl?.trim()) {
      await pushMessage(`Waiting for health check: ${manifest.healthcheckUrl}`);
      await waitForHealth(manifest.healthcheckUrl);
      await pushMessage("Health check passed.");
    }

    await storage.updateApplication(context.application.id, {
      repository: context.request.repository,
      description: context.request.description ?? context.application.description,
      port: manifest.port ?? context.application.port,
      status: "running",
      envVars: buildApplicationEnvVars(
        context.application,
        manifest,
        context.request,
        deployedRef,
      ),
    });

    await storage.updateDeployment(context.deploymentId, {
      status: "success",
      logs: serializeLogs(logs),
      completedAt: new Date(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    logs.push(`Deployment failed: ${message}`);

    await storage.updateApplication(context.application.id, {
      status: "deployment_failed",
    });

    await storage.updateDeployment(context.deploymentId, {
      status: "failed",
      logs: serializeLogs(logs),
      completedAt: new Date(),
    });
  }
}

function buildApplicationPayload(
  request: DeploymentExecuteRequest,
  application?: Application,
) {
  const existingEnvVars = isRecord(application?.envVars) ? application!.envVars : {};
  const mergedEnvVars = {
    ...existingEnvVars,
    deploymentManifest: mergeManifest(getStoredManifest(application), request.manifest),
  };

  return {
    name: request.applicationName,
    description: request.description ?? application?.description ?? null,
    repository: request.repository,
    port:
      request.manifest?.port ??
      getStoredManifest(application).port ??
      application?.port ??
      3000,
    envVars: mergedEnvVars,
    status: application?.status ?? "inactive",
  };
}

export function registerDeploymentAutomationRoutes(app: Express) {
  app.post("/api/deployments/execute", async (req: Request, res: Response) => {
    const parsed = deploymentExecuteSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: parsed.error.message });
      return;
    }

    const request = parsed.data;
    const node = await storage.getEdgeNode(request.nodeId);
    if (!node) {
      res.status(404).json({ message: "Target node not found" });
      return;
    }

    let application = request.applicationId
      ? await storage.getApplication(request.applicationId)
      : undefined;

    if (request.applicationId && !application) {
      res.status(404).json({ message: "Application not found" });
      return;
    }

    const initialManifest = mergeManifest(getStoredManifest(application), request.manifest);
    if (!application && !initialManifest.deployPath) {
      res.status(400).json({
        message: "deployPath is required when deploying a new application for the first time.",
      });
      return;
    }

    const applicationPayload = buildApplicationPayload(request, application);

    if (!application) {
      application = await storage.createApplication(applicationPayload);
    } else {
      application =
        (await storage.updateApplication(application.id, applicationPayload)) ?? application;
    }

    const deployment = await storage.createDeployment({
      applicationId: application.id,
      nodeId: request.nodeId,
      version: request.version,
      status: "pending",
      logs: "",
    });

    void executeDeployment({
      application,
      request,
      deploymentId: deployment.id,
      nodeName: node.name,
    });

    res.status(202).json(deployment);
  });
}
