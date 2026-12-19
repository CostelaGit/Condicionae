export type IntervalUnit = "day" | "week" | "month" | "year";

export interface Period {
  id: number;
  name: string;
  interval_value: number | null;
  interval_unit: IntervalUnit | null;
  active: number;
}

export function parseDate(value: string): Date {
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  if (Number.isNaN(date.getTime())) throw new Error(`Data inválida: ${value}`);
  return date;
}

export function toIsoDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function addInterval(date: Date, value: number, unit: IntervalUnit): Date {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error("O intervalo deve ser um número inteiro maior que zero.");
  }
  const result = new Date(date);
  if (unit === "day") result.setDate(result.getDate() + value);
  if (unit === "week") result.setDate(result.getDate() + value * 7);
  if (unit === "year") result.setFullYear(result.getFullYear() + value);
  if (unit === "month") {
    const originalDay = result.getDate();
    result.setDate(1);
    result.setMonth(result.getMonth() + value);
    const lastDay = new Date(result.getFullYear(), result.getMonth() + 1, 0).getDate();
    result.setDate(Math.min(originalDay, lastDay));
  }
  return result;
}

export function nextDueDate(initialDate: string, period: Period, referenceDate = toIsoDate(new Date())): string {
  if (!period.interval_value || !period.interval_unit) {
    throw new Error(`Período "${period.name}" não possui intervalo configurado.`);
  }
  let due = parseDate(initialDate);
  const reference = parseDate(referenceDate);
  let guard = 0;
  while (due < reference && guard < 10000) {
    due = addInterval(due, period.interval_value, period.interval_unit);
    guard += 1;
  }
  return toIsoDate(due);
}

export function buildDueDates(initialDate: string, period: Period, horizonDate: string): string[] {
  if (!period.interval_value || !period.interval_unit) {
    throw new Error(`Período "${period.name}" não possui intervalo configurado.`);
  }
  const horizon = parseDate(horizonDate);
  const dates: string[] = [];
  let due = parseDate(initialDate);
  let guard = 0;
  while (due <= horizon && guard < 1000) {
    dates.push(toIsoDate(due));
    due = addInterval(due, period.interval_value, period.interval_unit);
    guard += 1;
  }
  return dates;
}
