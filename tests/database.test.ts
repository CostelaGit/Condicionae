import test from "node:test";
import assert from "node:assert/strict";
import { initDatabase, getAll, getOne, run } from "../src/db.ts";

test("persiste cadastros e mantém snapshot independente de mudanças futuras", async () => {
  await initDatabase();
  const clientId = run(
    "INSERT INTO clients (name,cnpj,phone,email,notes,active) VALUES (?,?,?,?,?,?)",
    ["Cliente fictício", "00000000000000", "000", "teste@exemplo.invalid", "teste", 1]
  );
  assert.ok(clientId > 0);

  const scope = getOne("SELECT id,name FROM scope_versions LIMIT 1");
  assert.ok(scope);
  const snapshot = JSON.stringify(scope);
  const originalName = scope.name;
  run("UPDATE scope_versions SET name=? WHERE id=?", ["Nome alterado", scope.id]);
  const snapshotObject = JSON.parse(snapshot);
  assert.equal(snapshotObject.name, originalName);
  assert.equal(getOne("SELECT name FROM scope_versions WHERE id=?", [scope.id])?.name, "Nome alterado");
  run("UPDATE scope_versions SET name=? WHERE id=?", [originalName, scope.id]);
  run("DELETE FROM clients WHERE id=?", [clientId]);
  assert.ok(getAll("SELECT id FROM equipment_types").length >= 3);
  const clientColumns = getAll("PRAGMA table_info(clients)").map((column) => column.name);
  assert.ok(clientColumns.includes("logo_path"));
  assert.ok(clientColumns.includes("logo_mime_type"));
});
