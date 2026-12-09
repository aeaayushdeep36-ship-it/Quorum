export const MAX_ROUNDS = 3;
export const MAX_TASKS = 6;
export const MAX_TASKS_PER_TYPE = 2;
export const MAX_WAVE_CONCURRENCY = 4;
export const MAX_RETRIES_PER_CALL = 1;
export const RUN_DEADLINE_MS = 170_000;
export const LLM_CALL_TIMEOUT_MS = 45_000;
export const HEARTBEAT_MS = 12_000;
/** Hard cap on outbound LLM fetches per run (keeps a run under the free-plan subrequest limit). */
export const MAX_LLM_CALLS_PER_RUN = 30;

export const MAX_BODY_BYTES = 8 * 1024;

export const THEME_IDS = [
  'cultural',
  'techfest',
  'workshop',
  'sports',
  'freshers',
  'farewell',
  'birthday',
  'custom',
] as const;

export const TASK_TYPES = ['budget_split', 'schedule', 'checklist'] as const;

export const BUDGET_CATEGORIES = [
  'venue',
  'food',
  'decor',
  'sound_lights',
  'marketing',
  'prizes',
  'logistics',
  'safety',
  'staff',
  'contingency',
  'other',
] as const;

export const SLOT_CATEGORIES = ['setup', 'main', 'hospitality', 'logistics', 'closing'] as const;

export const AGENTS = [
  'mastermind',
  'workhorse',
  'devils_advocate',
  'validator',
  'system',
] as const;

export const CONTINGENCY_MIN_PERCENT = 5;
export const MIN_FOOD_PER_GUEST_INR = 40;
export const MAX_CATEGORY_SHARE_PERCENT = 75;
export const UNDERUSE_PERCENT = 60;
export const MIN_CHECKLIST_ITEMS = 8;
/** Cap on merged budget notes; matches BudgetSplitSchema.notes. */
export const MAX_BUDGET_NOTES = 300;
