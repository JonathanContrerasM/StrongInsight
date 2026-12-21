/** A fresh id for a workout logged here. */
export function newId(): string {
  return crypto.randomUUID();
}

/**
 * A stable UUID for an imported workout: the same user importing the same file
 * twice gets the same ids, so the second import overwrites instead of doubling
 * the history. The user id is part of the input because the id column is unique
 * across ALL users -- two people importing one shared file must not collide.
 */
export async function importId(userId: string, sourceWorkoutId: string): Promise<string> {
  const bytes = new TextEncoder().encode(userId + '\n' + sourceWorkoutId);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  // Stamp the version (5, name-based) and variant bits so it is a well-formed UUID.
  hash[6] = ((hash[6] as number) & 0x0f) | 0x50;
  hash[8] = ((hash[8] as number) & 0x3f) | 0x80;
  const hex = [...hash.slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
  return [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
}
