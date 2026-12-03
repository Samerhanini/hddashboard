/**
 * Dashboard Results: saves the results of each scenario as it is picked, so the
 * staff dashboard can show any scenario without the model being switched to it.
 *
 * Lives in its own file of the HDFM's Apps Script project and touches nothing
 * else: it never ticks, unticks or edits Client Input. It only writes to its own
 * "Dashboard Results" tab (one row per project code + scenario name):
 *   Code | Scenario | Summary | Project | Saved at | Active tab (JSON)
 * "Active tab" is the display values of Active!A1:U36, the block the dashboard
 * already reads for the live scenario, so saved and live numbers parse the same way.
 *
 * Install once (Extensions > Apps Script, run installDashboardResults): it adds
 *   - an on-edit trigger: any edit on Client Input (e.g. ticking "Active in model")
 *     saves the active scenario once the model has recalculated, and
 *   - a 15-minute backstop for changes that don't fire on-edit (the website,
 *     the Sheets API).
 * Functions here end in "DR_" or start with "dashboardResults" so they can't
 * clash with the rest of the project.
 */

const DR_TAB = 'Dashboard Results';
const DR_HEADER = ['Code', 'Scenario', 'Summary', 'Project', 'Saved at', 'Active tab (JSON, written by the Dashboard Results script)'];
const DR_ACTIVE_RANGE = 'A1:U36';
/** First scenario column on Client Input (H); G is the live "Active" copy. */
const DR_FIRST_SCENARIO_COL = 8;

/** Run once from the editor. Replaces any earlier copies of these triggers. */
function installDashboardResults() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ScriptApp.getProjectTriggers()
    .filter(t => ['dashboardResultsOnEdit', 'dashboardResultsTimer'].indexOf(t.getHandlerFunction()) >= 0)
    .forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('dashboardResultsOnEdit').forSpreadsheet(ss).onEdit().create();
  ScriptApp.newTrigger('dashboardResultsTimer').timeBased().everyMinutes(15).create();
  saveDashboardResults();
}

/** Installable on-edit trigger: only edits on Client Input can change which scenario is active. */
function dashboardResultsOnEdit(e) {
  try {
    const sheet = e && e.range ? e.range.getSheet().getName() : '';
    if (sheet !== 'Client Input') return;
    saveDashboardResults();
  } catch (err) {
    console.warn('dashboardResultsOnEdit: ' + err.message);
  }
}

function dashboardResultsTimer() {
  try { saveDashboardResults(); } catch (err) { console.warn('dashboardResultsTimer: ' + err.message); }
}

/**
 * Saves the active scenario's results. Safe to run any time, also by hand.
 * Returns what it did, for the execution log.
 */
function saveDashboardResults() {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) return 'busy';
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const active = ss.getSheetByName('Active');
    const input = ss.getSheetByName('Client Input');
    const books = ss.getSheetByName('Workbooks');
    if (!active || !input || !books) return 'missing tab';

    // Let the model finish recalculating (same helper the rest of the project uses).
    if (typeof settleModel_ === 'function') settleModel_(active); else SpreadsheetApp.flush();
    waitForWorkbookFeedDR_(books, 20000);

    const pick = activeScenarioDR_(input, books);
    if (!pick) return 'no active scenario';

    const grid = active.getRange(DR_ACTIVE_RANGE).getDisplayValues();
    const project = String((grid[1] || [])[2] || '').trim();
    const json = JSON.stringify(grid);
    if (json.length > 49000) return 'too large';

    const tab = ss.getSheetByName(DR_TAB) || createTabDR_(ss);
    const last = tab.getLastRow();
    const keys = last >= 2 ? tab.getRange(2, 1, last - 1, 2).getDisplayValues() : [];
    const key = keyDR_(pick.code, pick.name);
    let row = last + 1;
    for (let i = 0; i < keys.length; i++) {
      if (keyDR_(keys[i][0], keys[i][1]) === key) { row = i + 2; break; }
    }
    tab.getRange(row, 1, 1, DR_HEADER.length).setValues([[
      pick.code, pick.name, pick.summary, project, new Date().toISOString(), json,
    ]]);
    return 'saved ' + pick.code + ' / ' + pick.name;
  } finally {
    lock.releaseLock();
  }
}

/** The ticked scenario column of the model's active project (Workbooks "Active project"). */
function activeScenarioDR_(input, books) {
  const code = labelValueDR_(books, 'Active project').toUpperCase();
  if (!code) return null;
  const width = input.getLastColumn() - DR_FIRST_SCENARIO_COL + 1;
  if (width < 1) return null;
  const top = input.getRange(1, DR_FIRST_SCENARIO_COL, 4, width).getValues();
  for (let c = 0; c < width; c++) {
    const colCode = String(top[0][c] || '').trim().toUpperCase();
    const name = String(top[1][c] || '').trim();
    if (colCode !== code || top[3][c] !== true) continue;
    if (!name || name.indexOf('__') === 0) continue; // scratch columns of matrix / sensitivity runs
    return { code: code, name: name, summary: String(top[2][c] || '').trim() };
  }
  return null;
}

/**
 * The project workbook reads the HDFM's active project back through IMPORTRANGE, so
 * just after a switch it can still be on the old one. Wait (up to maxMs) until it
 * reports the same project, or give up and save what is there.
 */
function waitForWorkbookFeedDR_(books, maxMs) {
  const until = Date.now() + maxMs;
  while (Date.now() < until) {
    const want = labelValueDR_(books, 'Active project').toUpperCase();
    const got = labelValueDR_(books, "Workbook's own active project").toUpperCase();
    if (!want || !got || want === got) return;
    Utilities.sleep(1000);
    SpreadsheetApp.flush();
  }
}

/** Value in column B beside a label in column A of Workbooks rows 1-40. */
function labelValueDR_(sheet, label) {
  const rows = sheet.getRange(1, 1, 40, 2).getDisplayValues();
  for (let i = 0; i < rows.length; i++) {
    if (String(rows[i][0]).trim().toLowerCase() === label.toLowerCase()) return String(rows[i][1]).trim();
  }
  return '';
}

function keyDR_(code, name) {
  return String(code || '').trim().toUpperCase() + '|' + String(name || '').trim().toLowerCase();
}

function createTabDR_(ss) {
  const tab = ss.insertSheet(DR_TAB);
  tab.getRange(1, 1, 1, DR_HEADER.length).setValues([DR_HEADER]).setFontWeight('bold');
  tab.setFrozenRows(1);
  tab.setColumnWidth(6, 200);
  return tab;
}
