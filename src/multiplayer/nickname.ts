export const NICKNAME_STORAGE_KEY = 'vp:mp:nickname:v1';
export const NICKNAME_MAX_LENGTH = 12;

const STRIP_CHARS_PATTERN = /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

/**
 * Cleans user-supplied nicknames to 1-12 Unicode code points so narrow mobile layouts stay intact.
 */
export function sanitizeNickname(raw: string): string | null {
  const cleaned = raw
    .replace(STRIP_CHARS_PATTERN, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (cleaned.length === 0) {
    return null;
  }
  const codePoints = Array.from(cleaned);
  const sliced =
    codePoints.length > NICKNAME_MAX_LENGTH
      ? codePoints.slice(0, NICKNAME_MAX_LENGTH).join('').trim()
      : cleaned;
  return sliced.length > 0 ? sliced : null;
}

export function createDefaultNickname(seatSequence: number): string {
  const safeSeq = Number.isInteger(seatSequence) && seatSequence > 0 ? seatSequence : 1;
  return `玩家 ${safeSeq}`;
}
