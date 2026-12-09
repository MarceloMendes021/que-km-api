import { db } from "../db/client";

export interface UserProfile {
  id: string;
  clerk_id: string;
  display_name: string;
  email: string;
  phone: string | null;
  avatar_url: string | null;
  created_at: Date;
}

export type UserProfileUpdate = Partial<Pick<UserProfile, "display_name" | "phone" | "avatar_url">>;

export async function findInternalIdByClerkId(clerkId: string): Promise<Pick<UserProfile, "id"> | null> {
  const result = await db.query<Pick<UserProfile, "id">>(
    "SELECT id FROM users WHERE clerk_id = $1",
    [clerkId],
  );
  return result.rows[0] ?? null;
}

export async function findByClerkId(clerkId: string): Promise<UserProfile | null> {
  const result = await db.query<UserProfile>("SELECT * FROM users WHERE clerk_id = $1", [clerkId]);
  return result.rows[0] ?? null;
}

export async function findById(userId: string): Promise<UserProfile | null> {
  const result = await db.query<UserProfile>("SELECT * FROM users WHERE id = $1", [userId]);
  return result.rows[0] ?? null;
}

export async function findOrCreate(clerkId: string, displayName: string, email: string): Promise<UserProfile> {
  const existing = await findByClerkId(clerkId);
  if (existing) return existing;

  const created = await db.query<UserProfile>(
    `INSERT INTO users (clerk_id, display_name, email)
     VALUES ($1, $2, $3)
     RETURNING *`,
    [clerkId, displayName, email],
  );
  return created.rows[0];
}

export async function updateById(userId: string, data: UserProfileUpdate): Promise<UserProfile | null> {
  const fields = Object.keys(data) as Array<keyof UserProfileUpdate>;
  if (fields.length === 0) return null;

  const values = fields.map((field) => data[field]);
  const setClause = fields.map((field, index) => `${field} = $${index + 1}`).join(", ");
  const result = await db.query<UserProfile>(
    `UPDATE users SET ${setClause}, updated_at = NOW()
     WHERE id = $${fields.length + 1}
     RETURNING *`,
    [...values, userId],
  );

  return result.rows[0] ?? null;
}
