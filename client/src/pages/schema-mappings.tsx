import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { api, invalidateAll } from "@/lib/api";
import { Layout } from "@/components/layout";
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import {
  ArrowRight,
  Columns3,
  Copy,
  Filter,
  Plus,
  Table2,
  TableProperties,
  Trash2,
} from "lucide-react";

const FIELD_TYPES = [
  "text",
  "varchar",
  "integer",
  "bigint",
  "boolean",
  "timestamp",
  "date",
  "jsonb",
  "uuid",
  "decimal",
  "serial",
];

function formatDefaultValue(defaultValue: string | null) {
  if (!defaultValue) return "none";
  return defaultValue.length > 36 ? `${defaultValue.slice(0, 33)}...` : defaultValue;
}

export default function SchemaMappings() {
  const [open, setOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [filterApp, setFilterApp] = useState<string>("all");
  const [filterVersion, setFilterVersion] = useState<string>("all");
  const [selectedSchemaView, setSelectedSchemaView] = useState<string>("careset");
  const [selectedApp, setSelectedApp] = useState("");
  const [formVersion, setFormVersion] = useState("");
  const [copyApp, setCopyApp] = useState("");
  const [copyFrom, setCopyFrom] = useState("");
  const [copyTo, setCopyTo] = useState("");
  const { toast } = useToast();

  const { data: apps } = useQuery({
    queryKey: ["apps"],
    queryFn: api.apps.list,
  });

  const { data: allMappings, isLoading } = useQuery({
    queryKey: ["mappings"],
    queryFn: api.mappings.list,
  });

  const { data: runtimeCatalog, isLoading: runtimeLoading } = useQuery({
    queryKey: ["runtime-catalog"],
    queryFn: api.runtime.catalog,
  });

  const filteredMappings = (allMappings || []).filter((mapping) => {
    if (filterApp !== "all" && mapping.applicationId !== filterApp) return false;
    if (filterVersion !== "all" && mapping.version !== filterVersion) return false;
    return true;
  });

  const versions = Array.from(new Set((allMappings || []).map((mapping) => mapping.version))).sort();
  const appVersions = filterApp !== "all"
    ? Array.from(new Set(
      (allMappings || [])
        .filter((mapping) => mapping.applicationId === filterApp)
        .map((mapping) => mapping.version),
    )).sort()
    : versions;

  const groupedByTable = filteredMappings.reduce<Record<string, typeof filteredMappings>>((acc, mapping) => {
    const key = `${mapping.sourceTable} -> ${mapping.targetTable}`;
    if (!acc[key]) acc[key] = [];
    acc[key].push(mapping);
    return acc;
  }, {});

  const appMap = new Map((apps || []).map((app) => [app.id, app]));
  const runtimeSchemas = [
    ...(runtimeCatalog?.applications ?? []),
    ...(runtimeCatalog?.sharedSchemas ?? []),
  ];
  const selectedRuntimeSchema =
    runtimeSchemas.find((schema) => schema.schema === selectedSchemaView) ??
    runtimeSchemas[0];

  const createMutation = useMutation({
    mutationFn: (data: Record<string, unknown>) => api.mappings.create(data as never),
    onSuccess: () => {
      invalidateAll();
      setOpen(false);
      toast({ title: "Mapping created", description: "Field mapping added" });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.mappings.delete(id),
    onSuccess: () => {
      invalidateAll();
      toast({ title: "Mapping removed" });
    },
  });

  const toggleMutation = useMutation({
    mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) =>
      api.mappings.update(id, { isActive } as never),
    onSuccess: () => invalidateAll(),
  });

  const copyMutation = useMutation({
    mutationFn: () => api.mappings.copyToVersion(copyApp, copyFrom, copyTo),
    onSuccess: (result) => {
      invalidateAll();
      setCopyOpen(false);
      toast({ title: "Mappings copied", description: `${result.length} mappings carried to v${copyTo}` });
    },
    onError: (err: Error) => {
      toast({ title: "Error", description: err.message, variant: "destructive" });
    },
  });

  function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    createMutation.mutate({
      applicationId: selectedApp,
      version: formVersion,
      sourceTable: formData.get("sourceTable") as string,
      sourceField: formData.get("sourceField") as string,
      sourceType: formData.get("sourceType") as string,
      targetTable: formData.get("targetTable") as string,
      targetField: formData.get("targetField") as string,
      targetType: formData.get("targetType") as string,
      transformRule: (formData.get("transformRule") as string) || null,
      isActive: true,
    });
  }

  return (
    <Layout>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight text-foreground">
            Schema Mapping
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">
            Map each app&apos;s original database fields to the unified central database
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Dialog open={copyOpen} onOpenChange={setCopyOpen}>
            <DialogTrigger asChild>
              <Button data-testid="button-copy-mappings" variant="secondary" className="gap-2">
                <Copy className="w-4 h-4" />
                Copy to Version
              </Button>
            </DialogTrigger>
            <DialogContent className="bg-card border-card-border">
              <DialogHeader>
                <DialogTitle className="font-display">Copy Mappings to New Version</DialogTitle>
              </DialogHeader>
              <p className="text-xs text-muted-foreground mb-4">
                When you update an app in Replit and push a new version, carry the existing field mappings forward so you only need to adjust what changed.
              </p>
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label>Application</Label>
                  <Select value={copyApp} onValueChange={setCopyApp}>
                    <SelectTrigger data-testid="select-copy-app">
                      <SelectValue placeholder="Select app" />
                    </SelectTrigger>
                    <SelectContent>
                      {(apps || []).map((app) => (
                        <SelectItem key={app.id} value={app.id}>{app.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>From Version</Label>
                    <Input data-testid="input-copy-from" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)} placeholder="1.0.0" />
                  </div>
                  <div className="space-y-2">
                    <Label>To Version</Label>
                    <Input data-testid="input-copy-to" value={copyTo} onChange={(e) => setCopyTo(e.target.value)} placeholder="1.1.0" />
                  </div>
                </div>
                <Button
                  data-testid="button-submit-copy"
                  className="w-full"
                  disabled={!copyApp || !copyFrom || !copyTo || copyMutation.isPending}
                  onClick={() => copyMutation.mutate()}
                >
                  {copyMutation.isPending ? "Copying..." : "Copy Mappings"}
                </Button>
              </div>
            </DialogContent>
          </Dialog>

          <Dialog open={open} onOpenChange={setOpen}>
            <DialogTrigger asChild>
              <Button data-testid="button-add-mapping" className="gap-2">
                <Plus className="w-4 h-4" />
                Add Mapping
              </Button>
            </DialogTrigger>
            <DialogContent className="bg-card border-card-border max-w-2xl">
              <DialogHeader>
                <DialogTitle className="font-display">Add Field Mapping</DialogTitle>
              </DialogHeader>
              <form onSubmit={handleSubmit} className="space-y-5">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label>Application</Label>
                    <Select value={selectedApp} onValueChange={setSelectedApp}>
                      <SelectTrigger data-testid="select-mapping-app">
                        <SelectValue placeholder="Select app" />
                      </SelectTrigger>
                      <SelectContent>
                        {(apps || []).map((app) => (
                          <SelectItem key={app.id} value={app.id}>{app.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Version</Label>
                    <Input data-testid="input-mapping-version" value={formVersion} onChange={(e) => setFormVersion(e.target.value)} placeholder="1.0.0" required />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-6">
                  <div className="space-y-3 p-4 rounded-lg bg-muted/30 border border-card-border">
                    <div className="flex items-center gap-2 mb-2">
                      <Table2 className="w-4 h-4 text-terminal-amber" />
                      <span className="text-xs font-mono text-muted-foreground uppercase tracking-wider">Source (App DB)</span>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="sourceTable">Table</Label>
                      <Input data-testid="input-source-table" id="sourceTable" name="sourceTable" placeholder="customers" required />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="sourceField">Field</Label>
                      <Input data-testid="input-source-field" id="sourceField" name="sourceField" placeholder="email" required />
                    </div>
                    <div className="space-y-2">
                      <Label>Type</Label>
                      <Select name="sourceType" defaultValue="text">
                        <SelectTrigger data-testid="select-source-type">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {FIELD_TYPES.map((fieldType) => (
                            <SelectItem key={fieldType} value={fieldType}>{fieldType}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  <div className="space-y-3 p-4 rounded-lg bg-primary/5 border border-primary/20">
                    <div className="flex items-center gap-2 mb-2">
                      <Columns3 className="w-4 h-4 text-primary" />
                      <span className="text-xs font-mono text-primary uppercase tracking-wider">Target (Central DB)</span>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="targetTable">Table</Label>
                      <Input data-testid="input-target-table" id="targetTable" name="targetTable" placeholder="contacts" required />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor="targetField">Field</Label>
                      <Input data-testid="input-target-field" id="targetField" name="targetField" placeholder="email_address" required />
                    </div>
                    <div className="space-y-2">
                      <Label>Type</Label>
                      <Select name="targetType" defaultValue="text">
                        <SelectTrigger data-testid="select-target-type">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {FIELD_TYPES.map((fieldType) => (
                            <SelectItem key={fieldType} value={fieldType}>{fieldType}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="transformRule">Transform Rule (optional)</Label>
                  <Input data-testid="input-transform-rule" id="transformRule" name="transformRule" placeholder="LOWER(value), CAST(value AS integer), CONCAT(first, ' ', last)" />
                  <p className="text-[10px] text-muted-foreground font-mono">
                    SQL expression to transform the value during migration. Use &quot;value&quot; as placeholder for the source field.
                  </p>
                </div>

                <Button data-testid="button-submit-mapping" type="submit" className="w-full" disabled={createMutation.isPending || !selectedApp}>
                  {createMutation.isPending ? "Adding..." : "Add Field Mapping"}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="bg-card border border-card-border rounded-xl p-5 mb-6">
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 rounded-lg bg-terminal-amber/10 flex items-center justify-center flex-shrink-0">
            <TableProperties className="w-5 h-5 text-terminal-amber" />
          </div>
          <div>
            <h3 className="font-display text-sm font-semibold text-foreground mb-1">How Schema Mapping Works</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              Each of your apps has its own database tables and field names. When consolidating into a single central database,
              this lookup table defines how original fields map to the unified schema. Mappings are versioned, so when a new app
              version ships you can copy the last mapping set forward and adjust only what changed.
            </p>
          </div>
        </div>
      </div>

      <div className="bg-card border border-card-border rounded-xl p-5 mb-6">
        <div className="flex items-start justify-between gap-4 mb-4">
          <div>
            <h3 className="font-display text-sm font-semibold text-foreground">Live Schema Explorer</h3>
            <p className="text-xs text-muted-foreground mt-1">
              Table and column details are read directly from PostgreSQL for the configured runtime, shared identity, and CareDeploy schemas.
            </p>
          </div>
          <Select value={selectedSchemaView} onValueChange={setSelectedSchemaView}>
            <SelectTrigger className="w-56">
              <SelectValue placeholder="Select schema" />
            </SelectTrigger>
            <SelectContent>
              {runtimeSchemas.map((schema) => {
                const label = "name" in schema ? schema.name : schema.label;
                return (
                  <SelectItem key={schema.schema} value={schema.schema}>
                    {label} ({schema.schema})
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>

        {runtimeLoading ? (
          <div className="space-y-3">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="h-20 bg-muted/30 border border-card-border rounded-xl animate-pulse" />
            ))}
          </div>
        ) : !selectedRuntimeSchema ? (
          <div className="rounded-xl border border-card-border bg-muted/20 p-8 text-center">
            <TableProperties className="w-10 h-10 text-muted-foreground mx-auto mb-3" strokeWidth={1.4} />
            <p className="text-sm text-muted-foreground">No runtime schema details detected yet.</p>
          </div>
        ) : (
          <div>
            <div className="flex flex-wrap gap-2 mb-4">
              <Badge variant="outline" className="text-xs">{selectedRuntimeSchema.schema}</Badge>
              <Badge variant="outline" className="text-xs">{selectedRuntimeSchema.database}</Badge>
              <Badge variant="outline" className="text-xs">{selectedRuntimeSchema.tableCount} tables</Badge>
              <Badge variant="outline" className="text-xs">{selectedRuntimeSchema.columnCount} columns</Badge>
              {"port" in selectedRuntimeSchema && selectedRuntimeSchema.port ? (
                <Badge variant="outline" className="text-xs">port {selectedRuntimeSchema.port}</Badge>
              ) : null}
              {"relatedSchemas" in selectedRuntimeSchema
                ? selectedRuntimeSchema.relatedSchemas.map((schema) => (
                  <Badge key={`${selectedRuntimeSchema.schema}-${schema}`} variant="outline" className="text-xs">
                    related {schema}
                  </Badge>
                ))
                : null}
            </div>

            <Accordion type="single" collapsible className="w-full">
              {selectedRuntimeSchema.tables.map((table) => (
                <AccordionItem
                  key={`${selectedRuntimeSchema.schema}-${table.name}`}
                  value={`${selectedRuntimeSchema.schema}-${table.name}`}
                  className="border-card-border"
                >
                  <AccordionTrigger className="hover:no-underline">
                    <div className="flex items-center justify-between w-full pr-4 gap-4">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center flex-shrink-0">
                          <Table2 className="w-4 h-4 text-primary" strokeWidth={1.8} />
                        </div>
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-foreground font-mono">{table.name}</p>
                          <p className="text-xs text-muted-foreground">{table.columnCount} columns</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-2 justify-end">
                        {table.primaryKeys.length > 0 ? table.primaryKeys.map((primaryKey) => (
                          <Badge key={`${table.name}-${primaryKey}`} variant="outline" className="text-[10px]">
                            pk {primaryKey}
                          </Badge>
                        )) : (
                          <Badge variant="outline" className="text-[10px]">no primary key</Badge>
                        )}
                      </div>
                    </div>
                  </AccordionTrigger>
                  <AccordionContent>
                    <div className="rounded-xl border border-card-border overflow-hidden">
                      <div className="grid grid-cols-[1.2fr_1fr_auto_1.2fr] gap-x-4 px-4 py-2 border-b border-card-border/60 text-[10px] font-mono uppercase tracking-wider text-muted-foreground">
                        <span>Column</span>
                        <span>Type</span>
                        <span>Null</span>
                        <span>Default / Key</span>
                      </div>
                      <div className="divide-y divide-card-border/60">
                        {table.columns.map((column) => (
                          <div
                            key={`${table.name}-${column.name}`}
                            className="grid grid-cols-[1.2fr_1fr_auto_1.2fr] gap-x-4 px-4 py-3 items-center"
                          >
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-sm font-mono text-foreground truncate">{column.name}</span>
                              {column.isPrimaryKey ? (
                                <Badge variant="outline" className="text-[10px] border-primary/30 text-primary">pk</Badge>
                              ) : null}
                            </div>
                            <span className="text-xs font-mono text-muted-foreground">{column.dataType}</span>
                            <span className="text-xs font-mono text-muted-foreground">
                              {column.isNullable ? "yes" : "no"}
                            </span>
                            <span className="text-xs font-mono text-muted-foreground truncate">
                              {column.isPrimaryKey ? "primary key" : formatDefaultValue(column.defaultValue)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </AccordionContent>
                </AccordionItem>
              ))}
            </Accordion>
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 mb-6">
        <Filter className="w-4 h-4 text-muted-foreground" />
        <Select value={filterApp} onValueChange={(value) => { setFilterApp(value); setFilterVersion("all"); }}>
          <SelectTrigger data-testid="filter-app" className="w-48">
            <SelectValue placeholder="All apps" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Applications</SelectItem>
            {(apps || []).map((app) => (
              <SelectItem key={app.id} value={app.id}>{app.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={filterVersion} onValueChange={setFilterVersion}>
          <SelectTrigger data-testid="filter-version" className="w-36">
            <SelectValue placeholder="All versions" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Versions</SelectItem>
            {appVersions.map((version) => (
              <SelectItem key={version} value={version}>v{version}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <span className="text-xs text-muted-foreground font-mono ml-auto">
          {filteredMappings.length} mapping{filteredMappings.length !== 1 ? "s" : ""}
        </span>
      </div>

      {isLoading ? (
        <div className="space-y-4">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-32 bg-card border border-card-border rounded-xl animate-pulse" />
          ))}
        </div>
      ) : filteredMappings.length === 0 ? (
        <div className="bg-card border border-card-border rounded-xl p-16 text-center">
          <TableProperties className="w-12 h-12 text-muted-foreground mx-auto mb-4" strokeWidth={1.2} />
          <h3 className="font-display text-lg font-semibold text-foreground mb-2">No schema mappings yet</h3>
          <p className="text-sm text-muted-foreground max-w-md mx-auto">
            Add field mappings to define how each app&apos;s database tables and columns translate to your central unified database.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {Object.entries(groupedByTable).map(([tableKey, mappings]) => {
            const [sourceTable, targetTable] = tableKey.split(" -> ");
            const appName = appMap.get(mappings[0].applicationId)?.name || "Unknown";
            const version = mappings[0].version;

            return (
              <div
                key={tableKey + mappings[0].applicationId + version}
                className="bg-card border border-card-border rounded-xl overflow-hidden animate-slide-up"
              >
                <div className="px-5 py-3 border-b border-card-border flex items-center gap-3">
                  <div className="flex items-center gap-2 flex-1 min-w-0">
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono uppercase tracking-wider bg-terminal-amber/10 text-terminal-amber">
                      {appName}
                    </span>
                    <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-muted text-muted-foreground">
                      v{version}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 text-sm">
                    <span className="font-mono text-terminal-amber font-medium">{sourceTable}</span>
                    <ArrowRight className="w-4 h-4 text-muted-foreground" />
                    <span className="font-mono text-primary font-medium">{targetTable}</span>
                  </div>
                </div>

                <div className="grid grid-cols-[1fr_auto_1fr_auto_auto_auto] gap-x-4 px-5 py-2 border-b border-card-border/50 text-[10px] font-mono text-muted-foreground uppercase tracking-wider">
                  <span>Source Field</span>
                  <span></span>
                  <span>Target Field</span>
                  <span>Transform</span>
                  <span>Active</span>
                  <span></span>
                </div>

                <div className="divide-y divide-card-border/50">
                  {mappings.map((mapping) => (
                    <div
                      key={mapping.id}
                      data-testid={`row-mapping-${mapping.id}`}
                      className="grid grid-cols-[1fr_auto_1fr_auto_auto_auto] gap-x-4 px-5 py-2.5 items-center hover:bg-muted/20 transition-colors"
                    >
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-mono text-foreground">{mapping.sourceField}</span>
                        <span className="text-[10px] font-mono text-muted-foreground px-1.5 py-0.5 rounded bg-muted">{mapping.sourceType}</span>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-muted-foreground" />
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-mono text-foreground">{mapping.targetField}</span>
                        <span className="text-[10px] font-mono text-primary/70 px-1.5 py-0.5 rounded bg-primary/5">{mapping.targetType}</span>
                      </div>
                      <div className="w-36">
                        {mapping.transformRule ? (
                          <span className="text-[10px] font-mono text-terminal-cyan bg-terminal-cyan/10 px-2 py-0.5 rounded truncate block">
                            {mapping.transformRule}
                          </span>
                        ) : (
                          <span className="text-[10px] text-muted-foreground">direct</span>
                        )}
                      </div>
                      <Switch
                        data-testid={`switch-mapping-${mapping.id}`}
                        checked={mapping.isActive}
                        onCheckedChange={(isActive) => toggleMutation.mutate({ id: mapping.id, isActive })}
                        className="scale-75"
                      />
                      <Button
                        data-testid={`button-delete-mapping-${mapping.id}`}
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7 text-muted-foreground hover:text-destructive"
                        onClick={() => deleteMutation.mutate(mapping.id)}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </Button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Layout>
  );
}
