import { sql } from "drizzle-orm";
import { pgTable, text, varchar, integer, timestamp, boolean, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  username: text("username").notNull().unique(),
  password: text("password").notNull(),
});

export const edgeNodes = pgTable("edge_nodes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  hostname: text("hostname").notNull(),
  ipAddress: text("ip_address").notNull(),
  location: text("location").notNull(),
  status: text("status").notNull().default("offline"),
  cpuUsage: integer("cpu_usage").default(0),
  memoryUsage: integer("memory_usage").default(0),
  diskUsage: integer("disk_usage").default(0),
  os: text("os").default("Ubuntu 22.04"),
  lastHeartbeat: timestamp("last_heartbeat").defaultNow(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const applications = pgTable("applications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  repository: text("repository"),
  port: integer("port").notNull().default(3000),
  envVars: jsonb("env_vars").$type<Record<string, string>>().default({}),
  status: text("status").notNull().default("inactive"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const deployments = pgTable("deployments", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  applicationId: varchar("application_id").notNull(),
  nodeId: varchar("node_id").notNull(),
  version: text("version").notNull(),
  status: text("status").notNull().default("pending"),
  logs: text("logs"),
  startedAt: timestamp("started_at").defaultNow(),
  completedAt: timestamp("completed_at"),
});

export const databaseConfigs = pgTable("database_configs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  host: text("host").notNull(),
  port: integer("port").notNull().default(5432),
  database: text("database").notNull(),
  username: text("username").notNull(),
  schemaPrefix: text("schema_prefix"),
  isActive: boolean("is_active").notNull().default(true),
  poolSize: integer("pool_size").default(20),
  createdAt: timestamp("created_at").defaultNow(),
});

export const schemaMappings = pgTable("schema_mappings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  applicationId: varchar("application_id").notNull(),
  version: text("version").notNull(),
  sourceTable: text("source_table").notNull(),
  sourceField: text("source_field").notNull(),
  sourceType: text("source_type").notNull(),
  targetTable: text("target_table").notNull(),
  targetField: text("target_field").notNull(),
  targetType: text("target_type").notNull(),
  transformRule: text("transform_rule"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertSchemaMappingSchema = createInsertSchema(schemaMappings).omit({
  id: true,
  createdAt: true,
});

export type InsertSchemaMapping = z.infer<typeof insertSchemaMappingSchema>;
export type SchemaMapping = typeof schemaMappings.$inferSelect;

export const insertUserSchema = createInsertSchema(users).pick({
  username: true,
  password: true,
});

export const insertEdgeNodeSchema = createInsertSchema(edgeNodes).omit({
  id: true,
  createdAt: true,
  lastHeartbeat: true,
});

export const insertApplicationSchema = createInsertSchema(applications).omit({
  id: true,
  createdAt: true,
});

export const insertDeploymentSchema = createInsertSchema(deployments).omit({
  id: true,
  startedAt: true,
  completedAt: true,
});

export const insertDatabaseConfigSchema = createInsertSchema(databaseConfigs).omit({
  id: true,
  createdAt: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;
export type InsertEdgeNode = z.infer<typeof insertEdgeNodeSchema>;
export type EdgeNode = typeof edgeNodes.$inferSelect;
export type InsertApplication = z.infer<typeof insertApplicationSchema>;
export type Application = typeof applications.$inferSelect;
export type InsertDeployment = z.infer<typeof insertDeploymentSchema>;
export type Deployment = typeof deployments.$inferSelect;
export type InsertDatabaseConfig = z.infer<typeof insertDatabaseConfigSchema>;
export type DatabaseConfig = typeof databaseConfigs.$inferSelect;
