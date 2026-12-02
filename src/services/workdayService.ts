import { BadRequestError } from "../middleware/errorHandler";
import {
  createActive,
  findActiveByUserInTransaction,
  withTransaction,
  WorkdayRecord,
} from "../repositories/workdayRepository";

function recordDate(date: string | Date): string {
  return date instanceof Date ? date.toISOString().slice(0, 10) : String(date).slice(0, 10);
}

export function assertNoActiveWorkday(workday: Pick<WorkdayRecord, "status"> | null): true {
  if (workday?.status === "active") throw new BadRequestError("Já existe uma jornada ativa");
  return true;
}

export async function startWorkday(userId: string, startOdometer: number, now = new Date()) {
  validateWorkdayStart(startOdometer);
  const workday = await withTransaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [userId]);
    const active = await findActiveByUserInTransaction(client, userId);
    assertNoActiveWorkday(active);
    return createActive(client, userId, getBrazilBusinessDate(now), startOdometer);
  });
  return { ...workday, date: recordDate(workday.date) };
}

export function getBrazilBusinessDate(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const values = Object.fromEntries(parts.filter((part) => part.type !== "literal").map((part) => [part.type, part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}

export function validateWorkdayStart(startOdometer: number): true {
  if (!Number.isFinite(startOdometer) || startOdometer < 0) {
    throw new BadRequestError("O hodômetro inicial deve ser maior ou igual a zero");
  }
  return true;
}

export function validateFinalOdometer(startOdometer: number, endOdometer: number): true {
  if (!Number.isFinite(startOdometer) || !Number.isFinite(endOdometer) || endOdometer <= startOdometer) {
    throw new BadRequestError("O hodômetro final deve ser maior que o inicial");
  }
  return true;
}
