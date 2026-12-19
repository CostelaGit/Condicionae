import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, statSync, unlinkSync } from "node:fs";
import { resolve } from "node:path";
import { generatePdf } from "../src/pdf.ts";

test("gera PDF de relatório com dados de snapshot", async () => {
  const file = resolve("documents-test.pdf");
  await generatePdf(file, {
    title: "Relatório de Manutenção",
    code: "FOR-001",
    revision: "1",
    snapshot: {
      maintainer: { trade_name: "Empresa fictícia", cnpj: "00.000.000/0001-00" },
      technicalResponsible: { name: "Responsável fictício" },
      client: { name: "Cliente fictício", cnpj: "00000000000000" },
      installation: { name: "Matriz", address: "Endereço fictício" },
      equipment: [{ id: 1, tag: "HV-01", type_name: "Hi-wall", environment: "Sala", model: "X" }],
      responses: [],
      attachments: []
    }
  });
  assert.ok(existsSync(file));
  assert.ok(statSync(file).size > 1000);
  unlinkSync(file);
});
