export function toMinorUnits(amount: number | string): number {
  return Math.round(Number(amount) * 100);
}
