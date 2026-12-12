# Hanini Hub — handoff brief for Claude

A working brief for making changes to the Hanini Hub dashboard. Written Dec 5, 2026.
This file IS the repo's `CLAUDE.md` (it replaced the November build plan Dec 7,
2026; that plan is in git history, and `reference/` is its source material,
kept as history). It describes the app **as it is now**. Keep it current with
every change: update the "Where things stand" header (main hash + newest-first
PR list) after each merge.

## What this is

**Hanini Hub** is the private internal dashboard for Hanini Group (real estate:
development, design, construction, property management, New Jersey). Staff sign in
with Google, restricted to the group's Workspace domains: `@hanini.com`,
`@brick-studios.com`, `@ubuilders.com` (UrbanCore), `@skyemanage.com` (Skye)
(`AUTH_EXTRA_DOMAINS` overrides the extra three; added Dec 8, 2026, PR #142).

- Live: https://hanini.vercel.app
- Repo: https://github.com/Samerhanini/hddashboard (private)
- Hosting: Vercel, project `hanini` (renamed from `hddashboard` Dec 6), team `hanini1`. Every merge to `main`
  auto-deploys to production.
- Owner: Samer Hanini (samer@hanini.com). He directs changes in short messages
  and checks everything live himself. Build what he asked for, verify it live,
  report what you did and what is still open. Do not over-explain.

## Stack

- Next.js 16 (App Router) + TypeScript. `npm run dev`, `npm run build`,
  `npm run typecheck` (`tsc --noEmit` — run this before every PR; it must be clean).
- d3 v7 for the Gantt chart and number formatting. SWR for client data fetching
  against the app's own `/api/*` routes.
- Plain global CSS in `app/globals.css` (`.pt-*` classes). No Tailwind.
- Auth: Auth.js (NextAuth) with Google sign-in, `@hanini.com` only. Every page
  and API route requires a session. **All third-party calls happen server-side
  in `lib/server/*` and `app/api/*`. Never expose tokens or keys to the browser.**
- Credentials come from environment variables only (see `.env.example`).
  Never commit `.env.local`. **Never print, repeat, or log any token, client
  secret, or key — in replies, code, or logs.**

## Repo layout — what owns what

- `app/` — pages, `layout.tsx`, `manifest.ts`, `globals.css`, `api/*` routes.
  `app/page.tsx` builds the userbar. `proxy.ts` gates auth (and excludes the
  manifest/icons from auth).
- `auth.ts` — Google provider; requests `calendar.readonly` scope and forces a
  consent screen (`prompt: 'consent select_account'`) so the calendar scope is
  granted.
- `components/Dashboard.tsx` — the shell: page state, topbar, sidebar gating,
  view state. `components/DashboardContext.tsx` — shared state (section,
  department, portfolio, project, view, role, `canEdit`, `canManageAccess`,
  `selectedProperty`, `skView`).
- `components/TierNav.tsx` — the sidebar tiers (below).
- `components/ViewNav.tsx` — the T5 project-view bar. `components/SkViewNav.tsx`
  — the equivalent bar on the Properties page.
- `components/ProjectBrowser.tsx` — T4 project tiles + Active/Opportunities bar.
  `components/PropertyBrowser.tsx` — T4 property tiles in SK.
- `components/views/` — one file per view/page: `WelcomeView` (home),
  `PeopleView` (CRM contacts), `OverviewView` (People tab / roster),
  `AgendaView`, `ScheduleView`, `FinanceView` (QuickBooks + AppFolio cards),
  `ResourcesView` (hours by person), `ProformaView`, `LegalView` + `MediaView`
  (placeholders), `MeetingsView`, `SettingsView`, `FormsView` (the Legal page:
  NDA + LOI templates), `PropertiesView`, `SkPnLView`, `SkLeasingView`,
  `SkWorkOrdersView`, `TimesheetsView` (Tier 3 Timesheets), `brands.ts` (brand themes), `loiTemplates.ts`,
  `pasteFill.ts`.
- `lib/types.ts` — shared types, `View` union, `VIEWS`, `OP_HIDDEN_VIEWS`,
  `DEPTS`, `AccessLevel` + `ACCESS_LEVELS`, `normalizeRole`, `canEditRole`,
  `canManageAccessRole`.
- `lib/rules.ts` — `TIER1_SECTIONS`, `PORTFOLIO_BUTTONS`, `SK_PORTFOLIO_BUTTONS`,
  `deptFamily`, `projectVisible`, `canSeeProperties`, `isOpportunityProject`,
  matching helpers (`afMatch`, `qbMatch`).
- `lib/server/` — server-only loaders: `zoho.ts` (**the OAuth client — not to
  be confused with `lib/server/parse/zoho.ts`, the parsers module**),
  `zohoProjects.ts`, `zohoCrm.ts`, `access.ts` (Access tab),
  `propertyPortfolios.ts`, `finance.ts`, `googleSheets.ts`, `googleDrive.ts`,
  `googleCalendar.ts`, `taskNotes.ts`, `matrixTiers.ts`, `projectOverrides.ts`,
  `myTasks.ts`, `proforma.ts`, `roster.ts`, `session.ts`.
- `lib/hooks.ts` — SWR hooks (`useDataset`, `usePeople`, `usePropertyPortfolios`,
  etc.). `lib/fixtures/` — sample data used when a source has no key.
- `data/` — AppFolio JSON snapshots (see Data sources).
- `reference/` — the original claude.ai artifact. Read-only history.

## Running locally

```bash
git clone https://github.com/Samerhanini/hddashboard.git
cd hddashboard
npm install
cp .env.example .env.local   # fill it in; without keys the app shows sample data
npm run dev                  # http://localhost:3000
```

Env vars (names only — get values from Samer or Vercel, never invent them):
`AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, `AUTH_ALLOWED_DOMAIN`, `AUTH_EXTRA_DOMAINS` (optional),
`ZOHO_CLIENT_ID`, `ZOHO_CLIENT_SECRET`, `ZOHO_REFRESH_TOKEN`, `ZOHO_DC`,
`ZOHO_PORTAL_ID`, `GOOGLE_SERVICE_ACCOUNT_JSON`, `ROSTER_SPREADSHEET_ID`,
`ROSTER_SHEET_TAB_ID`, `QBO_CLIENT_ID`, `QBO_CLIENT_SECRET`,
`QBO_REFRESH_TOKEN`, `QBO_REALM_ID`, `QBO_ENVIRONMENT`, `KV_REST_API_URL`,
`ZOHO_TASK_WRITES` (`on` lets the Agenda change Zoho tasks; off by default), `KV_REST_API_TOKEN` (or Upstash's `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`), `CRM_SHEET_API_KEY`, `CRON_SECRET` (signs Vercel Cron calls; the
Proforma nightly pull does nothing without it).

## Shipping a change

1. `git pull` first — Samer, Sina (another agent), and Claude all push to this
   repo. `git fetch origin main` before comparing or branching.
2. Branch from `main`, make the change, run `npm run typecheck` (must be clean).
3. Open a PR against `main`, squash-merge once checks pass. Vercel deploys
   `main` automatically.
4. **Verify live on production** (`https://hanini.vercel.app`) as
   samer@hanini.com — never a preview URL (sign-in on preview URLs fails with
   `redirect_uri_mismatch`). Confirm the exact behaviour requested, measure
   sizes/heights when Samer gives numbers, and report pass/fail per check.
5. Keep PRs small and single-purpose. Name branches descriptively
   (e.g. `t5-legal-100px`, `op-t5-hide-views`).

## UI vocabulary (Samer's names — use them with him)

- **Tier 1** — sidebar top row: 8 squares of 48px. Home (house icon), then
  department letters **HD, BS, UC, SK, VN, OP**, then the Settings gear (admins
  only). Filters projects by department family: Dev = HD + HDO (Opportunities
  stay with Dev), Design = BS + BSO, Build = UC, Venture = HC, Opps = OP
  (J26 projects — **not** Opportunities), Asset = SK → Properties page.
  `.pt-square` is 48×48px; letter squares use 15px/600 type.
  **These six are the only departments shown anywhere** (Aldeeri, Dec 9, 2026):
  every department row, picker, tick list and colour reads `TIER1_DEPTS` in
  `lib/departments.ts` (Sanad page, Timesheets, Settings, Legal, Meetings page,
  Agenda colours). Zoho's HDO/BSO/HC and Sanad's hub names fold into them. The
  only exception, for now: the Sanad page keeps AI, MK and AC squares after the
  six; Sanad's HD + BS Joint hub shows under both HD and BS. A Sanad task or
  meeting also shows under every department ticked on its calendar meeting
  (Meetings page ticks, "Meeting Departments" tab; matched by the calendar event,
  else title + date). Dropping a whole meeting on a Tier 1 square on the Sanad page
  ticks that department on the meeting's calendar event too (two-way).
  Sanad's "Meeting Tasks" tab (every meeting's next steps, written by Sanad) and the
  "Mock Meeting Inbox" test tab join Waiting under their Dept (PM = SK) plus meeting
  ticks; tasks with no Tier 1 department sit under the "—" (No department) square at
  the end of the row. Waiting with no department picked shows only meetings not routed
  to any department (same as "—"); a routed meeting (its hub, or a ticked department)
  leaves that list and shows under each department it is routed to. Each Waiting meeting card
  (and the open meeting) has the six tiny Tier 1 tick boxes, synced with the Meetings page
  ticks (whole series): tick several, or untick; dragging onto a square still works. The tab holds every task and the dashboard decides them in place:
  approve writes Status "Approved", Decided by / at, Project and Dept on the row (nothing
  is copied to a hub Tasks tab); drop writes "Dropped" (Undo puts back "Pending"); edit
  writes Task / Owner / Due. Approved rows show as current tasks (move = new Project/Dept,
  bin = Status "Removed"), skipped if the same task + meeting is already on a hub Tasks tab.
  Repeat notes (Dec 9, 2026): a waiting note that looks like a current task (same hub or
  ticked department; same meeting title or same project; at least 2 shared words, 60% of the
  shorter task, project-name words not counted) shows "Same as current task: …" with
  **Update it** / **New task**. Update it keeps the current task's wording, project and Agenda
  card, takes the note's owner and due date, adds a dated line to a Notes column if the tab has
  one, and marks the note's row Status "Merged" (or an Action note on a hub Inbox row).
  Nothing merges without the click; nothing is written to Zoho.
  Project squares under a Tier 1 department on the Notes view are that department's **active Zoho
  projects** (Dec 9, Aldeeri: "show project boxes from zoho projects not from sanad google sheet"), labelled
  by building (744 / BRO). Sanad's project guesses move onto the Zoho project with the same building; a Zoho
  project travels as key `${hub prefix}|${Zoho name}` (hub by name prefix: HD/VN/OP → Development, BS → Brick
  Studios, UC → Urban Core, SK → Property Management) and `findProject` in `lib/server/sanadInbox.ts` accepts
  it on approve / move, writing the Zoho name as the Project. AI, MK and AC squares keep Sanad's own projects.
  Dec 10 (Aldeeri): the Notes view is a meeting-minutes board only (no Current tasks section). Waiting is a
  Mon–Sun week calendar, each meeting card on its day, with ‹ / › week arrows (counts of older / newer
  meetings), "This week", and a "No date" strip. Approved Meeting Tasks rows now reach the Agenda and
  "my tasks": `loadSanadTasks` adds them (`loadApprovedMeetingTasks` in `lib/server/sanadInbox.ts`), and a
  Zoho project name written as Project ("HD24COMM-Main") matches that project exactly or by building.
  Later Dec 10 (Aldeeri): the Meetings page is ONE view, no Notes / Calendar tabs: department + project squares,
  then **Transcripts** (every meeting's notes in a compact week lined up over the calendar's day columns; cards
  with notes still waiting are highlighted, mapped ones are faded and dashed, rebuilt from the approved tasks'
  Source "Meeting: title, date"), then the Google Calendar week (`MeetingsWeek` with `week` / `onWeek` /
  `embedded`, so the Transcripts arrows move both). Hovering a transcript draws dashed curved lines to its
  departments, its projects and its calendar meeting (`data-ev-id`, else same title on the same day).
  Later still (Dec 10, Aldeeri): no page heading; the calendar is compact (28px an hour, about 12 hours visible, no legend);
  clicking a transcript opens it as a popup over the page (Escape or the backdrop closes it; it fades while dragging so
  squares stay reachable). "Map to no project": every Send to… list offers "HD: no project (department task)", and a
  meeting or task dropped on a department's "— No project" square does the same; key `dept:HD` in `findProject` writes
  Dept (SK as PM) and an empty Project.
  Weeks start on Sunday (Transcripts and calendar). One week bar above Transcripts drives both: round ‹ › arrows,
  "This week / Last week / N weeks ago" + the date range, a This week button, older/newer counts; ← / → keys move a week.
- **Tier 2** — portfolio squares: **All, HG, AX, HR** on project pages;
  **All, HG, HR, 3D** in SK (from the Properties tab on the Roles Matrix sheet).
  The 2 Kirk/JK projects show only under All.
- **Tier 3 (Master Views)** — Projects, **Legal**, People, Sanad (or a blank
  square), and **Timesheets** (clock, Dec 8, 2026: Zoho time logs Weekly (12 week
  columns) or Monthly (Jan–Dec), arrows move the range, in the Sanad page's layout:
  departments row → projects row → person cards with a week/month strip and task lines, your own hours by default; Super Admin/Admin
  see every project plus billable value, Managers their departments' projects,
  everyone else only their own hours — `lib/server/timesheets.ts`; feature
  `timesheets`, Admins only by default). The Finance → Resources table has the
  same Week/Month picker plus All time. **Meetings** (calendar icon; the Sanad page,
  renamed Dec 9, 2026, #173; one view since #187: squares, Transcripts, Calendar); feature `sanad`. **Agenda** (list icon; #159, renamed in #173):
  the Tier 1 department's project agendas (feature `dept-meetings`, Admins only by default).
  (Legal was "Documents" until Dec 5, 2026 — the NDA/LOI page. The internal
  page id is still `'documents'`.)
- **T4** — the Projects section: project tiles in the sidebar (or property
  tiles in SK, each with a portfolio badge + loan count).
- **T5** — the project view bar at the top of a project: People, Agenda,
  Schedule, Finance, Proforma, Legal, Media. (Meetings left the bar Dec 5 and
  lives as a button at the top right of the Agenda page; Resources left the bar
  the same day and lives as a button at the top right of the Finance page.)
  In OP the bar shows only Finance, Legal, Media. On the Properties page the
  bar is Overview, P&L, Leasing, Work Orders.
- **Tier 6** — the brand theme buttons on the Legal page: 48px T1-style
  squares with initials HD, HG, HC, BS, UC, SK (each in its brand's accent
  color; full brand name on hover). They recolor the NDA/LOI letterhead.
- **Sidebar toggle** — a slim chevron tab on the sidebar's right edge (no burger since Dec 8, #149). The dark/light toggle is on Home only.
- **Projects welcome page** — what Projects (Tier 3) and a Tier 1 department open to until a project tile is picked (`components/views/ProjectsWelcome.tsx`).
- Home page — "Welcome to Hanini Hub": stat cards + one fixed-height (320px)
  task card per project, 3 columns, internal scroll. Main column caps at
  1600px on every page; sidebar is 224px.
- Department colors: HD/HDO/HC blue `#2f6fbd`, UC orange `#d9822b`, BS/BSO
  burgundy `#800020`, OP green `#3d9970`. Opportunity badges (HO/BO) are
  inverted wireframes.
- Dark mode colours (Dec 10, 2026): coloured text, icons, borders and faint tints are written
  `oklch(from <colour> max(l, var(--ink-l, 0)) c h)` in `app/globals.css`; dark mode sets `--ink-l:.78`, so dark
  hues are drawn lighter (same hue) and light mode is unchanged. Solid fills with white text keep the base
  colour. Write new coloured text the same way, or it will be hard to read in dark mode.
- Header buttons on Agenda/People pages use `.pt-print-btn` (rectangular,
  32px tall, right-aligned in a flex group) — not the old `.pt-hidden-btn` pill.

## Data sources

- **Zoho Projects** (portal `854982967`, US data centre): 85 projects; tasks,
  phases (milestones), hours from Bulk Time Logs. One Self Client refresh token
  covers Projects + CRM. Task statuses: Open, In Progress, In Review, To be
  Tested, On Hold, Delayed, Closed, Cancelled — there is **no "Completed"**
  status; completed tasks are "Closed". Phases report `is_completed` at the
  top level of the phase response.
- **Zoho CRM** ("hanini" org): 1,373 contacts. People page splits them into
  Development 933 / Design 94 / Construction 223 / Property Management 2 by
  the union of the `Department` and `Department_new` fields; HG Team, LS, SA
  and personals never appear there (121 contacts are in no department).
- **HG-Project Roles Matrix sheet** (`1UYTc4oaOUQYIeLAADJpOSRqazCxQoCpqcCXIHG9rFsY`):
  Roles x Projects (People tab order + CRM confirmation, green `#D9EAD3`),
  Project (portfolio/department/status overrides), Agenda (template view for
  non-HD projects), Task Notes (manual Agenda notes), Access (Settings access
  rules), Properties (40 AppFolio properties with portfolio assignments).
- **Roster sheet** (`1h-64cziAfN6mlFV0nv_2m_DoNnB2BoUqiKVobIkWqQI`, tab `Roster`):
  drives the People tab. Service account
  `hddashboard-roster@hd-dashboard-515821.iam.gserviceaccount.com` (GCP project
  `hd-dashboard-515821`) has Editor on both sheets.
- **AppFolio** (Skye Property Management): static JSON snapshots in `data/`,
  **not** a live API. `appfolio_spend.json` + `appfolio_loans.json` (as of
  2026-11-26: 40 properties, 30 loans) and the Dec 5 snapshots
  `appfolio_income_statement.json`, `appfolio_rent_roll.json`,
  `appfolio_lease_expirations.json`, `appfolio_work_orders.json`
  (as of 2026-12-05). Fresh exports come from AppFolio CSVs via the local
  scripts `build_appfolio_snapshots.py` / `build_appfolio_sk_snapshots.py`
  (kept in the repo root, never deployed).
- **QuickBooks Online** (Dec 11, 2026, Samer: "connect each UC project finance tab to UC QB account"
  + "urban core, brick studios, Hanini development, and hanini group", all under one QuickBooks
  accountant login): one QuickBooks app for the hub (`QBO_CLIENT_ID` / `QBO_CLIENT_SECRET`), four
  companies in `lib/qbCompanies.ts` (UC → Urban Core, BS → Brick Studios, HD → Hanini Development,
  HG → Hanini Group, no department yet). Each is connected once in Settings → Connections (Connect opens
  QuickBooks in a new tab; Super Admin/Admin; `/api/quickbooks/connect|callback|disconnect`); company id
  + rotating refresh token + shared access token live in KV (`qbo:<KEY>:*`, `lib/server/quickbooks.ts`).
  Read only: the hub only runs the CustomerSales and AgedReceivables reports (`/api/quickbooks/sales|ar
  ?company=`, cached 10 min). The project Finance tab shows the department's company (QuickBooks card now
  shows for HD too, above AppFolio). Matching (`qbMatch`): building number + job number (UC153HAL-J04 →
  "153 Halsey J04" or "153 Halsey:J04 …"); without a job, building + street, parent total preferred.
  Until Urban Core is connected it shows sample rows; the others show "not connected yet".
- **Meetings tab**: Gemini "Notes by Gemini" docs from the Google Meet Drive
  folder, parsed into summary + next steps. 8 notes are still unreadable (403,
  not shared with the service account); ~1/3 of notes are owned by others.
- **Agenda topic board** (Dec 8, 2026, `components/views/AgendaBoard.tsx`, topics in
  `lib/agendaTopics.ts`): the T5 Agenda opens on fixed topic cards per department
  (HD: FU SA AP DS CP IN CC OP DC; BS: FU DL CL CN PM CO DC; UC: FU LA SS SB RF CO IC DC;
  VN: FU DE CP LG DC), shown even when empty. Zoho tasks land by task list name (Decide/
  Confirm/Select/Approve → Decisions); Sanad items wait in a purple card until dragged
  onto a topic. Key tasks (overdue, Zoho priority High, starred) lead each card in bold;
  others grey, 3 shown + "more"; due after 14 days folds under Later. Placements and
  stars save to the **Agenda Topics** tab of the Roles Matrix sheet (`/api/agenda-topics`,
  Manager+ only) — never to Zoho or Sanad's sheet. "By phase" switches to the old view.
  **For now (Dec 9, Aldeeri: "just show task lists from Zoho per project, we can unify later") each card is one of
  the project's own Zoho task lists** (in the order Zoho returns the tasks, soonest due first; "No task list" last; phases are not fetched; Sanad items
  are dragged onto a task list card). Dec 10 (Aldeeri): task lists with no tasks (this week or later)
  are left off; "Starred only" (was "Key only") shows just starred tasks; Run meeting moves the current task list
  into a highlighted, expanded "Now discussing" slot above the board (all its tasks shown), and Next / Previous
  move the next card into the slot. Later Dec 10 (Aldeeri: "the page is a bit overwhelming"): each card shows only its
  starred tasks; every other task folds under one "▸ N other tasks · L late" line (Later folds inside it); the Sanad items box
  shows only when something is waiting; one short legend line; one "My items only" toggle. While a meeting runs, every card stays
  on the board: the one in the slot is highlighted with a NOW tag, discussed ones get a green tick, and clicking a card jumps to it.
  Dec 10 (Aldeeri): a project's Agenda has **Agenda | Meetings** tabs (the old Meetings button left the board). The Meetings
  tab is the Meetings page itself (`<SanadView project={…} />`, "should match the one in the meetings master view"): same week bar,
  Transcripts row, popup and compact calendar, without the department / project squares. Transcripts = meetings whose title names
  the building or project, or with a task sent to (or guessed for) this project; the calendar opens on "<building> meetings only"
  (title names it, or a shown transcript has the same title that day; `MeetingsWeek` `match` prop), "My calendar" shows the rest.
  `/api/sanad/pending`, `/api/calendar/meetings` GET and `/api/meeting-depts` GET also accept the `agenda` feature for this.
  Dec 10 (Aldeeri: "delete/complete tasks from the agenda view"): Sanad items on the Agenda have ✓ (done) and ✕ (delete)
  buttons (Manager+). They write only the row's Status on Sanad's sheet ("Done" / "Removed"; hub Tasks tabs and Meeting Tasks,
  never the Mock tab), after checking the row still holds that task; an Undo bar puts the old Status back
  (`/api/agenda/sanad-status`, `setAgendaSanadStatus` in `lib/server/sanadInbox.ts`).
  Sanad items are starred by default (Aldeeri, Dec 10): unstarring saves star value "0" on the Agenda Topics tab.
  Zoho tasks on the Agenda (Dec 10, Aldeeri): ✎ (owner from the project's Zoho people + due date, "Save in Zoho"),
  ✓ (close: the project's own closed status, else the portal's "Closed" 2317912000000016071; Undo puts the old status back),
  ✕ (delete, after "This can't be undone"). Each write reads the task first and stops if its name changed; the project
  must be visible to the person. Needs Zoho token scopes ZohoProjects.tasks.UPDATE + ZohoProjects.tasks.DELETE; without
  them the route answers "The dashboard's Zoho connection can only read tasks so far". **Switched OFF for now** (Aldeeri, Dec 10:
  "make it read only for now, i think we need samer to adjust that"): the buttons show and the route writes only when the Vercel
  env var `ZOHO_TASK_WRITES=on` (after Samer reconnects Zoho with the README scope list). Dragging a Sanad item onto a task list card works again: `/api/agenda-topics` had only accepted
  two-letter topic codes (the "Invalid agenda change" error); it now takes the task list name, saved as plain text.
  Weekly forum updates (Dec 10, Mohammad: "some of our departments write weekly updates on projects in forums ...
  mapped 2 ways"): Settings → Agenda has a per-department Hide / Show switch (column F "Forum updates" = On on the
  Agenda Topic Map tab). When on, a green "Forum update" card above the Sanad items shows the project's newest Zoho
  forum post from the last 7 days with its replies (`components/views/AgendaForum.tsx`, `/api/agenda/forums`,
  `lib/server/zohoForums.ts`, Zoho REST v2 `/restapi/portal/{portal}/projects/{id}/forums/`, cached 5 min). Manager+
  can Reply or Post a new update; it goes into the project's Zoho forum signed "— Name (from Hanini Hub)" (new posts go
  into a category named like "update"/"weekly", else the first, else a new "Weekly updates" category). Mohammad allowed
  these two forum writes. No post this week: editors see one line with "Post this week's update", others see nothing.
  Needs `ZohoProjects.forums.READ` + `ZohoProjects.forums.CREATE` on the Zoho refresh token. Later Dec 10 (Mohammad:
  "make it read only for now, i think we need samer to adjust that"): Reply / Post are hidden and the POST refuses unless
  the env var `ZOHO_FORUM_WRITES=on` (unset = read only); without forum permission, or on any load error, the card shows nothing.
  The Agenda Setup sheet below is kept in place but not read by the board.
  Since Dec 9 (Aldeeri) the topics per department are set on the **Hanini Hub — Agenda Setup**
  Google Sheet (`1ovQlolRdSnLB18rppHJkClnghyY28FGT-n_RSJRnsek`, owned by Aldeeri, service
  account = viewer; `AGENDA_SETUP_SHEET_ID` overrides; first tab is read;
  `lib/server/agendaSetup.ts`, `/api/agenda-setup`): Dept | Topic | Title | Phase words | Task list words | Task name words |
  Check order (columns found by header name). Rows = card order; words are comma-separated, any case, `/regex/`
  allowed; name words, then phase words (the task's Zoho phase), then list words are checked in Check order,
  first match wins, else FU. Since Dec 9 (Aldeeri) HD cards follow HD's Zoho phases (Acquisition, Equity raise,
  Debt financing, Entitlements, Incentives, Design, Pre-construction, Construction, PM & perm financing, Cost
  tracking) and BS/OP cards follow their task lists (BS: Initiation, Entitlements & permits, SD, DD, CD, CA,
  Milestones, Weekly review, 3rd party, Project end). All six Tier 1
  departments (SK and OP start with FU + DC); a department with no rows, or an unreadable
  sheet, keeps the built-in defaults.
- **Agenda notes**: auto-matched from the latest 5 meeting notes (closest line
  per task, threshold 2 matched tokens, first names only, each line used once).
  Manual notes (the `+` button) save to the Task Notes tab only. Since Dec 9
  (Aldeeri: "i dont want writing access to zoho project") they no longer post a
  comment on the Zoho task. (Zoho writes allowed since Dec 10: see Standing rules.)
- **Proforma tab**: reads the HDFM master model (Client Input tab). The service
  account is Editor on the HDFM (shared Dec 3); dashboard writes are limited to
  the 'Active in model' tick and New scenario. Snapshots live in the roster
  sheet's "Scenario Snapshots" tab. Picking a scenario square switches the model
  (no confirm) and loads its live numbers. Snapshots come only from the nightly
  pull (`/api/cron/proforma-nightly`, vercel.json crons 04-09 UTC, works midnight
  to 6 AM US Eastern): each Website Live scenario in turn, then the model goes back
  to where it was. State in the roster sheet's "Nightly Pull" tab.
- **Staff photos** (avatars, Dec 8, 2026): Google Workspace directory photos,
  looked up with the signed-in viewer's own token (sign-in asks for
  `directory.readonly`; People API `searchDirectoryPeople`) in
  `lib/server/avatars.ts`, streamed by `/api/avatar?email=` (private cache,
  staff domains only: `AUTH_ALLOWED_DOMAIN` + optional `AVATAR_DOMAINS`).
  The browser never gets a Google photo URL. `components/Avatar.tsx` shows the
  photo or initials; used on the People tab roster and Settings. Zoho
  Projects/CRM user records have no photos.
- Home task feed: open tasks across all projects assigned to the signed-in
  user (full name or first name match); a total Zoho load failure must error,
  never render as an empty list. The home schedule section was removed; the
  calendar route exists but the UI no longer shows it.

## Access model (Settings page)

- Levels: **Super Admin** (everything, manages access for everyone),
  **Admin** (everything, manages access, but can't change the Super Admin or
  add/promote Admins), **Manager** (own departments + projects, can edit),
  **Associate** (same view, read-only), **Intern** (listed projects only,
  read-only). Blank role = Manager. No Access row = sees everything (fail-open).
  Samer (samer@hanini.com) is Super Admin by email regardless of his row.
- Departments in Settings: the six Tier 1 departments **HD, BS, UC, SK, VN, OP**
  (Dec 9, 2026). HD covers HD + HDO, BS covers BS + BSO, and **VN** grants
  HC-department projects (Ventures — Al Haffar). Older Access rows holding HDO,
  BSO or HC count as HD, BS or VN. A department tick opens every project in that
  department (override, else name prefix). **SK** grants the
  Properties page (SK has no Zoho department). The SK square hides without it.
  The sidebar shows only the Tier 1 squares a person can open (Dec 10, 2026): Home, a
  department ticked for them or holding a project they can see, SK with Properties access,
  the gear for Admins; no blank squares (`canSeeSection` in `components/Dashboard.tsx`).
  A row with no departments and no projects sees only Home.
  The two SK-named Zoho projects (`SK - App Folio Profiles`, `SK-Management Hub`)
  have no department in Zoho and surface only via All or by name.
- Read-only levels are enforced server-side on `/api/task-notes` and
  `/api/roster`, and the UI hides editors for them. The Tier 1 Settings square
  shows only for Super Admins and Admins.
- **Settings tabs** (Dec 10, 2026): People (access list, grouped under Admins / All / each
  Tier 1 department by the first one ticked / No department; groups are fixed when Settings
  opens so a row doesn't jump while editing), Departments (read-only cards: active project
  count, Zoho codes covered, who has it ticked), Features. Everything autosaves; success shows
  nothing, only "Not saved · Retry" on failure. The Features Save button (#126) is gone: each
  change writes the whole table 600 ms after the last click. Tab remembered per browser session.
  **Connections** tab (`/api/connections`, `lib/server/connections.ts`, Admins only): one tiny read
  per service (Zoho Projects, Zoho CRM, Roles Matrix, Roster, Sanad, HDFM), whether Zoho token
  sharing (Vercel KV / Upstash Redis; connected Dec 10) is on, QuickBooks/AppFolio as sample/snapshot, and the viewer's own Google
  sign-in scopes. Service checks cached 2 minutes per server so the tab adds almost no Zoho calls.
  **Agenda** tab (Dec 10, Mohammad, reworked the same day): pick a Tier 1 department, then a two-column
  topic mapper (`components/views/AgendaTopicMapper.tsx`): left = every Zoho task list in the department's
  active projects (`/api/agenda-tasklists?dept=HD`, Admins only, built from the cached per-project task reads,
  kept 10 min), right = topics the admin types (add, rename, reorder, remove). Connect a list to one topic by
  clicking the list then the topic, or dragging it; lines are drawn between; click a line or × to disconnect.
  The department's Agenda board then shows one card per topic holding the connected lists' tasks; an
  unconnected list is not shown; a department with no topics keeps one card per task list. Sanad items drop
  onto topic cards (saved as the topic name). Stored in the Roles Matrix **Agenda Topic Map** tab
  (Dept | Topics (one per line) | Connections ("Task list → Topic" per line) | By | Updated; `lib/agendaSettings.ts`,
  `lib/server/agendaSettings.ts`, `/api/agenda-settings`: GET any signed-in user, POST Admins). Look ahead
  days, unstarred tasks per card and Starred only were removed (the board uses 14 days, starred-only cards);
  the old "Agenda Settings" tab is no longer read.
  **Activity** tab (Dec 10, Mohammad: "we are not technical people, so activity log should be user
  friendly"): every Settings change as a plain sentence ("Samer gave Rana Khalil access to BS · 2h ago")
  with the person's photo, grouped Today / Yesterday / date, filters Everything / People / Features /
  Agenda and By person. Written by the access, features and agenda-settings save routes to the Roles
  Matrix **Activity Log** tab (When | By | Area | Target | Change) via `lib/server/activityLog.ts`
  (never blocks a save); read by `/api/activity` (Admins only). Keep new entries in plain words, no field names.
  **Card style** (Dec 10, Mohammad): Settings uses cards everywhere (`.pt-set-*` in globals.css): a card
  per person (department chips, extra projects, "See what they see"), per feature (Everyone / Selected
  people / Admins only switch, coloured left edge), per department on Agenda, per service on Connections
  (plain-language status; the technical reason only on hover).
- **Features** (Settings page, Features tab; Dec 7, 2026): each
  project view (People, Agenda, Meetings, Schedule, Finance, Resources,
  Proforma, Documents, Media) is set to Everyone / Selected people / Admins
  only, saved to the **Features** tab of the Roles Matrix sheet
  (`lib/server/features.ts`, `/api/features`). No row = Everyone. Super Admins
  and Admins always see every feature. A hidden feature leaves the T5 bar (and
  the Meetings/Resources buttons); the routes refuse it too: `/api/agenda`,
  `/api/task-notes` (Agenda), `/api/meetings` (Agenda or Meetings),
  `/api/roster` (People), `/api/quickbooks/*` (Finance), `/api/proforma/*`
  (Proforma, not the nightly cron). Documents, Schedule, Resources and Media
  share data with other pages, so they are hidden in the UI only.
- **Preview as** (Settings page; Dec 7, 2026): Super Admins and Admins can
  view the dashboard as a person on the access list (button on each row) or
  as an access level (picker at the top; a level preview opens every
  department and project). The view is built from the access and feature
  rules admins already receive; an orange banner shows who is being previewed
  with Exit preview (back to Settings). View only: canEdit is off, Settings is
  hidden, and every non-GET call to `/api/*` is refused in the browser while
  previewing (`proxy.ts` also refuses any write carrying the preview header).
  Person previews send `x-preview-as: <email>` on every read;
  `lib/server/preview.ts` (`readIdentity`) answers as that person only after
  checking the signed-in user is a Super Admin/Admin (403 otherwise). Used by
  `/api/my-tasks` (Home shows their tasks) and the feature checks on the API
  routes. A level preview has no person, so Home shows no task list.
- Department overrides live in `lib/rules.ts` (`DEPT_OVERRIDES`): HDO =
  HD111MAI-SCH + HDRUSTMALL-Main; BSO = 7 On Hold BS projects. `-J26-` in a
  project name ⇒ OP.

## Standing rules

- **Never print, repeat, or log any token, client secret, or key.** (Samer's
  rule, Nov 26, 2026.)
- **No writes to Zoho CRM or Zoho Projects without Samer's explicit go-ahead
  each time** — no merges, deletes, department pushes, or task edits. Zoho
  Projects is read-only for the dashboard (Aldeeri, Dec 9, 2026; the old
  Agenda-note comment write was removed), with ONE exception (Aldeeri, Dec 10,
  2026: "yes, give access for a 2 way comm to zoho, to delete or complete is
  fine … or change owner or date is fine"): from the Agenda a Manager+ can close a
  Zoho task (Undo reopens it), delete it (asks first), change its owner, change its
  due date — `lib/server/zohoTaskWrite.ts`, `/api/agenda/zoho-task`; OFF until env `ZOHO_TASK_WRITES=on`. Nothing else
  is written to Zoho. Sanad tasks stay in the dashboard and Sanad's sheet, in their own colour.
- **Never show `budget.cost_per_hour`** (internal staff cost). Billable rates
  only (`invoice` field, falling back to `budget.rate_per_hour`).
- Verify every change live on production before reporting it done. Treat
  automated verification reports as loose paraphrase — re-check quoted copy
  and specifics against the shipped code when they matter.
- Samer's review preference: for visual dashboard work he wants to see it
  before it goes live, unless he says "go live" / "lets go live". Small
  changes he asks for directly (labels, buttons, layout tweaks) go live
  without a preview.
- `components/DeptTabs.tsx` was deleted on remote `main` (PR #46) but still
  shows in some local clones with a stale git index, producing one expected
  `tsc` error (`selectDept` does not exist). Ignore that one error; any other
  typecheck error is real. (A fresh clone does not have it.)
- **The team is non-technical** (Aldeeri, Dec 10, 2026: "we are not technical people"). Every
  on-screen label, message, empty state and log line uses plain words, never field names, codes or
  error jargon (technical detail only on hover). Replies to the team are plain-language too.
- Do not add new dependencies without asking. Do not rename the
  `reference/` folder or the FormsView letterhead "Hanini Group" wording
  (company name, not app name).

## Where things stand (Dec 10, 2026, main after #198)

Recent work, newest first: **#224 Finance: Contracts card (Dec 12, Samer's "go live") — under the QuickBooks card on every project Finance tab: Owner contracts (QuickBooks invoices per customer/job; amount = the customer's income budget, set only for 153 Halsey J04) and Subcontracts (bills grouped by building + job + vendor from numbers like UC153HAL-S21AIR1-R01; amount = purchase orders numbered the same way, none yet). Billed = totals, paid = billed minus open balance. `/api/quickbooks/contracts|owner-contracts`, `loadQbContracts` / `loadQbOwnerContracts` in `lib/server/finance.ts`.** · **#211 QuickBooks for four companies, read only (merged Dec 11, Samer's "go live") — Settings → Connections has a Connect button per company (Urban Core, Brick Studios, Hanini Development, Hanini Group); the project Finance tab reads its department's company; matching checked against UrbanCore's real customers (7 of 10 UC projects match; 24 COMM J01, 153 HAL J09, 15 STAT J02 have no QuickBooks job). No "Hanini Development" company exists under the accountant login (Dec 11): asked Samer which company HD reads.** · **#198 Agenda: Sanad items drop onto task list cards again (no more "Invalid agenda change"); Agenda | Meetings tabs inside a project's Agenda, listing that project's meetings (notes, Sanad task sources, calendar).** · **#196 Settings: Agenda and Activity tabs, card style everywhere (merged Dec 10, Aldeeri) — Settings tabs are now People, Departments, Features, Agenda (per-department board settings: look ahead days, tasks per card, Starred only, hide / lead task lists), Connections and Activity (every Settings change as a plain sentence with the person's photo); a card per person, feature, department and service.** · **Zoho token sharing on (Dec 10)** — Upstash Redis is connected in Vercel, so #183 shares one Zoho access token across instances; back-to-back deploys no longer need spacing (Aldeeri: "why not just deploy all now"). · **#195 Meetings page compact (merged Dec 10, Aldeeri's "merge all") — no heading; transcripts open as a popup; "Map to no project" makes a department task (key `dept:HD`); compact calendar (28px an hour); weeks start Sunday; one week bar with ← / → keys moves Transcripts and the calendar together.** · **#194 Dark mode: lighter department colours (merged Dec 10).** · **#193 Agenda quieter + Run meeting progress (merged Dec 10, Aldeeri's "merge all") — only starred tasks show on each card, the rest fold under "N other tasks"; Run meeting keeps every card on the board, highlights the one being discussed (NOW) and ticks discussed ones; "My items only" toggle; the Sanad box hides when empty.** · **#192 Sidebar shows only the Tier 1 squares a person can open (merged Dec 10, Aldeeri's "merge all"; an Access row with no departments or projects sees only Home) — Home, departments ticked for them or holding a project they can see, SK with Properties access, the gear for Admins; no blank squares (Tier 1 or Master Views). Found via Dunya: her Access row was empty, so she saw no projects.** · **#190 Settings: People / Departments / Features / Connections tabs (merged Dec 10).** · **#188 Saved legal docs: rows whose Google Doc is in Drive's trash are cleared on list load (merged Dec 10, Aldeeri's "merge all") — `pruneTrashedRows` checks each listed Doc with the viewer's own Drive token, then the service account (it often can't see files people save into project folders); only a definite trashed clears a row, after re-checking its Doc id; alive Docs cached 10 min.** · **#187 Meetings page is one view (merged Dec 10, Aldeeri's "merge all") — department + project squares, then Transcripts (compact week over the calendar's day columns; waiting highlighted, mapped faded), then the Google Calendar week, one set of week arrows; hovering a transcript draws dashed lines to its departments, projects and calendar meeting.** · **#186 Meetings Notes as a minutes board (merged Dec 10) — no Current tasks; Waiting as a Mon–Sun week; approved Meeting Tasks rows reach the Agenda and "my tasks", matched to Zoho project names.** · **#184 Agenda: "Starred only", empty task lists skipped, Run meeting "Now discussing" slot above the board, no phase fetch (fewer Zoho calls), error shows the reason + Try again (merged Dec 10).** · **#185 Sanad: Google token read from the session cookie when sending tasks (merged Dec 9).** · **#183 Zoho access token shared across instances through Vercel KV when KV env vars are set; 60 s back-off after a failed renewal (merged Dec 9). Space out merges: rapid deploys can hit Zoho's token limit ("Couldn't load your tasks").** · **#181 Sanad repeat notes (merged Dec 9, Aldeeri's "merge everything") — a waiting note that matches a current task offers Update it / New task; Update it keeps the task's wording, project and Agenda card, takes the note's owner + due, marks the note Merged; sheet only.** · **#180 Agenda notes no longer post comments to Zoho tasks (merged Dec 9) — Zoho Projects is read-only for the dashboard.** · **#179 Notes view project squares are the department's active Zoho projects (merged Dec 9); Sanad guesses fold onto them by building.** · **#176 Agenda cards are the project's own Zoho task lists (merged Dec 9); the Agenda Setup sheet + reader stay in place, unused.** · **#177 Saved legal docs: index rows written to A:K explicitly (merged Dec 9, main e68d6db, Aldeeri's "merge") — Sheets append had put five saves into D:N after Delete cleared rows, so the Documents tab couldn't see them; saves now write the next row directly, and `repairShiftedRows()` moves shifted rows back (clearing ones whose Doc is trashed) on list load, save, edit and delete.** · **#173 Sanad page renamed Meetings; the calendar moved there; old Meetings page renamed Agenda (Dec 9, Aldeeri's "merge all") — the Tier 3 square that was Sanad is now Meetings (calendar icon) with Notes (the Sanad board) and Calendar (the Google Calendar week grid) tabs; the department page from #159 is now Agenda (list icon), its project agendas only. Internal ids unchanged (page `sanad` / `meetings`, features `sanad` / `dept-meetings`; Settings labels "Meetings page" / "Department agenda"); the calendar and meeting-depts routes accept either feature.** · **#172 Sanad: routed meetings leave the main Waiting list; Tier 1 tick boxes on each Waiting meeting card (Dec 9).** · **#170 Saved legal docs match the on-screen letter (merged Dec 9, main ee8991a, Aldeeri's "merge") — `components/views/docHtml.ts` copies the preview to scale (11pt body, every size in pt, headings as plain paragraphs, letterhead rule as a one-cell table); `lib/server/legalLayout.ts` then sets US Letter + the preview's margins, widens tables to the text column and keeps rows on one page via the Docs API (Drive's HTML import ignores `@page` and shrinks tables to 6.5in). Signed-in live save still to do.** · **#168 Sanad: Meeting Tasks rows are approved, dropped and edited on the dashboard (merged Dec 9, main 7a6d483, Aldeeri's "merge") — the decision is written on the row itself (Status Approved/Dropped/Removed, Decided by/at, Project, Dept); nothing is copied to a hub Tasks tab; rows already on a hub Tasks tab are skipped. Signed-in live check still to do.** · **#164 Department ticks save (merged Dec 9, main b434097, Aldeeri's "merge all") — the first save creates a missing Roles Matrix tab (Meeting Departments, Agenda Topics) instead of failing with "Google Sheets didn't answer"; a tick on one meeting of a repeating series saves under the series id (`recurringEventId`) so every week shows it.** · **#162 Tier 1 departments everywhere (merged Dec 9, main 0c095ba, Aldeeri's go-ahead) — `lib/departments.ts` is the one department list (HD BS UC SK VN OP); Sanad, Timesheets, Settings ticks, Legal (OP added), Agenda and Meetings page colours read it; a Settings department tick now opens the department's ordinary projects too (name-prefix fallback).** · **#161 Meetings tab = Google Calendar week view + two-way sync + department ticks (Dec 9, Aldeeri's go-ahead) — 24-hour grid with NJ and Amman hour columns, every event shown (declined faded); add / edit / delete your own events and RSVP from the dashboard (sign-in now asks for `calendar.events`, so everyone signs out and in once; `POST /api/calendar/meetings`, `PATCH|DELETE /api/calendar/meetings/[id]`); tiny Tier 1 department tick boxes on each meeting (several allowed) saved to the Roles Matrix "Meeting Departments" tab (Event ID, iCal UID, Departments, Title, Start, By, Updated; `/api/meeting-depts`, Manager+ to tick) for Sanad to read. Signed-in live check still to do.** · **#159 Meetings page (Dec 9, Aldeeri's go-ahead) — new Tier 3 "Meetings" square (calendar icon; feature `dept-meetings`, Admins only by default; `components/views/DeptMeetingsView.tsx`): a department dashboard for the Tier 1 department, with Agenda and Meetings tabs. Agenda = the department's project squares, pick one for its topic board. Meetings = the signed-in person's own Google Calendar meetings a week at a time in Mon–Sun columns (`/api/calendar/meetings`, `loadMyMeetings` in `lib/server/googleCalendar.ts`; declined/cancelled/solo events left out), department meetings by default (title starts with the code or names a project's building), "All my meetings" for the rest. The Agenda topic board lost its department and project rows (also inside a project); clicking a card's title opens it full width with task / date / person / status for key tasks and the rest folded. Signed-in live check still to do.** · **#160 Sidebar: scrollbar beside the tiles, 4 squares per row (merged Dec 9, main e716f88).** · **#158 Sanad: open a person card full width on click; tasks grouped by project (merged Dec 9, main 764f325).** · **#155 Agenda topic board (merged Dec 8, ~5:52 PM Amman, main 7019916, Aldeeri's go-ahead) — the T5 Agenda opens on fixed topic cards per department in the Sanad layout (department + project squares); Sanad items wait in a purple card and are dragged onto topics; key tasks (LATE / HIGH / ★) lead each card, the rest grey with "+ more", Later fold after 14 days; Run meeting; By phase keeps the old view; placements + stars in the new Agenda Topics tab. Production deploy succeeded; signed-in live check still to do.** · **#149 Sidebar chevron, theme toggle on Home only, Projects welcome page (merged Dec 8, ~4:36 PM Amman, main b298fc2, Aldeeri's go-ahead) — the topbar burger is gone; a slim chevron tab on the sidebar's right edge hides/shows it (fixed at the page's left edge when hidden); the dark/light toggle shows on Home only; the Projects master view and Tier 1 departments open a Projects welcome page (counts + "Pick a project on the left") instead of the first project — nothing is auto-picked any more.** · **#142 Sign-in for the group's other domains (merged Dec 8, ~1:15 PM Amman, main adf0d80, Aldeeri's go-ahead) — brick-studios.com, ubuilders.com and skyemanage.com sign in like hanini.com (Workspace `hd` must be a listed domain); haniniconsulting.com deliberately left out. If the GCP OAuth consent screen is Internal and those are separate Workspaces, it must be switched to External.** · **#130 Proforma Compare winner card same height (merged Dec 7, ~5:08 PM Amman, main 7daea0d) — the "★ Best …" tag sits on the card's top border, so all cards keep one height and rows line up.** · **#128 Proforma Compare line chart (merged Dec 7, ~4:31 PM Amman, main c94889f) — one 150px smooth line chart at the top of Compare, x = the scenarios across the box; click a row in the scenario cards to chart that number (one at a time; the row highlights across all cards); winner green with ★ plus Winner/Lowest pills; the winning card gets a green outline and a "★ Best …" tag.** · **#126 Settings Features: one Save for the whole table (merged Dec 7, ~4:22 PM Amman, main 16304db) — a single Save under the Features table writes every feature's setting in one Sheets update.** · **#125 Settings feature rollout switches (merged Dec 7, ~4:17 PM Amman, main 2b96d8a, Aldeeri's go-ahead) — each project view is Everyone / Selected people / Admins only from the Features section of Settings (Features tab on the Roles Matrix sheet); hidden views leave the T5 bar and their API routes refuse them; no row = Everyone; Super Admins/Admins see all. Plan: roll out Agenda first.** · **#123 Proforma Schedule inside Results (merged Dec 7, ~4:16 PM Amman, main 2e8d51e) — the Schedule is a sub-section of the Results box, so minimizing Results hides it too.** · **#121 Proforma polish (merged Dec 7, ~4:11 PM Amman, main 8792872) — the picked scenario's description is a card (name, "In the model now"/"Switching the model…", loan and incentive tags); the project facts band at the top is lightly tinted blue; Results, Sources & Uses and Compare each have a Minimize/Expand toggle remembered per browser.** · **#119 Proforma picked scenario highlights at once, 96px (merged Dec 7, ~3:30 PM Amman, main 9e8748e) — the clicked square fills immediately and the old live one goes plain; its dot pulses until the model has switched; the picked square (right end) is 96px.** · **#117 Proforma auto-switch + nightly pull (merged Dec 7, ~3:22 PM Amman, main cb64b26) — scenario squares in one row, picked one slides to the right end with its description; picking switches the model with no confirm, saved numbers show at once and the rest shows loading until the model settles; Save/Delete snapshot removed; snapshots come from the nightly pull (/api/cron/proforma-nightly, CRON_SECRET set in Vercel Production Dec 7). Same day, in the HDFM itself: workbook carry + purchase payments now computed inside the model (hidden tabs WB Inputs / WB Carry), so a cross-project switch settles in ~12 s instead of 2-4 min.** · **#116 Proforma simpler page (merged Dec 7, ~1:49 PM Amman, main d2edaa5) — no status/snapshot-date lines; Results, Schedule, Sources & Uses and Compare each in a box; S&U as cards with plain titles; Compare as read-only cards with the six key numbers, best in green.** · **#114 Proforma tab redesign (merged Dec 7, ~1:16 PM Amman, Aldeeri's go-ahead) — project fact boxes at the top (address, type, units/mix, areas, stories, land), 48px scenario squares showing the model's codes grouped by loan letter (only Website Live scenarios), metric boxes in the same square style, to-scale timeline with a Today marker, Sources & Uses as Uses / Construction / Perm columns with a $ · $/GSF · $/Unit switch, read-only Compare (no 'vs Base').** · **#115 Proforma follows the new Client Input layout (merged Dec 7, ~1:12 PM Amman, main df768e6) — header rows found by their column-A labels (lib/server/clientInputLayout.ts), Make active ticks the 'Active in model' row (row 5 now), New scenario copies the row 2 Scenario formula so the model names it (A.1, D.2…; no Name field), summary built from loan pair + incentives + lender, old snapshot names (Base, Freddie…) renamed to codes on first read (lib/server/proformaLegacyNames.ts).** · **#111 Sign-in page uses device-width viewport so it fits a phone screen (merged Dec 7, ~12:06 AM, main 28aede6) — the dashboard's fixed 1440px viewport pushed the sign-in button below the fold on a phone; the sign-in page alone now exports its own viewport (device-width, initial scale 1). Verified live Dec 7 ~12:07 AM on Samer's iPhone: heading, subtitle, and "Sign in with Google" button all visible at once, no scrolling. Phone blank-page mystery closed: it was never blank, the button was below the fold.** · **#110 Save legal docs into the Hanini Hub shared drive (merged Dec 6, ~11:47 PM, main aac42e9) — the service account has no storage quota, so files now go into the "Hanini Hub" shared drive's "Hanini Hub — Legal Documents" folder (fixed folder id 1ip49YKJ4FYamnvnucWDW0DYeI2nHf5EV, env-overridable LEGAL_DOCS_FOLDER_ID); every Drive call carries supportsAllDrives. VERIFIED LIVE Dec 6 ~11:52 PM: all five test documents saved under HD24COMM-Main (NDA + 4 LOIs, Party 2 Test Counterparty LLC) — each shows "Saved to Drive: Google Doc · PDF", all five list on the 24 Commerce Documents tab, all 10 files sit in the shared-drive folder, and the Legal sheet tab holds 5 rows. Save to Property / Project WORKS end to end. Test saves left in place per Samer's instruction.** · **#109 Save legal docs: create the Doc through Drive, not the Docs API (merged Dec 6, ~11:27 PM, main cf739ff) — the Docs API documents.create call failed for the service account with 'The caller does not have permission' (no My Drive for a subject-less service account), so createGoogleDoc now creates the Doc through the Drive API directly into the folder. Re-test Dec 6 ~11:29 PM: the permission error is GONE, but the save now fails with 'Service Accounts do not have storage quota' — the service account can create folders but not files; the fix Google names is a shared drive (or domain-wide delegation). Resolved Dec 6 ~11:42 PM: Samer chose a new 'Hanini Hub' shared drive (he's only a reader on HG-General; Lubna Yasin is its organizer). Shared drive created (id 0AF6ecmHJBvIoUk9PVA), folder 'Hanini Hub — Legal Documents' inside it (id 1ip49YKJ4FYamnvnucWDW0DYeI2nHf5EV), service account added as Content Manager. See #110. NOTE: the Role / Role Title dropdown styling fix (globals.css, built Dec 6 ~11:00 PM) is still UNPUSHED — separate PR, do not bundle it.** · **Rename to hanini.vercel.app — DONE Dec 6 (Vercel project renamed hddashboard → hanini; hanini.vercel.app added as a second Production domain, old hddashboard-five.vercel.app still works; GCP OAuth client "Vercel" lists both callback URIs; sign-in verified end to end on hanini.vercel.app Dec 6 ~10:55 PM; matrix CRM Apps Script Code.gs DASHBOARD_URL updated to hanini.vercel.app and saved Dec 6 ~11:13 PM). RESOLVED Dec 6 ~midnight: it was never blank — on his iPhone Chrome the sign-in page renders large and the "Sign in with Google" button sits below the fold; he had to scroll down to find it. (Verified the page itself renders fine in the in-app browser on his iPhone, cloud browser, Mac Chrome, and curl as iPhone UA.) Open follow-up, not yet asked: make the sign-in page fit a phone screen so the button shows without scrolling.** #108 Project Documents tab shows saved documents only (template cards off the project Documents tab; it lists only saved documents; templates stay on the master Legal page; the department-tick system is now unused but left in place) · #107 Party cards: Partner role and Role Title dropdown (Role gains Partner; Role Title dropdown — GP, LP, Managing Partner, Partner 1, Partner 2, Partner 3 — next to it on line 1; both metadata, neither changes the letter) · #106 Languages box starts right after Sign out again (greeting absolutely positioned so the long greeting text no longer stretches the left column; box starts 9px after Sign out, verified live) · #105 Greeting line back under the burger; start on Home and All (name-and-date line restored under the burger, big "Welcome" heading removed, page start forces Home in T1 + All in T2 and clears stale department hashes; verified live Dec 6, 10:26 PM: greeting text, no Welcome heading, Home + All selected) · #104 Legal page polish: Parties, collapsed cards, uniform card titles (section 1 is Parties with Party 1 and Party 2 loading collapsed; LOI descriptions uniform; card titles 22px) · #103 Use exact legal-tab FormsView with Save to Drive label (follow-up restoring the exact granted FormsView; verified on main the button still reads "Save to Property / Project", so the rename is live) · #102 Fix topbar buttons stacking; remove greeting line (PR #100 had deleted the .pt-topbar-row rule, stacking the three buttons vertically; grid reverted to the plain flex topbar, greeting line gone — **correction in #105: the greeting line was the wrong thing to remove; it came back under the burger and the big "Welcome" heading went instead; page start also forces Home + All**) · #101 Saved legal docs index moves to the Legal tab (index now on the "Legal" tab with a Parties column listing all parties; the "Save to Property / Project" button label shipped with it) · #100 Languages box spans Sign out to logo; adds Portuguese (home topbar is a two-row grid; box runs from Sign out to the hub logo; 18px unbolded; "Bem-vindo" sixth greeting) · #99 Legal cards: no department toggles, bigger titles, descriptions (toggles off every card; titles back to 28px; description line restored; per-department visibility now editable only on the sheet's Legal Docs tab) · #98 T5 Legal tab renamed Documents (project page tab + heading; master Tier 3 Legal page unchanged) · #97 Sign out by light/dark; languages spread out (Sign out back in the burger row; Welcome leads the five greetings, spread evenly, semibold) · #96 Languages box: exact 48px and centred (border-box on the box; logo's margin-left:auto dropped so the box's auto margins centre it — fixed the measured 50px height and ~125px left-of-centre) · #95 Greeting under the burger (Good evening line below the burger, lined up with Tier 1 row 2) · #94 Topbar alignment + languages box (48px controls top-align with Tier 1 row 1; multilingual Welcome in a 48px box in the topbar, centred between Sign out and the hub logo) · #93 Dark hub logo matches T1 Home tile ("hub" in #2f6fbd blue on the 12%-blue-tinted dark tile, replacing white on solid navy) · #92 Welcome heading in five languages ("Welcome" + Bienvenido · Hoş geldiniz · स्वागत है · أهلاً وسهلاً on the right) · #91 Legal documents: Save to Drive (Google Doc + PDF) — "Save to Property / Project" button on NDA/LOI forms, service-account folder "Hanini Hub — Legal Documents" shared with samer@hanini.com, index in the "Legal" tab on the Roles Matrix sheet (Date | Project | Property | Document | Parties | Doc URL | PDF URL | Doc ID | PDF ID | Saved by; all parties, not just the counterparty), saved section in the project Legal tab and on the Properties Overview; saved files are plain text only, no letterhead; placeholder fix included · #90 Hub logo light and dark versions (dark is Option C, white on solid navy, public/hub-logo-dark.png; theme toggle switches via html[data-theme="dark"], CSS-only; globals.css rules landed at end of file after an upload grant failure — functionally identical) · #89 Hub logo to the far right of the home topbar (margin-left:auto, still 100x100) · #88 Hub logo at 100px + LOI Project Name with Zoho search (verified live Dec 6, 9:08 PM: logo exactly 100×100, controls centred; party cards five-line; Project Name below Property address, typing "744" lists Zoho projects, picking HD744BRO-Main fills it; sections still 1 People / 2 Property or Project Description / 3 Financials / 4 Terms) · #87 Hub logo on the home page (Claude's Option A — navy "hub" on white with navy border — cropped from the options sheet to public/hub-logo.png, home topbar only) · #86 Party cards: five-line layout (Role / Contact + Company / Street + City, state / Email / Signer + Signer title; Email now on NDA cards too) · #85 LOI sections (1 People, 2 Property or Project
Description, 3 Financials, 4 Terms; Property address is an AppFolio search
over the 40 properties; party roles gain 'Escrow agent') · #84 parties list on
every legal doc (same People section everywhere; Role dropdown Buyer/Seller/
Landlord/Tenant/Broker on the same line as Contact Name; LOI letters read
their people from the parties list, one signature block per counterparty) ·
#83 NDA party cards: collapse chevron left of the Party label · #82 NDA
parties compact (the Contact name field IS the Zoho CRM search; street + city
share a line, signer + title share a line) · #81 NDA parties list (the NDA People section is a
parties list — Party 1 Hanini prefilled, Party 2 empty, + Add party, min 2;
each party card has its own Zoho CRM picker plus company, address, signer and
title, and collapses to just the name; intro, §9 and signature blocks follow
the list; superseded by #84, which put the same list on the LOIs) · #80 Proforma readable
scenario picker · #77 Legal tab filtering fix (project Legal tab now
resolves the project's department with `legalDeptForProject` in lib/rules.ts —
name-prefix fallback, since rowDept is null for ordinary projects — and shows a
loading note while ticks load) · #76 Corrected Legal model (the Tier 3 Legal
page is the master view: it shows ALL documents always, toggles are the config;
each project's T5 Legal tab shows only the documents ticked for that project's
department; clicking a doc in the project tab opens its form on the master page
via legalDocRequest) · #75 Legal document department toggles (each card has
five 20px toggles HD/BS/UC/SK/VN; ticks save to a "Legal Docs" tab on the Roles
Matrix sheet via `lib/server/legalDocs.ts` + `/api/legal-docs`; card titles
18px; description lines removed; cards are divs with button behaviour) · #74
Legal document cards 100px tall (NDA + 4 LOIs; reverts #73) · #73 T5 Legal
button 100px (reverted by #74) · #72 T3 Documents→ Legal + Tier 6 brand squares · #71 Resources moved into Finance · #70 Agenda
buttons match People (32px, right-aligned) · #69 Legal + Media T5 buttons,
Meetings moved into Agenda · #68 OP T5 hides People/Agenda/Schedule/Proforma ·
#67 OP T4 cleanup · #66 SK + VN departments in Settings · #65 SK views
(Overview/P&L/Leasing/Work Orders from AppFolio) · #64 access levels ·
#63 Settings gear to Tier 1 · #62 Settings hint to the top · #61 T4 property
tiles in SK · #60 SK property portfolios + "Master Views" · #59 "DEPARTMENT"
title removed · #58 Active/Opportunities bar · #57 Tier 1 letters · #56 Tier 1
rename to codes · #55 Settings team list name-only · #54 Tier 1 icons redo.

## Open items (do not start these without Samer saying so)

- **Legal and Media view content**: buttons + placeholder pages exist; Samer
  has not said what belongs in them.
- **OP Meetings**: since #69, OP projects cannot reach the Meetings view (no
  button in the bar, no Agenda view in OP). Flagged to Samer; awaiting his call.
- **Logo**: recommended direction is to keep the red "h" and build the hub
  into the letter (arch as hub node with spokes); a concept image exists but a
  designer must vectorize it before it can replace `app/icon.png`.
- **QuickBooks**: code ready for four companies; Samer creates the QuickBooks app + connects each company (see Data sources).
- **8 Gemini meeting notes still 403** (share them, or domain-wide delegation
  via `GOOGLE_IMPERSONATE_USER`).
- **HG team Access rows**: 21 people seeded Dec 4; only Samer's row (Super
  Admin) and one test save are confirmed — whether Samer has ticked departments
  for the rest is unknown.
- **Contacts review sheet**: the Department dropdown on the HG Main tab is
  degraded (not a real dropdown list); rebuilding it needs his go-ahead.
- The "Zoho Contacts Review" sheet and the contacts cleanup are a separate
  workstream (own chat) — do not mix it into dashboard changes.
