import { BadRequestError } from "../middleware/errorHandler";
import {
  findByUserId,
  JourneyConfigRecord,
  JourneyConfigWrite,
  upsertForUser,
} from "../repositories/journeyConfigRepository";

export async function getJourneyConfig(userId: string): Promise<JourneyConfigRecord | null> {
  return findByUserId(userId);
}

export async function saveJourneyConfig(userId: string, data: JourneyConfigWrite): Promise<JourneyConfigRecord> {
  const minValue = data.min_value_per_km;
  if (minValue !== undefined && minValue !== null && minValue < 0) {
    throw new BadRequestError("O valor mínimo por quilômetro não pode ser negativo.");
  }

  return upsertForUser(userId, {
    ...data,
    min_value_per_km: minValue === 0 ? null : minValue,
  });
}
