export const ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 5;

const ROOM_CODE_PATTERN = /^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{5}$/;

export function normalizeRoomCode(raw: string): string | null {
  const compact = raw.replace(/\s+/g, '').toUpperCase();
  if (!ROOM_CODE_PATTERN.test(compact)) {
    return null;
  }
  return compact;
}

export function isValidRoomCode(raw: string): boolean {
  return normalizeRoomCode(raw) !== null;
}

export function generateRoomCode(rng: () => number): string {
  const alphabetLen = ROOM_CODE_ALPHABET.length;
  let code = '';
  for (let i = 0; i < ROOM_CODE_LENGTH; i += 1) {
    const raw = rng();
    const clamped = Number.isFinite(raw) ? Math.min(Math.max(raw, 0), 0.999999999) : 0;
    const index = Math.floor(clamped * alphabetLen);
    code += ROOM_CODE_ALPHABET[index] ?? '2';
  }
  return code;
}
