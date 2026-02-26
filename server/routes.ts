import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import {
  insertEdgeNodeSchema,
  insertApplicationSchema,
  insertDeploymentSchema,
  insertDatabaseConfigSchema,
} from "@shared/schema";

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  // Edge Nodes
  app.get("/api/nodes", async (_req, res) => {
    const nodes = await storage.getEdgeNodes();
    res.json(nodes);
  });

  app.get("/api/nodes/:id", async (req, res) => {
    const node = await storage.getEdgeNode(req.params.id);
    if (!node) return res.status(404).json({ message: "Node not found" });
    res.json(node);
  });

  app.post("/api/nodes", async (req, res) => {
    const parsed = insertEdgeNodeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.message });
    const node = await storage.createEdgeNode(parsed.data);
    res.status(201).json(node);
  });

  app.patch("/api/nodes/:id", async (req, res) => {
    const node = await storage.updateEdgeNode(req.params.id, req.body);
    if (!node) return res.status(404).json({ message: "Node not found" });
    res.json(node);
  });

  app.delete("/api/nodes/:id", async (req, res) => {
    const deleted = await storage.deleteEdgeNode(req.params.id);
    if (!deleted) return res.status(404).json({ message: "Node not found" });
    res.status(204).send();
  });

  // Applications
  app.get("/api/apps", async (_req, res) => {
    const apps = await storage.getApplications();
    res.json(apps);
  });

  app.get("/api/apps/:id", async (req, res) => {
    const application = await storage.getApplication(req.params.id);
    if (!application) return res.status(404).json({ message: "App not found" });
    res.json(application);
  });

  app.post("/api/apps", async (req, res) => {
    const parsed = insertApplicationSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.message });
    const application = await storage.createApplication(parsed.data);
    res.status(201).json(application);
  });

  app.patch("/api/apps/:id", async (req, res) => {
    const application = await storage.updateApplication(req.params.id, req.body);
    if (!application) return res.status(404).json({ message: "App not found" });
    res.json(application);
  });

  app.delete("/api/apps/:id", async (req, res) => {
    const deleted = await storage.deleteApplication(req.params.id);
    if (!deleted) return res.status(404).json({ message: "App not found" });
    res.status(204).send();
  });

  // Deployments
  app.get("/api/deployments", async (_req, res) => {
    const deps = await storage.getDeployments();
    res.json(deps);
  });

  app.get("/api/deployments/app/:appId", async (req, res) => {
    const deps = await storage.getDeploymentsByApp(req.params.appId);
    res.json(deps);
  });

  app.get("/api/deployments/node/:nodeId", async (req, res) => {
    const deps = await storage.getDeploymentsByNode(req.params.nodeId);
    res.json(deps);
  });

  app.post("/api/deployments", async (req, res) => {
    const parsed = insertDeploymentSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.message });
    const dep = await storage.createDeployment(parsed.data);
    res.status(201).json(dep);
  });

  app.patch("/api/deployments/:id", async (req, res) => {
    const dep = await storage.updateDeployment(req.params.id, req.body);
    if (!dep) return res.status(404).json({ message: "Deployment not found" });
    res.json(dep);
  });

  // Database Configs
  app.get("/api/databases", async (_req, res) => {
    const configs = await storage.getDatabaseConfigs();
    res.json(configs);
  });

  app.get("/api/databases/:id", async (req, res) => {
    const config = await storage.getDatabaseConfig(req.params.id);
    if (!config) return res.status(404).json({ message: "Config not found" });
    res.json(config);
  });

  app.post("/api/databases", async (req, res) => {
    const parsed = insertDatabaseConfigSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ message: parsed.error.message });
    const config = await storage.createDatabaseConfig(parsed.data);
    res.status(201).json(config);
  });

  app.patch("/api/databases/:id", async (req, res) => {
    const config = await storage.updateDatabaseConfig(req.params.id, req.body);
    if (!config) return res.status(404).json({ message: "Config not found" });
    res.json(config);
  });

  app.delete("/api/databases/:id", async (req, res) => {
    const deleted = await storage.deleteDatabaseConfig(req.params.id);
    if (!deleted) return res.status(404).json({ message: "Config not found" });
    res.status(204).send();
  });

  // Dashboard stats
  app.get("/api/stats", async (_req, res) => {
    const [nodes, apps, deps, dbConfigs] = await Promise.all([
      storage.getEdgeNodes(),
      storage.getApplications(),
      storage.getDeployments(),
      storage.getDatabaseConfigs(),
    ]);

    const onlineNodes = nodes.filter(n => n.status === "online").length;
    const activeApps = apps.filter(a => a.status === "running").length;
    const recentDeployments = deps.filter(d => {
      if (!d.startedAt) return false;
      const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
      return new Date(d.startedAt) > dayAgo;
    }).length;
    const failedDeployments = deps.filter(d => d.status === "failed").length;

    res.json({
      totalNodes: nodes.length,
      onlineNodes,
      totalApps: apps.length,
      activeApps,
      totalDeployments: deps.length,
      recentDeployments,
      failedDeployments,
      activeDatabases: dbConfigs.filter(c => c.isActive).length,
    });
  });

  return httpServer;
}
