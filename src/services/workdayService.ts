import { BadRequestError, NotFoundError, PreconditionFailedError, PreconditionRequiredError } from "../middleware/errorHandler";
import { getDailySummary } from "./insightsService";
import { getWorkdayTotals, replaceWorkdayGroups, WorkdayExpenseTotals, deleteWorkdayExpenses } from "../repositories/expenseRepository";
import {
  createActive,
  findActiveByUserInTransaction,
  findByIdForUser,
  findActiveByUser,
  listFinishedByUserMonth,
  lockFinishedById,
  updateFinishedWithVersion,
  deleteFinishedById,
  WorkdayUpdate,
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

type WorkdayFinishValidationInput = FinishWorkdayInput & { start_odometer: number };

export function assertWorkdayCanFinish(workday: Pick<WorkdayRecord, "status"> | null): asserts workday is Pick<WorkdayRecord, "status"> {
  if (!workday || workday.status !== "active") {
    throw new NotFoundError("Jornada não encontrada ou já encerrada");
  }
}

export function validateWorkdayFinish(input: WorkdayFinishValidationInput): true {
  validateFinalOdometer(input.start_odometer, input.end_odometer);

  const earnings = [input.earnings_uber, input.earnings_99, input.earnings_particular];
  if (earnings.some((amount) => !Number.isFinite(amount) || amount < 0)) {
    throw new BadRequestError("Os ganhos devem ser valores maiores ou iguais a zero");
  }

  return true;
}

export async function finishWorkday(userId: string, workdayId: string, input: WorkdayFinishInput) {
  const workday = await withTransaction(async (client) => {
    const active = await lockActiveById(client, userId, workdayId);
    assertWorkdayCanFinish(active);
    validateWorkdayFinish({
      start_odometer: Number(active.start_odometer),
      end_odometer: input.end_odometer,
      earnings_uber: input.earnings_uber,
      earnings_99: input.earnings_99,
      earnings_particular: input.earnings_particular,
    });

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
    workday: {
      ...workday,
      expenses_fuel: input.expenses_fuel ?? 0,
      expenses_food: input.expenses_food ?? 0,
      expenses_other: input.expenses_other ?? 0,
    },
    daySummary,
  };
}

export type WorkdayEditInput = WorkdayUpdate & {
  expenses_fuel?: number;
  expenses_food?: number;
  expenses_other?: number;
};

type PreparedWorkdayUpdate = { update: WorkdayUpdate; nextVersion: number };

export function assertWorkdayVersion(current: WorkdayRecord, expectedVersion: number | undefined): true {
  if (expectedVersion === undefined) throw new PreconditionRequiredError();
  if (!Number.isInteger(expectedVersion) || expectedVersion !== current.version) throw new PreconditionFailedError();
  return true;
}

export function prepareWorkdayUpdate(current: WorkdayRecord, patch: WorkdayEditInput, now = new Date()): PreparedWorkdayUpdate {
  if (Object.keys(patch).length === 0) throw new BadRequestError("Informe ao menos um campo para atualizar.");
  const today = getBrazilBusinessDate(now);
  const date = patch.date ?? recordDate(current.date);
  const parsedDate = new Date(`${date}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== date || date > today) {
    throw new BadRequestError("A data da jornada deve ser válida e não pode estar no futuro.");
  }
  const startOdometer = patch.start_odometer ?? Number(current.start_odometer);
  const endOdometer = patch.end_odometer ?? Number(current.end_odometer);
  validateWorkdayStart(startOdometer);
  validateFinalOdometer(startOdometer, endOdometer);
  const earnings = {
    earnings_uber: patch.earnings_uber ?? Number(current.earnings_uber),
    earnings_99: patch.earnings_99 ?? Number(current.earnings_99),
    earnings_particular: patch.earnings_particular ?? Number(current.earnings_particular),
  };
  if (Object.values(earnings).some((value) => !Number.isFinite(value) || value < 0)) throw new BadRequestError("Os ganhos devem ser valores maiores ou iguais a zero.");
  const expenseValues = [patch.expenses_fuel, patch.expenses_food, patch.expenses_other];
  if (expenseValues.some((value) => value !== undefined && (!Number.isFinite(value) || value < 0))) {
    throw new BadRequestError("As despesas devem ser valores maiores ou iguais a zero.");
  }
  const update: WorkdayUpdate = {
    date,
    ...(patch.start_odometer === undefined ? {} : { start_odometer: startOdometer }),
    ...(patch.end_odometer === undefined ? {} : { end_odometer: endOdometer }),
    ...(patch.earnings_uber === undefined ? {} : { earnings_uber: earnings.earnings_uber }),
    ...(patch.earnings_99 === undefined ? {} : { earnings_99: earnings.earnings_99 }),
    ...(patch.earnings_particular === undefined ? {} : { earnings_particular: earnings.earnings_particular }),
  };
  return { update, nextVersion: current.version + 1 };
}

export function workdayEtag(workdayId: string, version: number): string {
  return `"workday-${workdayId}-v${version}"`;
}

export async function getActiveWorkday(userId: string) {
  const workday = await findActiveByUser(userId);
  return workday ? { ...workday, date: recordDate(workday.date) } : null;
}

export async function listWorkdays(userId: string, month: string) {
  const workdays = await listFinishedByUserMonth(userId, month);
  return workdays.map((workday) => ({ ...workday, date: recordDate(workday.date) }));
}

export async function getWorkdayDetail(userId: string, workdayId: string) {
  const workday = await findByIdForUser(userId, workdayId);
  if (!workday || workday.status !== "finished") throw new NotFoundError("Jornada não encontrada");
  const date = recordDate(workday.date);
  const [expenses, daySummary] = await Promise.all([
    getWorkdayTotals(userId, workdayId),
    getDailySummary(userId, date),
  ]);
  return {
    ...workday,
    date,
    expenses_fuel: expenses.fuel.toFixed(2),
    expenses_food: expenses.food.toFixed(2),
    expenses_other: expenses.other.toFixed(2),
    daySummary,
  };
}

export async function updateWorkday(userId: string, workdayId: string, expectedVersion: number | undefined, patch: WorkdayEditInput) {
  const result = await withTransaction(async (client) => {
    const current = await lockFinishedById(client, userId, workdayId);
    if (!current) throw new NotFoundError("Jornada não encontrada");
    assertWorkdayVersion(current, expectedVersion);
    const prepared = prepareWorkdayUpdate(current, patch);
    const currentExpenses = await getWorkdayTotals(userId, workdayId, client);
    const totals: WorkdayExpenseTotals = {
      fuel: patch.expenses_fuel ?? currentExpenses.fuel,
      food: patch.expenses_food ?? currentExpenses.food,
      other: patch.expenses_other ?? currentExpenses.other,
    };
    const updated = await updateFinishedWithVersion(client, userId, workdayId, current.version, prepared.update);
    if (!updated) throw new PreconditionFailedError();
    const nextDate = recordDate(updated.date);
    await replaceWorkdayGroups(client, userId, workdayId, nextDate, totals);
    return {
      updated,
      totals,
      oldDate: recordDate(current.date),
      newDate: nextDate,
      nextVersion: prepared.nextVersion,
    };
  });
  const daySummaries = await Promise.all([
    getDailySummary(userId, result.oldDate),
    result.newDate === result.oldDate ? Promise.resolve(null) : getDailySummary(userId, result.newDate),
  ]);
  return {
    workday: {
      ...result.updated,
      date: recordDate(result.updated.date),
      expenses_fuel: result.totals.fuel.toFixed(2),
      expenses_food: result.totals.food.toFixed(2),
      expenses_other: result.totals.other.toFixed(2),
    },
    daySummaries: daySummaries.filter((summary) => summary !== null),
  };
}

export function assertDeletableWorkday(workday: Pick<WorkdayRecord, "id" | "status"> | null): true {
  if (!workday || workday.status !== "finished") throw new NotFoundError("Jornada não encontrada");
  return true;
}

export async function deleteWorkday(userId: string, workdayId: string, expectedVersion: number | undefined) {
  await withTransaction(async (client) => {
    const workday = await lockFinishedById(client, userId, workdayId);
    assertDeletableWorkday(workday);
    if (!workday) throw new NotFoundError("Jornada não encontrada");
    assertWorkdayVersion(workday, expectedVersion);
    await deleteWorkdayExpenses(client, userId, workdayId);
    const deleted = await deleteFinishedById(client, userId, workdayId);
    if (!deleted) throw new NotFoundError("Jornada não encontrada");
  });
  return { deleted: true };
}
