/**
 * Membership date sanity check. Dates are "YYYY-MM-DD" strings from <input type="date">,
 * which compare correctly as plain strings. An empty end date means open-ended and is fine.
 * Returns an error message, or null when the range is OK.
 */
export function endDateError(start?: string | null, end?: string | null): string | null {
  if (!start || !end) return null;
  return end <= start ? "End date must be after the start date." : null;
}

export type DatedPlan = { durationDays?: number | null; billingCycle?: string | null };

const MULTI_DAY_CYCLES = ["monthly", "quarterly", "semi-annual", "annual", "season"];

/** A plan that must run past its start day (as opposed to a single session or day pass). */
export function isMultiDayPlan(plan?: DatedPlan | null): boolean {
  return Number(plan?.durationDays) > 1 || MULTI_DAY_CYCLES.includes(String(plan?.billingCycle ?? ""));
}

/**
 * Date check for assigning plans. Unlike endDateError, it lets single-session plans
 * end on the day they start, and it requires an end date when a longer plan has no
 * duration to compute one from (the membership would otherwise never expire).
 */
export function assignDateError(
  start: string | null | undefined,
  end: string | null | undefined,
  plans: (DatedPlan | null | undefined)[],
): string | null {
  if (start && end && end < start) return "End date can't be before the start date.";
  const longer = plans.filter(isMultiDayPlan);
  if (!longer.length) return null;
  if (start && end && end === start) return "This plan runs longer than a day. Set a later end date.";
  if (!end && longer.some((p) => !(Number(p?.durationDays) > 0))) {
    return "This plan has no duration set. Enter the end date.";
  }
  return null;
}
