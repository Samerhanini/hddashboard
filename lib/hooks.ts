'use client';

import type {
  AgendaMarkRow, AgendaNoteRow, AppfolioIncomeStatementRow, ComplianceRow, AppfolioLeaseExpirationRow, AppfolioLoanRow, AppfolioRentRollRow, AppfolioSpendRow, AppfolioWorkOrderRow, ContactActivity, CrmContactRow, HoursRow, LegalDocRow, ManualTaskNote, MeetingRow,
  MeetingDeptRow, MyMeetingEvent, MyTaskRow, PhaseRow, ProformaSection, ProjectRateRow, ProjectRow, PropertyPortfolioRow, QbArRow, QbContractRow, QbOwnerContractRow, QbSalesRow, RosterRow, SanadTaskRow, SavedLegalDocRow, TaskRow, TimeEntryRow, TodayEvent,
} from './types';
import type { AgendaSetupRow } from './agendaTopics';
import type { AgendaSettingsRow } from './agendaSettings';
import useSWR from 'swr';
import { useDataset } from './useDataset';
import { RULES } from './validate';

// One hook per dataset in reference/datasets.json. Passing null/false skips the request.
// SWR shares a request between every component that uses the same hook and argument.

/** projectTasks: open tasks of the selected project (Schedule view). */
export const useProjectTasks = (projectId: string | null) =>
  useDataset<TaskRow>(projectId ? `/api/projects/${projectId}/tasks` : null);

/** projectPhases: phases (milestones) of the selected project. */
export const useProjectPhases = (projectId: string | null) =>
  useDataset<PhaseRow>(projectId ? `/api/projects/${projectId}/phases` : null);

/** projectHours: logged hours per task owner on the selected project. */
export const useProjectHours = (projectId: string | null) =>
  useDataset<HoursRow>(projectId ? `/api/projects/${projectId}/hours` : null);

/** projectRates: billable rate per hour for each user on the selected project (Zoho Projects users). */
/** projectTimeEntries: the project's logged hours by day, for the Resources period picker. */
export const useProjectTimeEntries = (projectId: string | null) =>
  useDataset<TimeEntryRow>(projectId ? `/api/projects/${projectId}/time-entries` : null);

/** Whether the Agenda may change Zoho tasks (env ZOHO_TASK_WRITES=on; off by default since Dec 10, 2026). */
export const useZohoTaskWrites = (on = true) =>
  useSWR<{ enabled: boolean }>(on ? '/api/agenda/zoho-task' : null, (u: string) => fetch(u).then((r) => (r.ok ? r.json() : { enabled: false })), { revalidateOnFocus: false });

/** The people on a Zoho project (Agenda's change-owner picker). */
export const useProjectPeople = (projectId: string | null) =>
  useDataset<{ id: string; name: string; email: string }>(projectId ? `/api/projects/${projectId}/people` : null);

export const useProjectRates = (projectId: string | null) =>
  useDataset<ProjectRateRow>(projectId ? `/api/projects/${projectId}/rates` : null);

/** projects: every Zoho project (name, status, portfolio) — the LOI Project Name search. */
export const useProjects = (on = true) => useDataset<ProjectRow>(on ? '/api/projects' : null);

export const useQbSales = (company: string | null = 'UC') => useDataset<QbSalesRow>(company ? '/api/quickbooks/sales?company=' + encodeURIComponent(company) : null);
export const useQbAr = (company: string | null = 'UC') => useDataset<QbArRow>(company ? '/api/quickbooks/ar?company=' + encodeURIComponent(company) : null);
export const useQbContracts = (company: string | null = 'UC') => useDataset<QbContractRow>(company ? '/api/quickbooks/contracts?company=' + encodeURIComponent(company) : null);
export const useQbOwnerContracts = (company: string | null = 'UC') => useDataset<QbOwnerContractRow>(company ? '/api/quickbooks/owner-contracts?company=' + encodeURIComponent(company) : null);
export const useAfSpend = (on = true) => useDataset<AppfolioSpendRow>(on ? '/api/appfolio/spend' : null);
export const useAfLoans = (on = true) => useDataset<AppfolioLoanRow>(on ? '/api/appfolio/loans' : null);
export const usePropertyPortfolios = (on = true) => useDataset<PropertyPortfolioRow>(on ? '/api/property-portfolios' : null);
export const useLegalDocs = (on = true) => useDataset<LegalDocRow>(on ? '/api/legal-docs' : null);

/** compliance: entity registrations + annual due dates from the HG-Hub Compliance sheet. */
export const useCompliance = (on = true) => useDataset<ComplianceRow>(on ? '/api/compliance' : null);

/** Saved legal documents (the "Legal" tab): filter by Zoho project
 * name and/or the property string, or fetch all when neither is given. */
export const useSavedLegalDocs = (project?: string | null, property?: string | null) => {
  const q = new URLSearchParams();
  if (project) q.set('project', project);
  if (property) q.set('property', property);
  const s = q.toString();
  return useDataset<SavedLegalDocRow>(`/api/legal-saved${s ? `?${s}` : ''}`);
};

/** SK views (Dec 5 2026): the four AppFolio snapshot datasets for the Properties page. */
export const useAfIncomeStatement = (on = true) =>
  useDataset<AppfolioIncomeStatementRow>(on ? '/api/appfolio/income-statement' : null);
export const useAfRentRoll = (on = true) =>
  useDataset<AppfolioRentRollRow>(on ? '/api/appfolio/rent-roll' : null);
export const useAfLeases = (on = true) =>
  useDataset<AppfolioLeaseExpirationRow>(on ? '/api/appfolio/lease-expirations' : null);
export const useAfWorkOrders = (on = true) =>
  useDataset<AppfolioWorkOrderRow>(on ? '/api/appfolio/work-orders' : null);

/** meetings: Gemini notes whose title contains the building key ('none' when the project has no usable key). */
export const useMeetings = (bldg: string | null) =>
  useDataset<MeetingRow>(bldg && RULES.bldg.test(bldg) ? `/api/meetings?bldg=${encodeURIComponent(bldg)}` : null);

export const useAgendaNotes = (on = true) => useDataset<AgendaNoteRow>(on ? '/api/agenda' : null);
export const useRoster = (on = true) => useDataset<RosterRow>(on ? '/api/roster' : null);

/** Manual task notes (the "Task Notes" tab of the Project Roles Matrix sheet). */
export const useTaskNotes = (on = true) => useDataset<ManualTaskNote>(on ? '/api/task-notes' : null);
/** Proforma: read when the tab opens; after that only on Refresh or after a switch / new scenario made from the tab. */
export const useProforma = (on = true) =>
  useDataset<ProformaSection>(on ? '/api/proforma' : null, { keepPreviousData: true });

/** crmContacts: Zoho CRM contact search for the Overview contact picker. */
export const useCrmContacts = (q: string | null) =>
  useDataset<CrmContactRow>(q && RULES.crmq.test(q) ? `/api/crm/contacts?q=${encodeURIComponent(q)}` : null);

/** myTasks: the signed-in user's open Zoho tasks across all their projects (welcome screen). */
export const useMyTasks = (on = true) => useDataset<MyTaskRow>(on ? '/api/my-tasks' : null);

/** todaySchedule: the signed-in user's calendar events for today (welcome screen). */
export const useTodaySchedule = (on = true) => useDataset<TodayEvent>(on ? '/api/calendar/today' : null);

/** myMeetings: meetings on the signed-in user's own calendar from `from` (YYYY-MM-DD) for `days` days (Tier 3 Meetings page). */
export const useMyMeetings = (from: string | null, days = 7) =>
  useDataset<MyMeetingEvent>(from ? `/api/calendar/meetings?from=${from}&days=${days}` : null, { keepPreviousData: true });

/** Department tags on calendar meetings (Meetings page). */
export const useMeetingDepts = (on = true) => useDataset<MeetingDeptRow>(on ? '/api/meeting-depts' : null);

/** people: every CRM contact in one of the four People departments (People page). */
export const usePeople = (on = true) => useDataset<CrmContactRow>(on ? '/api/people' : null);

/** Contact activity: recent Gmail, calls and issues for one People contact (People card). */
export const useContactActivity = (email: string | null) => {
  const fetcher = async (u: string): Promise<ContactActivity> => {
    const res = await fetch(u, { credentials: 'same-origin' });
    if (res.status === 401) {
      window.location.href = '/signin?callbackUrl=' + encodeURIComponent(window.location.pathname + window.location.hash);
      throw new Error('Signed out');
    }
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error((body && body.error) || `Request failed (${res.status})`);
    return body as ContactActivity;
  };
  const { data, error } = useSWR<ContactActivity>(
    email ? `/api/contact-activity?email=${encodeURIComponent(email)}` : null,
    fetcher,
    { revalidateOnFocus: false },
  );
  if (!email) return { status: 'idle' as const, activity: null as ContactActivity | null };
  if (error) {
    return { status: 'error' as const, activity: null as ContactActivity | null, message: error instanceof Error ? error.message : String(error) };
  }
  if (!data) return { status: 'loading' as const, activity: null as ContactActivity | null };
  return { status: 'ok' as const, activity: data };
};

/** Sanad (Google Chat task bot): every open task, read-only (Agenda). */
export const useSanadTasks = (on = true) => useDataset<SanadTaskRow>(on ? '/api/sanad' : null);
/** Sanad: the signed-in user's open tasks, read-only (Home). */
export const useMySanadTasks = (on = true) => useDataset<SanadTaskRow>(on ? '/api/sanad/mine' : null);

/** Agenda choices for one project (Sanad items placed on topics, starred tasks), from the Agenda Topics tab. */
/** The Agenda's topic cards per department (Agenda Setup tab). */
export const useAgendaSetup = (on: boolean) => useDataset<AgendaSetupRow>(on ? '/api/agenda-setup' : null);
export const useAgendaMarks = (projectId: string | null) =>
  useDataset<AgendaMarkRow>(projectId ? `/api/agenda-topics?project=${encodeURIComponent(projectId)}` : null);

/** Settings → Agenda: per-department Agenda board settings (Dec 10, 2026). */
export const useAgendaSettings = (on = true) => useDataset<AgendaSettingsRow>(on ? '/api/agenda-settings' : null);
