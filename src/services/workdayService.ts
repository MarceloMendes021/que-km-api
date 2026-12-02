import { BadRequestError, NotFoundError } from "../middleware/errorHandler";
import { getDailySummary } from "./insightsService";
import { replaceWorkdayGroups, WorkdayExpenseTotals } from "../repositories/expenseRepository";
import {
  createActive,
  findActiveByUserInTransaction,
  lockActiveById,
  finishActive,
  withTransaction,
  WorkdayRecord,
  FinishWorkdayInput,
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

type WorkdayFinishInput = FinishWorkdayInput & {
  expenses_fuel?: number;
  expenses_food?: number;
  expenses_other?: number;
};

export function assertWorkdayCanFinish(workday: Pick<WorkdayRecord, "status"> | null): asserts workday is Pick<WorkdayRecord, "status"> {
  if (!workday || workday.status !== "active") {
    throw new NotFoundError("Jornada não encontrada ou já encerrada");
  }
}

export async function finishWorkday(userId: string, workdayId: string, input: WorkdayFinishInput) {
  const workday = await withTransaction(async (client) => {
    const active = await lockActiveById(client, userId, workdayId);
    assertWorkdayCanFinish(active);
    validateFinalOdometer(Number(active.start_odometer), input.end_odometer);

    const earnings = [input.earnings_uber, input.earnings_99, input.earnings_particular];
    if (earnings.some((amount) => !Number.isFinite(amount) || amount < 0)) {
      throw new BadRequestError("Os ganhos devem ser valores maiores ou iguais a zero");
    }

    const updated = await finishActive(client, userId, workdayId, input);
    if (!updated) throw new BadRequestError("Não foi possível encerrar a jornada com os dados informados");

    const totals: WorkdayExpenseTotals = {
      fuel: input.expenses_fuel ?? 0,
      food: input.expenses_food ?? 0,
      other: input.expenses_other ?? 0,
    };
    await replaceWorkdayGroups(client, userId, workdayId, recordDate(active.date), totals);
    return { ...updated, date: recordDate(updated.date) };
  });

  const daySummary = await getDailySummary(userId, recordDate(workday.date));
  return {
    ...workday,
    expenses_fuel: input.expenses_fuel ?? 0,
    expenses_food: input.expenses_food ?? 0,
    expenses_other: input.expenses_other ?? 0,
    daySummary,
  };
}
