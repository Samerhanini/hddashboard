'use client';

import { createContext, useContext } from 'react';
import type { AccessLevel, Dept, Feature, PreviewAs, LegalDocId, Page, ProjectRow, SkView, View } from '@/lib/types';
import type { SectionKey } from '@/lib/rules';
import type { DatasetState } from '@/lib/useDataset';

/** Shared page state. Replaces dash.params() / dash.setParams() from the original. */
export interface DashboardState {
  dept: Dept;
  /** The Tier 1 section the sidebar is showing (the access tier a user is in). */
  section: SectionKey;
  view: View;
  /** The SK view on the Properties page: Overview, P&L, Leasing, Work Orders. */
  skView: SkView;
  projectId: string | null;
  /** Building key of the current project (ptBldgOf), used by the Meetings view. */
  bldg: string | null;
  project: ProjectRow | null;
  projects: DatasetState<ProjectRow>;
  hidden: Set<string>;
  showHidden: boolean;
  /** Portfolio filter from the Project sheet's Portfolio column (null = all portfolios). */
  portfolio: string | null;
  /** Property picked in the sidebar T4 list on the Properties page (null = all properties). */
  selectedProperty: string | null;
  /** True for Samer — the only one who sees the Settings square and page. */
  isAdmin: boolean;
  /** The signed-in user's access level (null = no Access row, sees everything). */
  role: AccessLevel | null;
  /** The signed-in user's email (the previewed person's during a person preview; '' in a level preview). */
  myEmail: string;
  /** True when the user may edit dashboard content (People, Agenda notes). */
  canEdit: boolean;
  /** True when the user may open Settings and change access (Super Admin or Admin). */
  canManageAccess: boolean;
  /** True when the user may open the Properties (SK) page: no rule, Super Admin / Admin, or an SK tick. */
  canSeeProperties: boolean;
  /** Whether this person's sidebar shows a Tier 1 square (only departments they can access). */
  canSeeSection: (key: SectionKey) => boolean;
  /** Feature rollout (Settings → Features): may the user use this project view? Super Admins and Admins always may. */
  hasFeature: (f: Feature) => boolean;
  /** Settings → Preview as: who the admin is viewing as (null = themselves). Admins only. */
  preview: PreviewAs | null;
  startPreview: (p: PreviewAs) => void;
  exitPreview: () => void;
  /** The page the sidebar navigation is showing. */
  page: Page;
  selectSection: (s: SectionKey) => void;
  selectProject: (id: string) => void;
  selectProperty: (name: string | null) => void;
  selectView: (v: View) => void;
  selectSkView: (v: SkView) => void;
  setHidden: (id: string, hide: boolean) => void;
  setPortfolio: (c: string | null) => void;
  toggleShowHidden: () => void;
  goHome: () => void;
  /** Tier 3 Projects: the Properties page when in Property Management, else the Projects workspace. */
  goProjects: () => void;
  goDocuments: () => void;
  goSettings: () => void;
  goPeople: () => void;
  /** Tier 3 Compliance: entity registrations + annual due dates (HG-Hub Compliance sheet). */
  goCompliance: () => void;
  /** Tier 3 Sanad: approve meeting tasks (Sanad feature). */
  goSanad: () => void;
  goTimesheets: () => void;
  /** Tier 3 Meetings: the department dashboard (Agenda + your meetings). */
  goMeetings: () => void;
  /** Legal document the master Legal page should open (set by the project Legal tab). */
  legalDocRequest: LegalDocId | null;
  requestLegalDoc: (d: LegalDocId | null) => void;
  /** Open a legal document's form on the master Legal page. */
  openLegalDoc: (d: LegalDocId) => void;
  /** A Zoho task the Schedule should open its phase for and highlight (set by a task click on Home). */
  taskFocus: { projectId: string; taskId: string } | null;
  /** Open a project on Schedule with this Zoho task's phase expanded and the task highlighted. */
  openTask: (projectId: string, taskId: string) => void;
  clearTaskFocus: () => void;
}

export const DashboardContext = createContext<DashboardState | null>(null);

export function useDashboard(): DashboardState {
  const ctx = useContext(DashboardContext);
  if (!ctx) throw new Error('useDashboard must be used inside <Dashboard>');
  return ctx;
}
