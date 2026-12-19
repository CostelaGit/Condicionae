import test from "node:test";
import assert from "node:assert/strict";
import { addInterval, buildDueDates, nextDueDate, type Period } from "../src/business.ts";

test("calcula vencimentos mensais sem alterar o dia válido", () => {
  const period: Period = { id: 1, name: "Mensal", interval_value: 1, interval_unit: "month", active: 1 };
  assert.equal(addInterval(new Date("2026-01-31T12:00:00"), 1, "month").toISOString().slice(0, 10), "2026-02-28");
  assert.deepEqual(buildDueDates("2026-01-15", period, "2026-04-15"), [
    "2026-01-15", "2026-02-15", "2026-03-15", "2026-04-15"
  ]);
});

test("suporta períodos personalizados em dias e semanas", () => {
  const days: Period = { id: 5, name: "45 dias", interval_value: 45, interval_unit: "day", active: 1 };
  const weeks: Period = { id: 6, name: "6 semanas", interval_value: 6, interval_unit: "week", active: 1 };
  assert.equal(nextDueDate("2026-01-01", days, "2026-02-20"), "2026-04-01");
  assert.deepEqual(buildDueDates("2026-01-01", weeks, "2026-02-15"), ["2026-01-01", "2026-02-12"]);
});

test("rejeita intervalo personalizado inválido", () => {
  const period: Period = { id: 7, name: "Inválido", interval_value: 0, interval_unit: "month", active: 1 };
  assert.throws(() => buildDueDates("2026-01-01", period, "2026-12-31"), /intervalo/i);
});
