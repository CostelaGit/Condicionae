import express, { type Request, type Response } from "express";
import multer from "multer";
import { mkdirSync, unlinkSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { initDatabase, getAll, getOne, run, persistDatabase } from "./db.ts";
import { buildDueDates, toIsoDate, nextDueDate, type Period } from "./business.ts";
import { generatePdf } from "./pdf.ts";

const app = express();
app.use(express.json({ limit: "10mb" }));
mkdirSync(resolve("uploads"), { recursive: true });
mkdirSync(resolve("documents"), { recursive: true });
const clientLogoDir = resolve("uploads", "client-logos");
mkdirSync(clientLogoDir, { recursive: true });

const upload = multer({ dest: resolve("uploads"), limits: { fileSize: 10 * 1024 * 1024 } });
const logoMimeTypes = new Map([
  ["image/png", "png"],
  ["image/jpeg", "jpg"],
  ["image/webp", "webp"]
]);
const clientLogoUpload = multer({
  storage: multer.diskStorage({
    destination: clientLogoDir,
    filename: (_req, file, callback) => callback(null, `${randomUUID()}.${logoMimeTypes.get(file.mimetype) || "bin"}`)
  }),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, callback) => {
    if (!logoMimeTypes.has(file.mimetype)) {
      callback(new Error("Formato de logo inválido. Use PNG, JPEG ou WebP."));
      return;
    }
    callback(null, true);
  }
});

await initDatabase();
app.use(express.static(resolve("public")));

function text(value: unknown): string | null {
  return value === undefined || value === null || value === "" ? null : String(value);
}

function requireText(value: unknown, label: string): string {
  const result = text(value);
  if (!result) throw new Error(`${label} é obrigatório.`);
  return result;
}

app.use((req, _res, next) => {
  if (req.path.startsWith("/api/") && req.method !== "GET") {
    // The MVP exposes role-aware controls in the UI. A production deployment must add server-side authentication.
  }
  next();
});

app.get("/api/summary", (_req, res) => {
  res.json({
    counts: {
      clients: getOne("SELECT COUNT(*) AS c FROM clients")?.c ?? 0,
      installations: getOne("SELECT COUNT(*) AS c FROM installations")?.c ?? 0,
      equipment: getOne("SELECT COUNT(*) AS c FROM equipment")?.c ?? 0,
      visits: getOne("SELECT COUNT(*) AS c FROM visits")?.c ?? 0
    },
    overdueTasks: getAll(
      `SELECT pt.*, e.tag, i.name AS installation_name
       FROM planned_tasks pt
       JOIN equipment e ON e.id = pt.equipment_id
       JOIN maintenance_plans mp ON mp.id = pt.plan_id
       JOIN installations i ON i.id = mp.installation_id
       WHERE pt.status='pending' AND pt.due_date < date('now')`
    )
  });
});

app.get("/api/maintainers", (_req, res) => res.json(getAll("SELECT * FROM maintainers")));
app.post("/api/maintainers", (req, res) => {
  const existing = getOne("SELECT id FROM maintainers");
  const fields = [
    "legal_name","trade_name","cnpj","state_registration","address","phone","email","brand_name","document_code","document_revision","logo_path"
  ] as const;
  if (existing) {
    const sets = fields.map((field) => `${field}=?`).join(",");
    run(`UPDATE maintainers SET ${sets} WHERE id=?`, [...fields.map((field) => text(req.body[field])), existing.id]);
  } else {
    run(
      "INSERT INTO maintainers (legal_name,trade_name,cnpj,state_registration,address,phone,email,brand_name,document_code,document_revision,logo_path) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      fields.map((field) => text(req.body[field]))
    );
  }
  res.json({ ok: true, maintainer: getOne("SELECT * FROM maintainers") });
});

app.get("/api/users", (_req, res) => res.json(getAll("SELECT id,name,email,role,active FROM users")));
app.post("/api/users", (req, res) => {
  const password = requireText(req.body.password, "Senha");
  const id = run(
    "INSERT INTO users (name,email,password_hash,role,active) VALUES (?,?,?,?,?)",
    [requireText(req.body.name, "Nome"), requireText(req.body.email, "E-mail"), createHash("sha256").update(password).digest("hex"), req.body.role || "technician", req.body.active ?? 1]
  );
  res.status(201).json(getOne("SELECT id,name,email,role,active FROM users WHERE id=?", [id]));
});
app.patch("/api/users/:id/status", (req, res) => {
  const id = Number(req.params.id);
  const active = req.body.active ? 1 : 0;
  run("UPDATE users SET active=? WHERE id=?", [active, id]);
  res.json(getOne("SELECT id,name,email,role,active FROM users WHERE id=?", [id]));
});
app.delete("/api/users/:id", (req, res) => {
  const id = Number(req.params.id);
  const visit = getOne("SELECT id FROM visits WHERE technician_id=? LIMIT 1", [id]);
  if (visit) {
    return res.status(409).json({ error: "Usuário não pode ser excluído porque possui visitas vinculadas. Use desativar." });
  }
  run("DELETE FROM users WHERE id=?", [id]);
  res.json({ ok: true });
});

app.get("/api/technical-responsibles", (_req, res) => res.json(getAll("SELECT * FROM technical_responsibles")));
app.post("/api/technical-responsibles", (req, res) => {
  const maintainer = getOne("SELECT id FROM maintainers");
  const id = run(
    "INSERT INTO technical_responsibles (maintainer_id,name,professional_record,council,active) VALUES (?,?,?,?,1)",
    [maintainer?.id ?? null, requireText(req.body.name, "Nome"), text(req.body.professional_record), text(req.body.council)]
  );
  res.status(201).json(getOne("SELECT * FROM technical_responsibles WHERE id=?", [id]));
});
app.patch("/api/technical-responsibles/:id/status", (req, res) => {
  const id = Number(req.params.id);
  run("UPDATE technical_responsibles SET active=? WHERE id=?", [req.body.active ? 1 : 0, id]);
  res.json(getOne("SELECT * FROM technical_responsibles WHERE id=?", [id]));
});
app.delete("/api/technical-responsibles/:id", (req, res) => {
  const id = Number(req.params.id);
  run("DELETE FROM technical_responsibles WHERE id=?", [id]);
  res.json({ ok: true });
});

app.get("/api/clients", (_req, res) => res.json(getAll("SELECT * FROM clients").map((client) => ({
  ...client,
  logo_url: client.logo_path ? `/api/clients/${client.id}/logo` : null,
  logo_path: undefined
}))));
app.get("/api/clients/:id/logo", (req, res) => {
  const client = getOne("SELECT logo_path,logo_mime_type FROM clients WHERE id=?", [Number(req.params.id)]);
  if (!client?.logo_path || !existsSync(String(client.logo_path))) {
    return res.status(404).json({ error: "Este cliente não possui logo cadastrado." });
  }
  res.type(String(client.logo_mime_type || "application/octet-stream"));
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.sendFile(resolve(String(client.logo_path)));
});
app.post("/api/clients", clientLogoUpload.single("logo"), (req, res) => {
  const id = run(
    "INSERT INTO clients (name,cnpj,state_registration,phone,email,notes,logo_path,logo_mime_type,active) VALUES (?,?,?,?,?,?,?,?,?)",
    [requireText(req.body.name, "Nome"), text(req.body.cnpj), text(req.body.state_registration), text(req.body.phone), text(req.body.email), text(req.body.notes), req.file?.path ?? null, req.file?.mimetype ?? null, req.body.active ?? 1]
  );
  res.status(201).json({
    ...getOne("SELECT * FROM clients WHERE id=?", [id]),
    logo_url: req.file ? `/api/clients/${id}/logo` : null,
    logo_path: undefined
  });
});
app.post("/api/clients/:id/logo", clientLogoUpload.single("logo"), (req, res) => {
  const id = Number(req.params.id);
  const client = getOne("SELECT logo_path FROM clients WHERE id=?", [id]);
  if (!client) {
    if (req.file) unlinkSync(req.file.path);
    return res.status(404).json({ error: "Cliente não encontrado." });
  }
  if (!req.file) return res.status(400).json({ error: "Selecione uma imagem para o logo." });
  run("UPDATE clients SET logo_path=?,logo_mime_type=? WHERE id=?", [req.file.path, req.file.mimetype, id]);
  if (client.logo_path && existsSync(String(client.logo_path))) unlinkSync(String(client.logo_path));
  res.json({ ok: true, logo_url: `/api/clients/${id}/logo` });
});

app.put("/api/clients/:id", (req, res) => {
  const id = Number(req.params.id);
  run("UPDATE clients SET name=?,cnpj=?,state_registration=?,phone=?,email=?,notes=?,active=? WHERE id=?", [
    requireText(req.body.name, "Nome"), text(req.body.cnpj), text(req.body.state_registration), text(req.body.phone), text(req.body.email), text(req.body.notes), req.body.active ?? 1, id
  ]);
  res.json(getOne("SELECT * FROM clients WHERE id=?", [id]));
});
app.patch("/api/clients/:id/status", (req, res) => {
  const id = Number(req.params.id);
  const active = req.body.active ? 1 : 0;
  run("UPDATE clients SET active=? WHERE id=?", [active, id]);
  run("UPDATE installations SET active=? WHERE client_id=?", [active, id]);
  res.json(getOne("SELECT * FROM clients WHERE id=?", [id]));
});
app.delete("/api/clients/:id", (req, res) => {
  const id = Number(req.params.id);
  const references = getOne(
    `SELECT COUNT(*) AS c FROM installations i
     LEFT JOIN equipment e ON e.installation_id=i.id
     LEFT JOIN visits v ON v.installation_id=i.id
     LEFT JOIN maintenance_plans mp ON mp.installation_id=i.id
     WHERE i.client_id=?`,
    [id]
  );
  if (Number(references?.c ?? 0) > 0) {
    return res.status(409).json({ error: "Cliente não pode ser excluído porque possui instalações ou histórico. Use desativar." });
  }
  const client = getOne("SELECT logo_path FROM clients WHERE id=?", [id]);
  run("DELETE FROM clients WHERE id=?", [id]);
  if (client?.logo_path && existsSync(String(client.logo_path))) unlinkSync(String(client.logo_path));
  res.json({ ok: true });
});

app.get("/api/installations", (req, res) => {
  const clientId = req.query.client_id;
  const params = clientId ? [Number(clientId)] : [];
  const sql = clientId
    ? "SELECT i.*, c.name AS client_name FROM installations i JOIN clients c ON c.id=i.client_id WHERE i.client_id=? AND i.active=1"
    : "SELECT i.*, c.name AS client_name FROM installations i JOIN clients c ON c.id=i.client_id WHERE i.active=1";
  res.json(getAll(sql, params));
});
app.post("/api/installations", (req, res) => {
  const id = run(
    "INSERT INTO installations (client_id,name,address,neighborhood,city,state,zip_code,contact_name,phone,email,active) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    [Number(requireText(req.body.client_id, "Cliente")), requireText(req.body.name, "Nome da instalação"), text(req.body.address), text(req.body.neighborhood), text(req.body.city), text(req.body.state), text(req.body.zip_code), text(req.body.contact_name), text(req.body.phone), text(req.body.email), req.body.active ?? 1]
  );
  res.status(201).json(getOne("SELECT * FROM installations WHERE id=?", [id]));
});

app.get("/api/equipment-types", (_req, res) => res.json(getAll("SELECT * FROM equipment_types WHERE active=1")));
app.post("/api/equipment-types", (req, res) => {
  const id = run("INSERT INTO equipment_types (name,description,active) VALUES (?,?,?)", [requireText(req.body.name, "Nome"), text(req.body.description), req.body.active ?? 1]);
  res.status(201).json(getOne("SELECT * FROM equipment_types WHERE id=?", [id]));
});
app.put("/api/equipment-types/:id", (req, res) => {
  const id = Number(req.params.id);
  run("UPDATE equipment_types SET name=?,description=?,active=? WHERE id=?", [requireText(req.body.name, "Nome"), text(req.body.description), req.body.active ?? 1, id]);
  res.json(getOne("SELECT * FROM equipment_types WHERE id=?", [id]));
});

app.get("/api/periods", (_req, res) => res.json(getAll("SELECT * FROM periods WHERE active=1")));
app.post("/api/periods", (req, res) => {
  const value = req.body.interval_value === null || req.body.interval_value === "" ? null : Number(req.body.interval_value);
  const unit = text(req.body.interval_unit);
  if (value !== null && (!Number.isInteger(value) || value <= 0)) throw new Error("O intervalo deve ser inteiro e maior que zero.");
  const id = run("INSERT INTO periods (name,interval_value,interval_unit,active) VALUES (?,?,?,?)", [requireText(req.body.name, "Nome"), value, unit, req.body.active ?? 1]);
  res.status(201).json(getOne("SELECT * FROM periods WHERE id=?", [id]));
});
app.put("/api/periods/:id", (req, res) => {
  const id = Number(req.params.id);
  const value = req.body.interval_value === null || req.body.interval_value === "" ? null : Number(req.body.interval_value);
  run("UPDATE periods SET name=?,interval_value=?,interval_unit=?,active=? WHERE id=?", [requireText(req.body.name, "Nome"), value, text(req.body.interval_unit), req.body.active ?? 1, id]);
  res.json(getOne("SELECT * FROM periods WHERE id=?", [id]));
});

app.get("/api/scopes", (req, res) => {
  const typeId = req.query.equipment_type_id;
  const periodId = req.query.period_id;
  let sql = `SELECT sv.*, et.name AS equipment_type_name, p.name AS period_name
    FROM scope_versions sv
    JOIN equipment_types et ON et.id=sv.equipment_type_id
    JOIN periods p ON p.id=sv.period_id
    WHERE sv.active=1`;
  const params: unknown[] = [];
  if (typeId) { sql += " AND sv.equipment_type_id=?"; params.push(Number(typeId)); }
  if (periodId) { sql += " AND sv.period_id=?"; params.push(Number(periodId)); }
  const scopes = getAll(sql, params).map((scope) => ({
    ...scope,
    actions: getAll("SELECT * FROM scope_actions WHERE scope_version_id=? ORDER BY display_order,id", [Number(scope.id)])
  }));
  res.json(scopes);
});

app.post("/api/scopes", (req, res) => {
  const id = run(
    "INSERT INTO scope_versions (equipment_type_id,period_id,name,valid_from,valid_until,active) VALUES (?,?,?,?,?,?)",
    [Number(requireText(req.body.equipment_type_id, "Tipo")), Number(requireText(req.body.period_id, "Periodicidade")), text(req.body.name), requireText(req.body.valid_from, "Vigência inicial"), text(req.body.valid_until), req.body.active ?? 1]
  );
  res.status(201).json(getOne("SELECT * FROM scope_versions WHERE id=?", [id]));
});

app.post("/api/scopes/:scopeId/actions", (req, res) => {
  const id = run(
    "INSERT INTO scope_actions (scope_version_id,name,instruction,category,requires_measurement,measurement_unit,allow_na,display_order,active) VALUES (?,?,?,?,?,?,?,?,?)",
    [Number(req.params.scopeId), requireText(req.body.name, "Nome da ação"), text(req.body.instruction), req.body.category || "Geral", req.body.requires_measurement ? 1 : 0, text(req.body.measurement_unit), req.body.allow_na === false ? 0 : 1, Number(req.body.display_order ?? 0), req.body.active ?? 1]
  );
  res.status(201).json(getOne("SELECT * FROM scope_actions WHERE id=?", [id]));
});
app.put("/api/actions/:id", (req, res) => {
  const id = Number(req.params.id);
  run("UPDATE scope_actions SET name=?,instruction=?,category=?,requires_measurement=?,measurement_unit=?,allow_na=?,display_order=?,active=? WHERE id=?", [
    requireText(req.body.name, "Nome da ação"), text(req.body.instruction), req.body.category || "Geral", req.body.requires_measurement ? 1 : 0, text(req.body.measurement_unit), req.body.allow_na === false ? 0 : 1, Number(req.body.display_order ?? 0), req.body.active ?? 1, id
  ]);
  res.json(getOne("SELECT * FROM scope_actions WHERE id=?", [id]));
});
app.patch("/api/actions/:id/status", (req, res) => {
  const id = Number(req.params.id);
  run("UPDATE scope_actions SET active=? WHERE id=?", [req.body.active ? 1 : 0, id]);
  res.json(getOne("SELECT * FROM scope_actions WHERE id=?", [id]));
});
app.delete("/api/actions/:id", (req, res) => {
  const id = Number(req.params.id);
  const response = getOne("SELECT id FROM visit_responses WHERE action_id=?", [id]);
  if (response) {
    return res.status(409).json({ error: "Esta ação possui registros de visita. Desative-a para preservar o histórico." });
  }
  run("DELETE FROM scope_actions WHERE id=?", [id]);
  res.json({ ok: true });
});
app.delete("/api/scopes/:scopeId/actions", (req, res) => {
  const scopeId = Number(req.params.scopeId);
  const responses = getAll(
    `SELECT vr.id FROM visit_responses vr
     JOIN scope_actions sa ON sa.id=vr.action_id
     WHERE sa.scope_version_id=? LIMIT 1`,
    [scopeId]
  );
  if (responses.length) {
    return res.status(409).json({ error: "O escopo possui ações usadas em visitas. Desative individualmente as ações para preservar o histórico." });
  }
  run("DELETE FROM scope_actions WHERE scope_version_id=?", [scopeId]);
  res.json({ ok: true });
});

app.get("/api/equipment", (req, res) => {
  let sql = `SELECT e.*, et.name AS type_name, i.name AS installation_name, c.name AS client_name
    FROM equipment e JOIN equipment_types et ON et.id=e.equipment_type_id
    JOIN installations i ON i.id=e.installation_id JOIN clients c ON c.id=i.client_id
    WHERE 1=1`;
  const params: unknown[] = [];
  if (req.query.installation_id) { sql += " AND e.installation_id=?"; params.push(Number(req.query.installation_id)); }
  res.json(getAll(sql, params));
});
app.post("/api/equipment", (req, res) => {
  const id = run(
    "INSERT INTO equipment (installation_id,equipment_type_id,tag,environment,model,manufacturer,capacity,refrigerant,installed_at,observations,active) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    [Number(requireText(req.body.installation_id, "Instalação")), Number(requireText(req.body.equipment_type_id, "Tipo")), requireText(req.body.tag, "TAG"), text(req.body.environment), text(req.body.model), text(req.body.manufacturer), text(req.body.capacity), text(req.body.refrigerant), text(req.body.installed_at), text(req.body.observations), req.body.active ?? 1]
  );
  res.status(201).json(getOne("SELECT * FROM equipment WHERE id=?", [id]));
});
app.put("/api/equipment/:id", (req, res) => {
  const id = Number(req.params.id);
  run("UPDATE equipment SET installation_id=?,equipment_type_id=?,tag=?,environment=?,model=?,manufacturer=?,capacity=?,refrigerant=?,installed_at=?,observations=?,active=? WHERE id=?", [
    Number(requireText(req.body.installation_id, "Instalação")), Number(requireText(req.body.equipment_type_id, "Tipo")), requireText(req.body.tag, "TAG"), text(req.body.environment), text(req.body.model), text(req.body.manufacturer), text(req.body.capacity), text(req.body.refrigerant), text(req.body.installed_at), text(req.body.observations), req.body.active ?? 1, id
  ]);
  res.json(getOne("SELECT * FROM equipment WHERE id=?", [id]));
});
app.patch("/api/equipment/:id/status", (req, res) => {
  const id = Number(req.params.id);
  run("UPDATE equipment SET active=? WHERE id=?", [req.body.active ? 1 : 0, id]);
  res.json(getOne("SELECT * FROM equipment WHERE id=?", [id]));
});
app.delete("/api/equipment/:id", (req, res) => {
  const id = Number(req.params.id);
  const history =
    getOne("SELECT id FROM visit_equipment WHERE equipment_id=? LIMIT 1", [id]) ||
    getOne("SELECT id FROM planned_tasks WHERE equipment_id=? LIMIT 1", [id]) ||
    getOne("SELECT id FROM visit_responses WHERE equipment_id=? LIMIT 1", [id]) ||
    getOne("SELECT id FROM attachments WHERE equipment_id=? LIMIT 1", [id]);
  if (history) return res.status(409).json({ error: "Equipamento não pode ser excluído porque possui histórico. Use desativar." });
  run("DELETE FROM equipment_scope_exceptions WHERE equipment_id=?", [id]);
  run("DELETE FROM equipment WHERE id=?", [id]);
  res.json({ ok: true });
});

app.post("/api/equipment/:id/scope-exception", (req, res) => {
  const id = run(
    "INSERT INTO equipment_scope_exceptions (equipment_id,scope_version_id,valid_from,valid_until) VALUES (?,?,?,?)",
    [Number(req.params.id), Number(requireText(req.body.scope_version_id, "Versão do escopo")), requireText(req.body.valid_from, "Vigência inicial"), text(req.body.valid_until)]
  );
  res.status(201).json(getOne("SELECT * FROM equipment_scope_exceptions WHERE id=?", [id]));
});

app.get("/api/plans", (_req, res) => res.json(getAll(
  `SELECT mp.*, i.name AS installation_name, c.name AS client_name
   FROM maintenance_plans mp JOIN installations i ON i.id=mp.installation_id JOIN clients c ON c.id=i.client_id`
)));
app.post("/api/plans", (req, res) => {
  const installationId = Number(requireText(req.body.installation_id, "Instalação"));
  const initialDate = requireText(req.body.initial_visit_date || req.body.valid_from, "Data inicial");
  const horizon = text(req.body.horizon_date) || toIsoDate(new Date(new Date().setFullYear(new Date().getFullYear() + 1)));
  const planId = run(
    "INSERT INTO maintenance_plans (installation_id,name,valid_from,valid_until,initial_visit_date,active) VALUES (?,?,?,?,?,?)",
    [installationId, requireText(req.body.name, "Nome"), requireText(req.body.valid_from, "Vigência inicial"), text(req.body.valid_until), initialDate, req.body.active ?? 1]
  );

  const equipment = getAll("SELECT * FROM equipment WHERE installation_id=? AND active=1", [installationId]);
  for (const item of equipment) {
    const periods = getAll(
      `SELECT DISTINCT p.* FROM periods p
       JOIN scope_versions sv ON sv.period_id=p.id
       WHERE p.active=1 AND sv.equipment_type_id=? AND sv.active=1`,
      [Number(item.equipment_type_id)]
    );
    for (const periodRow of periods) {
      const period = periodRow as unknown as Period;
      if (!period.interval_value || !period.interval_unit) continue;
      for (const dueDate of buildDueDates(initialDate, period, horizon)) {
        run("INSERT INTO planned_tasks (plan_id,equipment_id,period_id,due_date,status) VALUES (?,?,?,?,?)",
          [planId, item.id, period.id, dueDate, "pending"]);
      }
    }
  }
  res.status(201).json(getOne("SELECT * FROM maintenance_plans WHERE id=?", [planId]));
});
app.patch("/api/plans/:id/status", (req, res) => {
  const id = Number(req.params.id);
  run("UPDATE maintenance_plans SET active=? WHERE id=?", [req.body.active ? 1 : 0, id]);
  res.json(getOne("SELECT * FROM maintenance_plans WHERE id=?", [id]));
});
app.delete("/api/plans/:id", (req, res) => {
  const id = Number(req.params.id);
  const history =
    getOne("SELECT id FROM visits WHERE plan_id=? LIMIT 1", [id]) ||
    getOne("SELECT id FROM emitted_documents WHERE document_type='pmoc' AND reference_id=? LIMIT 1", [id]);
  if (history) return res.status(409).json({ error: "Plano não pode ser excluído porque possui visitas ou documentos. Use desativar." });
  run("DELETE FROM planned_tasks WHERE plan_id=?", [id]);
  run("DELETE FROM maintenance_plans WHERE id=?", [id]);
  res.json({ ok: true });
});

app.get("/api/plans/:id/tasks", (req, res) => {
  const tasks = getAll(
    `SELECT pt.*, e.tag,e.environment,et.name AS equipment_type,p.name AS period_name,p.interval_value,p.interval_unit
     FROM planned_tasks pt JOIN equipment e ON e.id=pt.equipment_id
     JOIN equipment_types et ON et.id=e.equipment_type_id
     JOIN periods p ON p.id=pt.period_id
     WHERE pt.plan_id=? ORDER BY pt.due_date,e.tag`,
    [Number(req.params.id)]
  );
  res.json(tasks);
});

app.get("/api/visits", (_req, res) => res.json(getAll(
  `SELECT v.*, i.name AS installation_name,c.name AS client_name,u.name AS technician_name
   FROM visits v JOIN installations i ON i.id=v.installation_id JOIN clients c ON c.id=i.client_id
   LEFT JOIN users u ON u.id=v.technician_id ORDER BY v.visit_date DESC,v.id DESC`
)));

app.post("/api/visits", (req, res) => {
  const id = run(
    "INSERT INTO visits (plan_id,installation_id,visit_date,status,technician_id,notes) VALUES (?,?,?,?,?,?)",
    [req.body.plan_id ? Number(req.body.plan_id) : null, Number(requireText(req.body.installation_id, "Instalação")), requireText(req.body.visit_date, "Data da visita"), "draft", req.body.technician_id ? Number(req.body.technician_id) : null, text(req.body.notes)]
  );
  const equipmentIds: number[] = Array.isArray(req.body.equipment_ids) ? req.body.equipment_ids.map(Number) : [];
  for (const equipmentId of equipmentIds) run("INSERT OR IGNORE INTO visit_equipment (visit_id,equipment_id) VALUES (?,?)", [id, equipmentId]);
  res.status(201).json(getOne("SELECT * FROM visits WHERE id=?", [id]));
});

app.put("/api/visits/:id", (req, res) => {
  const id = Number(req.params.id);
  run("UPDATE visits SET plan_id=?,installation_id=?,visit_date=?,status=?,technician_id=?,notes=? WHERE id=?", [
    req.body.plan_id ? Number(req.body.plan_id) : null, Number(requireText(req.body.installation_id, "Instalação")), requireText(req.body.visit_date, "Data da visita"), req.body.status || "draft", req.body.technician_id ? Number(req.body.technician_id) : null, text(req.body.notes), id
  ]);
  if (Array.isArray(req.body.equipment_ids)) {
    dbDeleteVisitEquipment(id);
    for (const equipmentId of req.body.equipment_ids.map(Number)) run("INSERT OR IGNORE INTO visit_equipment (visit_id,equipment_id) VALUES (?,?)", [id, equipmentId]);
  }
  res.json(getOne("SELECT * FROM visits WHERE id=?", [id]));
});
app.patch("/api/visits/:id/status", (req, res) => {
  const id = Number(req.params.id);
  run("UPDATE visits SET active=? WHERE id=?", [req.body.active ? 1 : 0, id]);
  res.json(getOne("SELECT * FROM visits WHERE id=?", [id]));
});
app.delete("/api/visits/:id", (req, res) => {
  const id = Number(req.params.id);
  const history =
    getOne("SELECT id FROM visit_responses WHERE visit_id=? LIMIT 1", [id]) ||
    getOne("SELECT id FROM attachments WHERE visit_id=? LIMIT 1", [id]) ||
    getOne("SELECT id FROM emitted_documents WHERE document_type='maintenance_report' AND reference_id=? LIMIT 1", [id]);
  if (history) return res.status(409).json({ error: "Visita não pode ser excluída porque possui respostas, fotos ou documentos. Use desativar." });
  run("DELETE FROM visit_equipment WHERE visit_id=?", [id]);
  run("DELETE FROM visits WHERE id=?", [id]);
  res.json({ ok: true });
});

function dbDeleteVisitEquipment(visitId: number): void {
  run("DELETE FROM visit_equipment WHERE visit_id=?", [visitId]);
  persistDatabase();
}

app.get("/api/visits/:id/applicable", (req, res) => {
  const visit = getOne("SELECT * FROM visits WHERE id=?", [Number(req.params.id)]);
  if (!visit) return res.status(404).json({ error: "Visita não encontrada." });
  const visitEquipment = getAll(
    `SELECT e.*,et.name AS type_name FROM visit_equipment ve
     JOIN equipment e ON e.id=ve.equipment_id JOIN equipment_types et ON et.id=e.equipment_type_id
     WHERE ve.visit_id=?`,
    [Number(req.params.id)]
  );
  const equipment = visitEquipment.map((item) => {
    const exception = getOne(
      `SELECT sv.*,p.name AS period_name,p.interval_value,p.interval_unit
       FROM equipment_scope_exceptions ese JOIN scope_versions sv ON sv.id=ese.scope_version_id
       JOIN periods p ON p.id=sv.period_id
       WHERE ese.equipment_id=? AND sv.active=1 AND ese.valid_from<=?
       AND (ese.valid_until IS NULL OR ese.valid_until>=?) ORDER BY ese.valid_from DESC LIMIT 1`,
      [item.id, visit.visit_date, visit.visit_date]
    );
    let scopes: Record<string, unknown>[] = [];
    if (exception) {
      scopes = [exception];
    } else {
      scopes = getAll(
        `SELECT sv.*,p.name AS period_name,p.interval_value,p.interval_unit
         FROM scope_versions sv JOIN periods p ON p.id=sv.period_id
         WHERE sv.equipment_type_id=? AND sv.active=1 AND sv.valid_from<=?
         AND (sv.valid_until IS NULL OR sv.valid_until>=?)`,
        [item.equipment_type_id, visit.visit_date, visit.visit_date]
      );
    }
    const scopesWithActions = scopes.map((scope) => ({
      ...scope,
      actions: getAll("SELECT * FROM scope_actions WHERE scope_version_id=? AND active=1 ORDER BY display_order,id", [scope.id])
    }));
    return { ...item, scopes: scopesWithActions };
  });
  res.json({ visit, equipment });
});

app.put("/api/visits/:id/responses", (req, res) => {
  const visitId = Number(req.params.id);
  const responses = Array.isArray(req.body.responses) ? req.body.responses : [];
  for (const response of responses) {
    if (!["yes", "no", "na"].includes(response.answer) && response.answer !== null) {
      throw new Error("Resposta inválida.");
    }
    const action = getOne("SELECT * FROM scope_actions WHERE id=?", [Number(response.action_id)]);
    if (!action) throw new Error("Ação não encontrada.");
    const existing = getOne("SELECT id FROM visit_responses WHERE visit_id=? AND equipment_id=? AND action_id=?", [visitId, Number(response.equipment_id), Number(response.action_id)]);
    const snapshot = JSON.stringify(action);
    const scope = getOne("SELECT * FROM scope_versions WHERE id=?", [Number(action.scope_version_id)]);
    const scopeSnapshot = JSON.stringify(scope);
    if (existing) {
      run("UPDATE visit_responses SET answer=?,measurement=?,observation=?,action_snapshot=?,scope_snapshot=? WHERE id=?", [text(response.answer), text(response.measurement), text(response.observation), snapshot, scopeSnapshot, existing.id]);
    } else {
      run("INSERT INTO visit_responses (visit_id,equipment_id,action_id,action_snapshot,scope_snapshot,answer,measurement,observation) VALUES (?,?,?,?,?,?,?,?)",
        [visitId, Number(response.equipment_id), Number(response.action_id), snapshot, scopeSnapshot, text(response.answer), text(response.measurement), text(response.observation)]);
    }
  }
  res.json({ ok: true });
});

app.post("/api/visits/:id/complete", (req, res) => {
  const visitId = Number(req.params.id);
  const visit = getOne("SELECT * FROM visits WHERE id=?", [visitId]);
  if (!visit) return res.status(404).json({ error: "Visita não encontrada." });
  const applicable = getAll(
    `SELECT sa.id,ve.equipment_id FROM visit_equipment ve
     JOIN equipment e ON e.id=ve.equipment_id
     JOIN scope_versions sv ON sv.equipment_type_id=e.equipment_type_id
     JOIN scope_actions sa ON sa.scope_version_id=sv.id
     WHERE ve.visit_id=? AND sa.active=1`,
    [visitId]
  );
  const missing = applicable.filter((item) => !getOne("SELECT id FROM visit_responses WHERE visit_id=? AND equipment_id=? AND action_id=?", [visitId, item.equipment_id, item.id]));
  if (missing.length) return res.status(400).json({ error: "Há ações obrigatórias sem resposta.", missing: missing.length });
  run("UPDATE visits SET status='completed',completed_at=? WHERE id=?", [new Date().toISOString(), visitId]);
  res.json(getOne("SELECT * FROM visits WHERE id=?", [visitId]));
});

app.post("/api/visits/:id/photos", upload.single("photo"), (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Arquivo não enviado." });
  const id = run(
    "INSERT INTO attachments (visit_id,equipment_id,file_name,file_path,mime_type,caption) VALUES (?,?,?,?,?,?)",
    [Number(req.params.id), req.body.equipment_id ? Number(req.body.equipment_id) : null, req.file.originalname, req.file.path, req.file.mimetype, text(req.body.caption)]
  );
  res.status(201).json(getOne("SELECT * FROM attachments WHERE id=?", [id]));
});

function getDocumentSnapshot(documentType: "pmoc" | "maintenance_report", referenceId: number): Record<string, unknown> {
  const maintainer = getOne("SELECT * FROM maintainers");
  const responsible = getOne("SELECT * FROM technical_responsibles WHERE active=1 LIMIT 1");
  if (documentType === "pmoc") {
    const plan = getOne("SELECT * FROM maintenance_plans WHERE id=?", [referenceId]);
    if (!plan) throw new Error("Plano não encontrado.");
    const installation = getOne("SELECT i.*,c.* FROM installations i JOIN clients c ON c.id=i.client_id WHERE i.id=?", [plan.installation_id]);
    const equipment = getAll(
      `SELECT e.*,et.name AS type_name FROM equipment e JOIN equipment_types et ON et.id=e.equipment_type_id
       WHERE e.installation_id=? AND e.active=1`,
      [plan.installation_id]
    );
    const scopes = equipment.map((item) => {
      const exception = getOne(
        `SELECT sv.*,p.name AS period_name FROM equipment_scope_exceptions ese
         JOIN scope_versions sv ON sv.id=ese.scope_version_id JOIN periods p ON p.id=sv.period_id
         WHERE ese.equipment_id=? AND ese.valid_from<=? AND (ese.valid_until IS NULL OR ese.valid_until>=?)`,
        [item.id, plan.valid_from, plan.valid_from]
      );
      const scope = exception || getOne(
        `SELECT sv.*,p.name AS period_name FROM scope_versions sv JOIN periods p ON p.id=sv.period_id
         WHERE sv.equipment_type_id=? AND sv.valid_from<=? AND (sv.valid_until IS NULL OR sv.valid_until>=?) LIMIT 1`,
        [item.equipment_type_id, plan.valid_from, plan.valid_from]
      );
      return {
        equipment_tag: item.tag,
        equipment_type: item.type_name,
        period_name: scope?.period_name || "Não informado",
        actions: scope ? getAll("SELECT * FROM scope_actions WHERE scope_version_id=? AND active=1 ORDER BY display_order,id", [scope.id]) : []
      };
    });
    return { maintainer, technicalResponsible: responsible, client: installation ? { name: installation.name, cnpj: installation.cnpj, logo_path: installation.logo_path } : {}, installation, equipment, scopes };
  }

  const visit = getOne("SELECT * FROM visits WHERE id=?", [referenceId]);
  if (!visit) throw new Error("Visita não encontrada.");
  const installation = getOne("SELECT i.*,c.* FROM installations i JOIN clients c ON c.id=i.client_id WHERE i.id=?", [visit.installation_id]);
  const equipment = getAll(
    `SELECT e.*,et.name AS type_name FROM visit_equipment ve JOIN equipment e ON e.id=ve.equipment_id
     JOIN equipment_types et ON et.id=e.equipment_type_id WHERE ve.visit_id=?`,
    [referenceId]
  );
  const responses = getAll("SELECT * FROM visit_responses WHERE visit_id=?", [referenceId]);
  const attachments = getAll("SELECT * FROM attachments WHERE visit_id=?", [referenceId]);
  return { maintainer, technicalResponsible: responsible, client: installation ? { name: installation.name, cnpj: installation.cnpj, logo_path: installation.logo_path } : {}, installation, visit, equipment, responses, attachments };
}

app.post("/api/documents/emit", async (req, res) => {
  try {
    const type = req.body.document_type as "pmoc" | "maintenance_report";
    if (!["pmoc", "maintenance_report"].includes(type)) throw new Error("Tipo de documento inválido.");
    const referenceId = Number(requireText(req.body.reference_id, "Referência"));
    const prior = getAll("SELECT revision FROM emitted_documents WHERE document_type=? AND reference_id=? ORDER BY revision DESC LIMIT 1", [type, referenceId]);
    const revision = prior.length ? Number(prior[0].revision) + 1 : 1;
    const snapshot = getDocumentSnapshot(type, referenceId);
    const maintainer = snapshot.maintainer as Record<string, unknown> | undefined;
    const code = text(maintainer?.document_code) || "Não configurado";
    const revisionLabel = text(maintainer?.document_revision) || String(revision);
    const title = type === "pmoc" ? "Plano de Manutenção, Operação e Controle (PMOC)" : "Relatório de Manutenção";
    const filePath = resolve("documents", `${type}-${referenceId}-rev-${revision}.pdf`);
    await generatePdf(filePath, { title, code, revision: revisionLabel, snapshot });
    const snapshotJson = JSON.stringify(snapshot);
    run("INSERT INTO emitted_documents (document_type,reference_id,revision,emitted_at,file_path,snapshot_json) VALUES (?,?,?,?,?,?)",
      [type, referenceId, revision, new Date().toISOString(), filePath, snapshotJson]);
    res.status(201).json(getOne("SELECT * FROM emitted_documents WHERE document_type=? AND reference_id=? AND revision=?", [type, referenceId, revision]));
  } catch (error) {
    res.status(400).json({ error: error instanceof Error ? error.message : "Erro ao emitir documento." });
  }
});

app.get("/api/documents", (_req, res) => res.json(getAll("SELECT id,document_type,reference_id,revision,emitted_at,file_path,active FROM emitted_documents ORDER BY emitted_at DESC")));
app.get("/api/documents/:id/download", (req, res) => {
  const document = getOne("SELECT * FROM emitted_documents WHERE id=?", [Number(req.params.id)]);
  if (!document || !document.active) return res.status(404).json({ error: "Documento não encontrado ou está desativado." });
  res.download(String(document.file_path));
});
app.patch("/api/documents/:id/status", (req, res) => {
  const id = Number(req.params.id);
  run("UPDATE emitted_documents SET active=? WHERE id=?", [req.body.active ? 1 : 0, id]);
  res.json(getOne("SELECT id,document_type,reference_id,revision,emitted_at,file_path,active FROM emitted_documents WHERE id=?", [id]));
});
app.delete("/api/documents/:id", (req, res) => {
  const id = Number(req.params.id);
  const document = getOne("SELECT file_path FROM emitted_documents WHERE id=?", [id]);
  if (!document) return res.status(404).json({ error: "Documento não encontrado." });
  run("DELETE FROM emitted_documents WHERE id=?", [id]);
  const filePath = String(document.file_path);
  if (existsSync(filePath)) unlinkSync(filePath);
  res.json({ ok: true });
});

app.use((error: unknown, _req: Request, res: Response, _next: express.NextFunction) => {
  res.status(400).json({ error: error instanceof Error ? error.message : "Erro na requisição." });
});

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Condicionae disponível em http://localhost:${port}`));
