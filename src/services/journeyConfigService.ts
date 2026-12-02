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
  return upsertForUser(userId, data);
}
