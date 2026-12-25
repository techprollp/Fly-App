import { FIELD_LIMITS } from '../types/flybook';

export function clampStr(val: string, maxLen: number): string {
  return String(val ?? '').trim().slice(0, maxLen);
}

export function isValidDateKey(d: string): boolean {
  return FIELD_LIMITS.DATE_PATTERN.test(d);
}

export function isValidTimeHM(t: string): boolean {
  return FIELD_LIMITS.TIME_PATTERN.test(t);
}

export function clampPositiveAmount(val: number, max = FIELD_LIMITS.AMOUNT_MAX): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(Math.round(n * 100) / 100, max);
}

export function clampNonNegNumber(val: number, max = FIELD_LIMITS.AMOUNT_MAX): number {
  const n = Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(Math.round(n * 100) / 100, max);
}

export function clampNonNegInt(val: number, max = FIELD_LIMITS.DENOM_COUNT_MAX): number {
  const n = Math.floor(Number(val));
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.min(n, max);
}
