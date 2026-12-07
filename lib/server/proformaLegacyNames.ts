// Scenario names before the HDFM moved to scenario codes (Dec 7, 2026 change
// brief: row 2 "Scenario" became loan letter + running number). Snapshots saved
// under an old name are renamed to its code the first time they are read.
// Keys: project code (row 1) → old name (lower case) → new code.
const LEGACY: Record<string, Record<string, string>> = {
  '77UNIV': { base: 'A.1' },
  '24COMM': { base: 'A.1', 'conventional loan': 'A.2', '$120': 'B.1', freddie: 'D.1', fannie: 'E.1' },
  '744BRO': {
    base: 'A.1',
    'lihtc+fhtc (hud223f)': 'B.1',
    'lihtc+fhtc (freddie)': 'D.1',
    '14th floor amenity': 'D.2',
    freddie: 'D.3',
    'city hall': 'D.4',
    'freddie (merchants)': 'D.5',
    'fannie (merchants)': 'E.1',
  },
  '260WAS': { base: 'A.1', aspire: 'A.2' },
};

/** The scenario code an old snapshot name now carries, or null when it isn't an old name. */
export function legacyScenarioCode(code: string, name: string): string | null {
  const c = code.trim().toUpperCase();
  const table = LEGACY[c] ?? Object.entries(LEGACY).find(([k]) => c.endsWith(k))?.[1];
  return table?.[name.trim().toLowerCase().replace(/\s+/g, ' ')] ?? null;
}
