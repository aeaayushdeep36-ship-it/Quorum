export type SelectableThemeId =
  | 'cultural'
  | 'techfest'
  | 'workshop'
  | 'sports'
  | 'freshers'
  | 'farewell'
  | 'birthday'
  | 'custom';

export type ThemeId = 'welcome' | SelectableThemeId;

export type AgentId = 'mastermind' | 'workhorse' | 'devils_advocate' | 'validator' | 'system';

export type TaskType = 'budget_split' | 'schedule' | 'checklist';

export type Severity = 'critical' | 'warning' | 'suggestion';

export type RiskLevel = 'LOW' | 'MEDIUM' | 'HIGH';

export interface PlanRequest {
  themeId: SelectableThemeId;
  eventType: string;
  eventDate: string; // YYYY-MM-DD
  budgetInr: number; // positive integer
  guestCount: number; // positive integer
  notes: string;
}

export interface TaskNode {
  id: string;
  type: TaskType;
  title: string;
  wave: 1 | 2;
  dependsOn: string[];
  instructions: string;
}

export interface BudgetItem {
  category: string;
  amountInr: number;
  notes: string;
  isContingency?: boolean;
  isFood?: boolean;
}

export interface BudgetSplit {
  totalAllocatedInr: number;
  perGuestInr: number;
  items: BudgetItem[];
}

export interface ScheduleSlot {
  id: string;
  title: string;
  startMin: number;
  endMin: number;
  dayOffset?: number;
  location: string;
  owner: string;
  category: 'setup' | 'main' | 'hospitality' | 'logistics' | 'closing';
}

export interface ChecklistItem {
  id: string;
  title: string;
  dueDate: string; // YYYY-MM-DD
  category: string;
  priority: 'high' | 'medium' | 'low';
}

export interface EventPlan {
  budget: BudgetSplit;
  schedule: ScheduleSlot[];
  checklist: ChecklistItem[];
}

export interface Issue {
  issueId: string;
  checkId: string;
  taskId: TaskType;
  severity: Severity;
  title: string;
  detail: string;
  source: 'validator' | 'devils_advocate';
}

export interface RunStats {
  roundsUsed: number;
  issuesCaught: number;
  issuesFixed: number;
  durationMs: number;
}

export type WarRoomEventType =
  | 'agent_start'
  | 'agent_message'
  | 'task_result'
  | 'validators'
  | 'review'
  | 'revised'
  | 'final'
  | 'error';

export interface WarRoomEvent {
  seq: number;
  type: WarRoomEventType;
  agent: AgentId;
  round: number;
  timestamp: string;
  label?: string;
  text?: string;
  tasks?: TaskNode[];
  taskId?: TaskType;
  issues?: Issue[];
  verdict?: 'pass' | 'fail';
  revisedTasks?: TaskType[];
  resolvedIssueIds?: string[];
}

export interface PlanRevisionLineage {
  parentPlanId: string;
  parentEventType: string;
  deltaSummary: string;
  createdAt: string;
}

export interface SavedPlan {
  id: string;
  request: PlanRequest;
  draftPlan: EventPlan;
  finalPlan: EventPlan;
  taskGraph: TaskNode[];
  events: WarRoomEvent[];
  unresolvedRisks: Issue[];
  riskLevel: RiskLevel;
  stats: RunStats;
  shareEnabled: boolean;
  plannedBy: string;
  mode: 'live' | 'demo_replay';
  createdAt: string;
  lineage?: PlanRevisionLineage;
  checkedChecklistIds?: string[];
  /** List entry only: the full plan is loaded from the server when opened. */
  summaryOnly?: boolean;
}

export interface UserIdentity {
  id: string;
  username: string;
  isAutoUsername: boolean;
  usernameChangedAt: string | null;
  createdAt: string;
}
