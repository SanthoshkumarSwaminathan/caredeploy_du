import { eq, desc, and } from "drizzle-orm";
import { db, pool, DATABASE_SCHEMA } from "./db";
import {
  users, edgeNodes, applications, deployments, databaseConfigs, schemaMappings,
  type User, type InsertUser,
  type EdgeNode, type InsertEdgeNode,
  type Application, type InsertApplication,
  type Deployment, type InsertDeployment,
  type DatabaseConfig, type InsertDatabaseConfig,
  type SchemaMapping, type InsertSchemaMapping,
  type RuntimeApplicationInfo,
  type RuntimeSchemaCatalog,
  type RuntimeSharedSchemaInfo,
  type RuntimeTableInfo,
} from "@shared/schema";

type RuntimeApplicationDefinition = Pick<
  RuntimeApplicationInfo,
  "id" | "name" | "description" | "schema" | "port" | "baseUrl" | "relatedSchemas"
>;

type RuntimeSharedSchemaDefinition = Pick<
  RuntimeSharedSchemaInfo,
  "schema" | "label" | "description"
>;

type SchemaColumnRow = {
  table_schema: string;
  table_name: string;
  column_name: string;
  data_type: string;
  is_nullable: "YES" | "NO";
  column_default: string | null;
};

type PrimaryKeyRow = {
  table_schema: string;
  table_name: string;
  column_name: string;
};

function parsePort(value: string | undefined, fallback: number | null) {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseCsv(value: string | undefined) {
  return (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

const SHARED_SCHEMA_NAME = process.env.RUNTIME_SHARED_SCHEMA || "shared";
const CARESET_SCHEMA_NAME = process.env.RUNTIME_CARESET_SCHEMA || "careset";
const APPHUB_SCHEMA_NAME = process.env.RUNTIME_APPHUB_SCHEMA || "apphub";
const CAREDEPLOY_SCHEMA_NAME = process.env.RUNTIME_CAREDEPLOY_SCHEMA || DATABASE_SCHEMA || "caredeploy";

const RUNTIME_APPLICATIONS: RuntimeApplicationDefinition[] = [
  {
    id: "careset",
    name: "CareSet",
    description: "Indoor tracking and infrastructure management schema surfaced from the running CareSet app.",
    schema: CARESET_SCHEMA_NAME,
    port: parsePort(process.env.RUNTIME_CARESET_PORT, 5000),
    baseUrl: process.env.RUNTIME_CARESET_BASE_URL || "http://127.0.0.1:5000",
    relatedSchemas: [SHARED_SCHEMA_NAME],
  },
  {
    id: "apphub",
    name: "AppHub",
    description: "Python CareApp backend schema for SSO, feature access, NDA records, and application catalog data.",
    schema: APPHUB_SCHEMA_NAME,
    port: parsePort(process.env.RUNTIME_APPHUB_PORT, 2020),
    baseUrl: process.env.RUNTIME_APPHUB_BASE_URL || "http://127.0.0.1:2020",
    relatedSchemas: [SHARED_SCHEMA_NAME],
  },
];

const RUNTIME_SHARED_SCHEMAS: RuntimeSharedSchemaDefinition[] = [
  {
    schema: SHARED_SCHEMA_NAME,
    label: "Shared Identity",
    description: "Cross-application user records shared between CareSet and AppHub.",
  },
  {
    schema: CAREDEPLOY_SCHEMA_NAME,
    label: "CareDeploy Control Plane",
    description: "CareDeploy registry tables, mappings, and deployment metadata stored in the unified database.",
  },
  ...parseCsv(process.env.RUNTIME_EXTRA_SCHEMAS).map((schema) => ({
    schema,
    label: schema,
    description: `Additional runtime schema '${schema}' exposed through the live schema explorer.`,
  })),
];

function getRuntimeDatabaseName() {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) return "unknown";

  try {
    const parsed = new URL(databaseUrl);
    return parsed.pathname.replace(/^\//, "") || "unknown";
  } catch {
    return "unknown";
  }
}

function buildRuntimeTableMap(
  columnRows: SchemaColumnRow[],
  primaryKeyRows: PrimaryKeyRow[],
): Map<string, RuntimeTableInfo[]> {
  const primaryKeysByTable = new Map<string, Set<string>>();

  for (const row of primaryKeyRows) {
    const key = `${row.table_schema}.${row.table_name}`;
    if (!primaryKeysByTable.has(key)) {
      primaryKeysByTable.set(key, new Set());
    }
    primaryKeysByTable.get(key)!.add(row.column_name);
  }

  const tablesByKey = new Map<string, RuntimeTableInfo>();

  for (const row of columnRows) {
    const key = `${row.table_schema}.${row.table_name}`;
    const existing = tablesByKey.get(key);
    const primaryKeySet = primaryKeysByTable.get(key) ?? new Set<string>();

    if (!existing) {
      tablesByKey.set(key, {
        schema: row.table_schema,
        name: row.table_name,
        columnCount: 0,
        primaryKeys: Array.from(primaryKeySet),
        columns: [],
      });
    }

    const table = tablesByKey.get(key)!;
    table.columns.push({
      name: row.column_name,
      dataType: row.data_type,
      isNullable: row.is_nullable === "YES",
      defaultValue: row.column_default,
      isPrimaryKey: primaryKeySet.has(row.column_name),
    });
    table.columnCount = table.columns.length;
  }

  const tablesBySchema = new Map<string, RuntimeTableInfo[]>();

  for (const table of Array.from(tablesByKey.values())) {
    if (!tablesBySchema.has(table.schema)) {
      tablesBySchema.set(table.schema, []);
    }
    tablesBySchema.get(table.schema)!.push(table);
  }

  for (const tables of Array.from(tablesBySchema.values())) {
    tables.sort((left: RuntimeTableInfo, right: RuntimeTableInfo) => left.name.localeCompare(right.name));
  }

  return tablesBySchema;
}

export interface IStorage {
  getUser(id: string): Promise<User | undefined>;
  getUserByUsername(username: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;

  getEdgeNodes(): Promise<EdgeNode[]>;
  getEdgeNode(id: string): Promise<EdgeNode | undefined>;
  createEdgeNode(node: InsertEdgeNode): Promise<EdgeNode>;
  updateEdgeNode(id: string, data: Partial<InsertEdgeNode>): Promise<EdgeNode | undefined>;
  deleteEdgeNode(id: string): Promise<boolean>;

  getApplications(): Promise<Application[]>;
  getApplication(id: string): Promise<Application | undefined>;
  createApplication(app: InsertApplication): Promise<Application>;
  updateApplication(id: string, data: Partial<InsertApplication>): Promise<Application | undefined>;
  deleteApplication(id: string): Promise<boolean>;

  getDeployments(): Promise<Deployment[]>;
  getDeploymentsByApp(appId: string): Promise<Deployment[]>;
  getDeploymentsByNode(nodeId: string): Promise<Deployment[]>;
  getDeployment(id: string): Promise<Deployment | undefined>;
  createDeployment(dep: InsertDeployment): Promise<Deployment>;
  updateDeployment(id: string, data: Partial<InsertDeployment>): Promise<Deployment | undefined>;

  deleteDeployment(id: string): Promise<boolean>;

  getDatabaseConfigs(): Promise<DatabaseConfig[]>;
  getDatabaseConfig(id: string): Promise<DatabaseConfig | undefined>;
  createDatabaseConfig(config: InsertDatabaseConfig): Promise<DatabaseConfig>;
  updateDatabaseConfig(id: string, data: Partial<InsertDatabaseConfig>): Promise<DatabaseConfig | undefined>;
  deleteDatabaseConfig(id: string): Promise<boolean>;

  getSchemaMappings(): Promise<SchemaMapping[]>;
  getSchemaMappingsByApp(appId: string): Promise<SchemaMapping[]>;
  getSchemaMappingsByAppVersion(appId: string, version: string): Promise<SchemaMapping[]>;
  getSchemaMapping(id: string): Promise<SchemaMapping | undefined>;
  createSchemaMapping(mapping: InsertSchemaMapping): Promise<SchemaMapping>;
  createSchemaMappingsBulk(mappings: InsertSchemaMapping[]): Promise<SchemaMapping[]>;
  updateSchemaMapping(id: string, data: Partial<InsertSchemaMapping>): Promise<SchemaMapping | undefined>;
  deleteSchemaMapping(id: string): Promise<boolean>;
  deleteSchemaMappingsByAppVersion(appId: string, version: string): Promise<boolean>;
  copyMappingsToVersion(appId: string, fromVersion: string, toVersion: string): Promise<SchemaMapping[]>;
  getRuntimeSchemaCatalog(): Promise<RuntimeSchemaCatalog>;
}

export class DatabaseStorage implements IStorage {
  async getUser(id: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByUsername(username: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.username, username));
    return user;
  }

  async createUser(insertUser: InsertUser): Promise<User> {
    const [user] = await db.insert(users).values(insertUser).returning();
    return user;
  }

  async getEdgeNodes(): Promise<EdgeNode[]> {
    return db.select().from(edgeNodes).orderBy(desc(edgeNodes.createdAt));
  }

  async getEdgeNode(id: string): Promise<EdgeNode | undefined> {
    const [node] = await db.select().from(edgeNodes).where(eq(edgeNodes.id, id));
    return node;
  }

  async createEdgeNode(node: InsertEdgeNode): Promise<EdgeNode> {
    const [created] = await db.insert(edgeNodes).values(node).returning();
    return created;
  }

  async updateEdgeNode(id: string, data: Partial<InsertEdgeNode>): Promise<EdgeNode | undefined> {
    const [updated] = await db.update(edgeNodes).set(data).where(eq(edgeNodes.id, id)).returning();
    return updated;
  }

  async deleteEdgeNode(id: string): Promise<boolean> {
    const result = await db.delete(edgeNodes).where(eq(edgeNodes.id, id)).returning();
    return result.length > 0;
  }

  async getApplications(): Promise<Application[]> {
    return db.select().from(applications).orderBy(desc(applications.createdAt));
  }

  async getApplication(id: string): Promise<Application | undefined> {
    const [app] = await db.select().from(applications).where(eq(applications.id, id));
    return app;
  }

  async createApplication(app: InsertApplication): Promise<Application> {
    const [created] = await db.insert(applications).values(app).returning();
    return created;
  }

  async updateApplication(id: string, data: Partial<InsertApplication>): Promise<Application | undefined> {
    const [updated] = await db.update(applications).set(data).where(eq(applications.id, id)).returning();
    return updated;
  }

  async deleteApplication(id: string): Promise<boolean> {
    const result = await db.delete(applications).where(eq(applications.id, id)).returning();
    return result.length > 0;
  }

  async getDeployments(): Promise<Deployment[]> {
    return db.select().from(deployments).orderBy(desc(deployments.startedAt));
  }

  async getDeploymentsByApp(appId: string): Promise<Deployment[]> {
    return db.select().from(deployments).where(eq(deployments.applicationId, appId)).orderBy(desc(deployments.startedAt));
  }

  async getDeploymentsByNode(nodeId: string): Promise<Deployment[]> {
    return db.select().from(deployments).where(eq(deployments.nodeId, nodeId)).orderBy(desc(deployments.startedAt));
  }

  async getDeployment(id: string): Promise<Deployment | undefined> {
    const [dep] = await db.select().from(deployments).where(eq(deployments.id, id));
    return dep;
  }

  async createDeployment(dep: InsertDeployment): Promise<Deployment> {
    const [created] = await db.insert(deployments).values(dep).returning();
    return created;
  }

  async updateDeployment(id: string, data: Partial<InsertDeployment>): Promise<Deployment | undefined> {
    const [updated] = await db.update(deployments).set(data).where(eq(deployments.id, id)).returning();
    return updated;
  }

  async deleteDeployment(id: string): Promise<boolean> {
    const result = await db.delete(deployments).where(eq(deployments.id, id)).returning();
    return result.length > 0;
  }

  async getDatabaseConfigs(): Promise<DatabaseConfig[]> {
    return db.select().from(databaseConfigs).orderBy(desc(databaseConfigs.createdAt));
  }

  async getDatabaseConfig(id: string): Promise<DatabaseConfig | undefined> {
    const [config] = await db.select().from(databaseConfigs).where(eq(databaseConfigs.id, id));
    return config;
  }

  async createDatabaseConfig(config: InsertDatabaseConfig): Promise<DatabaseConfig> {
    const [created] = await db.insert(databaseConfigs).values(config).returning();
    return created;
  }

  async updateDatabaseConfig(id: string, data: Partial<InsertDatabaseConfig>): Promise<DatabaseConfig | undefined> {
    const [updated] = await db.update(databaseConfigs).set(data).where(eq(databaseConfigs.id, id)).returning();
    return updated;
  }

  async deleteDatabaseConfig(id: string): Promise<boolean> {
    const result = await db.delete(databaseConfigs).where(eq(databaseConfigs.id, id)).returning();
    return result.length > 0;
  }

  async getSchemaMappings(): Promise<SchemaMapping[]> {
    return db.select().from(schemaMappings).orderBy(desc(schemaMappings.createdAt));
  }

  async getSchemaMappingsByApp(appId: string): Promise<SchemaMapping[]> {
    return db.select().from(schemaMappings).where(eq(schemaMappings.applicationId, appId)).orderBy(schemaMappings.sourceTable, schemaMappings.sourceField);
  }

  async getSchemaMappingsByAppVersion(appId: string, version: string): Promise<SchemaMapping[]> {
    return db.select().from(schemaMappings).where(and(eq(schemaMappings.applicationId, appId), eq(schemaMappings.version, version))).orderBy(schemaMappings.sourceTable, schemaMappings.sourceField);
  }

  async getSchemaMapping(id: string): Promise<SchemaMapping | undefined> {
    const [mapping] = await db.select().from(schemaMappings).where(eq(schemaMappings.id, id));
    return mapping;
  }

  async createSchemaMapping(mapping: InsertSchemaMapping): Promise<SchemaMapping> {
    const [created] = await db.insert(schemaMappings).values(mapping).returning();
    return created;
  }

  async createSchemaMappingsBulk(mappings: InsertSchemaMapping[]): Promise<SchemaMapping[]> {
    if (mappings.length === 0) return [];
    return db.insert(schemaMappings).values(mappings).returning();
  }

  async updateSchemaMapping(id: string, data: Partial<InsertSchemaMapping>): Promise<SchemaMapping | undefined> {
    const [updated] = await db.update(schemaMappings).set(data).where(eq(schemaMappings.id, id)).returning();
    return updated;
  }

  async deleteSchemaMapping(id: string): Promise<boolean> {
    const result = await db.delete(schemaMappings).where(eq(schemaMappings.id, id)).returning();
    return result.length > 0;
  }

  async deleteSchemaMappingsByAppVersion(appId: string, version: string): Promise<boolean> {
    const result = await db.delete(schemaMappings).where(and(eq(schemaMappings.applicationId, appId), eq(schemaMappings.version, version))).returning();
    return result.length > 0;
  }

  async copyMappingsToVersion(appId: string, fromVersion: string, toVersion: string): Promise<SchemaMapping[]> {
    const existingTarget = await this.getSchemaMappingsByAppVersion(appId, toVersion);
    if (existingTarget.length > 0) {
      await db.delete(schemaMappings).where(and(eq(schemaMappings.applicationId, appId), eq(schemaMappings.version, toVersion)));
    }
    const source = await this.getSchemaMappingsByAppVersion(appId, fromVersion);
    if (source.length === 0) return [];
    const newMappings = source.map(({ id, createdAt, version, ...rest }) => ({
      ...rest,
      version: toVersion,
    }));
    return this.createSchemaMappingsBulk(newMappings as InsertSchemaMapping[]);
  }

  async getRuntimeSchemaCatalog(): Promise<RuntimeSchemaCatalog> {
    const schemaNames = Array.from(
      new Set([
        ...RUNTIME_APPLICATIONS.map((app) => app.schema),
        ...RUNTIME_SHARED_SCHEMAS.map((schema) => schema.schema),
      ]),
    );

    const [columnResult, primaryKeyResult] = await Promise.all([
      pool.query<SchemaColumnRow>(
        `
          select
            table_schema,
            table_name,
            column_name,
            data_type,
            is_nullable,
            column_default
          from information_schema.columns
          where table_schema = any($1::text[])
          order by table_schema, table_name, ordinal_position
        `,
        [schemaNames],
      ),
      pool.query<PrimaryKeyRow>(
        `
          select
            kcu.table_schema,
            kcu.table_name,
            kcu.column_name
          from information_schema.table_constraints tc
          join information_schema.key_column_usage kcu
            on tc.constraint_name = kcu.constraint_name
           and tc.table_schema = kcu.table_schema
          where tc.constraint_type = 'PRIMARY KEY'
            and kcu.table_schema = any($1::text[])
          order by kcu.table_schema, kcu.table_name, kcu.ordinal_position
        `,
        [schemaNames],
      ),
    ]);

    const tablesBySchema = buildRuntimeTableMap(columnResult.rows, primaryKeyResult.rows);
    const database = getRuntimeDatabaseName();

    return {
      applications: RUNTIME_APPLICATIONS.map((app) => {
        const tables = tablesBySchema.get(app.schema) ?? [];
        return {
          ...app,
          database,
          status: tables.length > 0 ? "connected" : "missing",
          tableCount: tables.length,
          columnCount: tables.reduce((count, table) => count + table.columnCount, 0),
          tables,
        };
      }),
      sharedSchemas: RUNTIME_SHARED_SCHEMAS.map((schema) => {
        const tables = tablesBySchema.get(schema.schema) ?? [];
        return {
          ...schema,
          database,
          tableCount: tables.length,
          columnCount: tables.reduce((count, table) => count + table.columnCount, 0),
          tables,
        };
      }),
    };
  }
}

export const storage = new DatabaseStorage();
