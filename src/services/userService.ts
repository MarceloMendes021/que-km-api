import { NotFoundError } from "../middleware/errorHandler";
import {
  findById,
  findOrCreate,
  updateById,
  UserProfile,
  UserProfileUpdate,
} from "../repositories/userRepository";

export type { UserProfile } from "../repositories/userRepository";

export async function findOrCreateUser(clerkId: string, displayName: string, email: string): Promise<UserProfile> {
  return findOrCreate(clerkId, displayName, email);
}

export async function getUserProfile(userId: string): Promise<UserProfile> {
  const profile = await findById(userId);
  if (!profile) throw new NotFoundError("Usuário não encontrado");
  return profile;
}

export async function updateUserProfile(userId: string, data: UserProfileUpdate): Promise<UserProfile> {
  if (Object.keys(data).length === 0) {
    throw new NotFoundError("Nenhum campo para atualizar");
  }

  const profile = await updateById(userId, data);
  if (!profile) throw new NotFoundError("Usuário não encontrado");
  return profile;
}
