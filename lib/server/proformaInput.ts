import type { NextRequest } from 'next/server';

// Input checks for the Proforma tab's write routes (scenario switch, snapshots).

/** HDFM model code, e.g. "744BRO" (Client Input row 1). */
export const MODEL_CODE = /^[A-Z0-9]{2,12}$/;
/** Scenario name as typed in Client Input row 2; the model's "__…" scratch columns are never a target. */
export const SCENARIO_NAME = /^(?!__)[\p{L}\p{M}\p{N} .,()$%&+/'’·→-]{1,80}$/u;

export async function jsonBody(req: NextRequest): Promise<Record<string, unknown> | null> {
  try {
    const b = await req.json();
    return b && typeof b === 'object' ? (b as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** { code, name } of a scenario, checked, or null. */
export function scenarioRef(b: Record<string, unknown> | null): { code: string; name: string } | null {
  if (!b || typeof b.code !== 'string' || typeof b.name !== 'string') return null;
  const code = b.code.trim().toUpperCase();
  const name = b.name.trim();
  return MODEL_CODE.test(code) && SCENARIO_NAME.test(name) ? { code, name } : null;
}
