/** Confirmation is a date-only employment fact; a future confirmation must not unlock earlier days. */
export function confirmedOn(confirmation: unknown, workDate: string): boolean {
  if (!confirmation) return false;
  if (confirmation instanceof Date && Number.isNaN(confirmation.getTime())) return false;
  const raw = confirmation instanceof Date ? confirmation.toISOString() : String(confirmation).trim();
  if (!/^\d{4}-\d{2}-\d{2}(?:T|$)/.test(raw) || Number.isNaN(Date.parse(raw))) return false;
  return raw.slice(0, 10) <= workDate;
}
