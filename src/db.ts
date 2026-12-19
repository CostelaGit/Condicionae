import initSqlJs, { type Database as SqlJsDatabase } from "sql.js";
import { mkdirSync, readFileSync, existsSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

export type Row = Record<string, unknown>;

const dataDir = resolve("data");
mkdirSync(dataDir, { recursive: true });
const databaseFile = resolve(dataDir, "condicionae.sqlite");

export let db: SqlJsDatabase;

export async function initDatabase(): Promise<SqlJsDatabase> {
  const SQL = await initSqlJs();
  db = existsSync(databaseFile)
    ? new SQL.Database(readFileSync(databaseFile))
    : new SQL.Database();

  db.run(`
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS maintainers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      legal_name TEXT,
      trade_name TEXT,
      cnpj TEXT,
      state_registration TEXT,
      address TEXT,
      phone TEXT,
      email TEXT,
      brand_name TEXT,
      document_code TEXT,
      document_revision TEXT,
      logo_path TEXT
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('admin','technician','technical_responsible')),
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS technical_responsibles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      maintainer_id INTEGER,
      name TEXT NOT NULL,
      professional_record TEXT,
      council TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (maintainer_id) REFERENCES maintainers(id)
    );

    CREATE TABLE IF NOT EXISTS clients (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      cnpj TEXT,
      state_registration TEXT,
      phone TEXT,
      email TEXT,
      notes TEXT,
      logo_path TEXT,
      logo_mime_type TEXT,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS installations (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      address TEXT,
      neighborhood TEXT,
      city TEXT,
      state TEXT,
      zip_code TEXT,
      contact_name TEXT,
      phone TEXT,
      email TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (client_id) REFERENCES clients(id)
    );

    CREATE TABLE IF NOT EXISTS equipment_types (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS periods (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      interval_value INTEGER,
      interval_unit TEXT CHECK(interval_unit IN ('day','week','month','year')),
      active INTEGER NOT NULL DEFAULT 1,
      UNIQUE(name)
    );

    CREATE TABLE IF NOT EXISTS scope_versions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_type_id INTEGER NOT NULL,
      period_id INTEGER NOT NULL,
      name TEXT,
      valid_from TEXT NOT NULL,
      valid_until TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (equipment_type_id) REFERENCES equipment_types(id),
      FOREIGN KEY (period_id) REFERENCES periods(id)
    );

    CREATE TABLE IF NOT EXISTS scope_actions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      scope_version_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      instruction TEXT,
      category TEXT NOT NULL DEFAULT 'Geral',
      requires_measurement INTEGER NOT NULL DEFAULT 0,
      measurement_unit TEXT,
      allow_na INTEGER NOT NULL DEFAULT 1,
      display_order INTEGER NOT NULL DEFAULT 0,
      active INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (scope_version_id) REFERENCES scope_versions(id)
    );

    CREATE TABLE IF NOT EXISTS equipment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      installation_id INTEGER NOT NULL,
      equipment_type_id INTEGER NOT NULL,
      tag TEXT NOT NULL,
      environment TEXT,
      model TEXT,
      manufacturer TEXT,
      capacity TEXT,
      refrigerant TEXT,
      installed_at TEXT,
      observations TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      UNIQUE(installation_id, tag),
      FOREIGN KEY (installation_id) REFERENCES installations(id),
      FOREIGN KEY (equipment_type_id) REFERENCES equipment_types(id)
    );

    CREATE TABLE IF NOT EXISTS equipment_scope_exceptions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      equipment_id INTEGER NOT NULL,
      scope_version_id INTEGER NOT NULL,
      valid_from TEXT NOT NULL,
      valid_until TEXT,
      FOREIGN KEY (equipment_id) REFERENCES equipment(id),
      FOREIGN KEY (scope_version_id) REFERENCES scope_versions(id)
    );

    CREATE TABLE IF NOT EXISTS maintenance_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      installation_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      valid_from TEXT NOT NULL,
      valid_until TEXT,
      initial_visit_date TEXT,
      active INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (installation_id) REFERENCES installations(id)
    );

    CREATE TABLE IF NOT EXISTS planned_tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER NOT NULL,
      equipment_id INTEGER NOT NULL,
      period_id INTEGER NOT NULL,
      due_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','completed','cancelled')),
      visit_id INTEGER,
      FOREIGN KEY (plan_id) REFERENCES maintenance_plans(id),
      FOREIGN KEY (equipment_id) REFERENCES equipment(id),
      FOREIGN KEY (period_id) REFERENCES periods(id)
    );

    CREATE TABLE IF NOT EXISTS visits (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER,
      installation_id INTEGER NOT NULL,
      visit_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','completed','approved')),
      active INTEGER NOT NULL DEFAULT 1,
      technician_id INTEGER,
      notes TEXT,
      completed_at TEXT,
      FOREIGN KEY (plan_id) REFERENCES maintenance_plans(id),
      FOREIGN KEY (installation_id) REFERENCES installations(id),
      FOREIGN KEY (technician_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS visit_equipment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visit_id INTEGER NOT NULL,
      equipment_id INTEGER NOT NULL,
      FOREIGN KEY (visit_id) REFERENCES visits(id),
      FOREIGN KEY (equipment_id) REFERENCES equipment(id),
      UNIQUE(visit_id, equipment_id)
    );

    CREATE TABLE IF NOT EXISTS visit_responses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visit_id INTEGER NOT NULL,
      equipment_id INTEGER NOT NULL,
      action_id INTEGER,
      action_snapshot TEXT NOT NULL,
      scope_snapshot TEXT NOT NULL,
      answer TEXT CHECK(answer IN ('yes','no','na')),
      measurement TEXT,
      observation TEXT,
      FOREIGN KEY (visit_id) REFERENCES visits(id),
      FOREIGN KEY (equipment_id) REFERENCES equipment(id)
    );

    CREATE TABLE IF NOT EXISTS attachments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visit_id INTEGER NOT NULL,
      equipment_id INTEGER,
      file_name TEXT NOT NULL,
      file_path TEXT NOT NULL,
      mime_type TEXT,
      caption TEXT,
      FOREIGN KEY (visit_id) REFERENCES visits(id),
      FOREIGN KEY (equipment_id) REFERENCES equipment(id)
    );

    CREATE TABLE IF NOT EXISTS emitted_documents (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      document_type TEXT NOT NULL CHECK(document_type IN ('pmoc','maintenance_report')),
      reference_id INTEGER NOT NULL,
      revision INTEGER NOT NULL DEFAULT 1,
      emitted_at TEXT NOT NULL,
      file_path TEXT NOT NULL,
      snapshot_json TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      UNIQUE(document_type, reference_id, revision)
    );
  `);

  const responsibleColumns = getAll("PRAGMA table_info(technical_responsibles)");
  if (!responsibleColumns.some((column) => column.name === "active")) {
    db.run("ALTER TABLE technical_responsibles ADD COLUMN active INTEGER NOT NULL DEFAULT 1");
  }
  const visitColumns = getAll("PRAGMA table_info(visits)");
  if (!visitColumns.some((column) => column.name === "active")) {
    db.run("ALTER TABLE visits ADD COLUMN active INTEGER NOT NULL DEFAULT 1");
  }
  const documentColumns = getAll("PRAGMA table_info(emitted_documents)");
  if (!documentColumns.some((column) => column.name === "active")) {
    db.run("ALTER TABLE emitted_documents ADD COLUMN active INTEGER NOT NULL DEFAULT 1");
  }
  const clientColumns = getAll("PRAGMA table_info(clients)");
  if (!clientColumns.some((column) => column.name === "logo_path")) {
    db.run("ALTER TABLE clients ADD COLUMN logo_path TEXT");
  }
  if (!clientColumns.some((column) => column.name === "logo_mime_type")) {
    db.run("ALTER TABLE clients ADD COLUMN logo_mime_type TEXT");
  }

  seedDatabase();
  persistDatabase();
  return db;
}

function seedDatabase(): void {
  db.run(
    "INSERT OR IGNORE INTO equipment_types (id,name,description) VALUES (1,'Hi-wall','Equipamento split Hi-wall'),(2,'Piso-teto','Equipamento piso-teto'),(3,'Cassete','Equipamento cassete')"
  );
  db.run(
    "INSERT OR IGNORE INTO periods (id,name,interval_value,interval_unit) VALUES (1,'Mensal',1,'month'),(2,'Trimestral',3,'month'),(3,'Semestral',6,'month'),(4,'Anual',12,'month')"
  );
  const scopeCount = getOne("SELECT COUNT(*) AS c FROM scope_versions") as unknown as { c: number };
  if (scopeCount.c === 0) {
    for (const typeId of [1, 2, 3]) {
      for (const periodId of [1, 2, 3, 4]) {
        db.run("INSERT INTO scope_versions (equipment_type_id,period_id,name,valid_from) VALUES (?, ?, ?, date('now'))", [typeId, periodId, "Escopo padrão"]);
        const scopeId = db.exec("SELECT last_insert_rowid() AS id")[0].values[0][0] as number;
        const actions =
          periodId === 1
            ? [
                ["Verificar funcionamento geral", "Geral", 0, "", 1],
                ["Limpeza dos filtros", "Geral", 0, "", 1],
                ["Temperaturas de insuflamento e retorno", "Frigorífica", 1, "°C", 1]
              ]
            : periodId === 2
              ? [
                  ["Verificar conexões elétricas", "Elétrica", 1, "V", 1],
                  ["Limpar filtros e serpentinas", "Geral", 0, "", 1]
                ]
              : periodId === 3
                ? [
                    ["Limpeza completa das serpentinas", "Geral", 0, "", 1],
                    ["Verificar corrente elétrica", "Elétrica", 1, "A", 1]
                  ]
                : [
                    ["Inspeção técnica geral", "Geral", 0, "", 1],
                    ["Verificar pressões de operação", "Frigorífica", 1, "bar", 1]
                  ];
        actions.forEach((action, index) => {
          db.run(
            "INSERT INTO scope_actions (scope_version_id,name,category,requires_measurement,measurement_unit,allow_na,display_order) VALUES (?,?,?,?,?,?,?)",
            [scopeId, action[0], action[1], action[2], action[3], action[4], index]
          );
        });
      }
    }
  }
}

export function persistDatabase(): void {
  writeFileSync(databaseFile, Buffer.from(db.export()));
}

export function getAll(sql: string, params: unknown[] = []): Row[] {
  const stmt = db.prepare(sql);
  stmt.bind(params as (string | number | Uint8Array | null)[]);
  const rows: Row[] = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

export function getOne(sql: string, params: unknown[] = []): Row | undefined {
  return getAll(sql, params)[0];
}

export function run(sql: string, params: unknown[] = []): number {
  db.run(sql, params as (string | number | Uint8Array | null)[]);
  const result = getOne("SELECT last_insert_rowid() AS id");
  persistDatabase();
  return Number(result?.id ?? 0);
}
