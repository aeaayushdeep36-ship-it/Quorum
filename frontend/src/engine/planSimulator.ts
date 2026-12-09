import { getThemeConfig } from '../config/themes';
import { addDays, diffDays, todayInIst } from '../shared/time';
import type {
  BudgetItem,
  ChecklistItem,
  EventPlan,
  Issue,
  PlanRequest,
  PlanRevisionLineage,
  SavedPlan,
  ScheduleSlot,
  TaskNode,
  TaskType,
  WarRoomEvent,
} from '../shared/types';
import { computeRiskLevel, runDeterministicValidators } from '../shared/validators';

export interface SimulatedRunBundle {
  planId: string;
  taskGraph: TaskNode[];
  draftPlan: EventPlan;
  finalPlan: EventPlan;
  layer1DraftIssues: Issue[];
  layer2DomainIssues: Issue[];
  unresolvedRisks: Issue[];
  events: WarRoomEvent[];
  savedPlan: SavedPlan;
}

function createUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function buildTaskGraph(request: PlanRequest): TaskNode[] {
  const theme = getThemeConfig(request.themeId);
  return [
    {
      id: 'budget_split',
      type: 'budget_split',
      title: 'INR Budget Allocation',
      wave: 1,
      dependsOn: [],
      instructions: `Allocate ₹${request.budgetInr.toLocaleString('en-IN')} across ${request.guestCount} guests for ${theme.label}, preserving >= 5% contingency.`,
    },
    {
      id: 'schedule',
      type: 'schedule',
      title: 'Conflict-Free Run Sheet',
      wave: 1,
      dependsOn: [],
      instructions: `Sequence setup, arrival, main programming, hospitality, and wrap-up for ${request.eventType}.`,
    },
    {
      id: 'checklist',
      type: 'checklist',
      title: 'Backward-Planned Checklist',
      wave: 2,
      dependsOn: ['budget_split', 'schedule'],
      instructions: `Derive dated vendor & safety deliverables anchored to ${request.eventDate}, incorporating ${theme.hints.join(', ')}.`,
    },
  ];
}

function clampDueDate(eventDate: string, daysBefore: number, todayIso: string): string {
  const candidate = addDays(eventDate, -daysBefore);
  if (diffDays(candidate, todayIso) < 0) return todayIso;
  if (diffDays(candidate, eventDate) > 0) return eventDate;
  return candidate;
}

function buildThemeDraftAndFinal(
  request: PlanRequest,
  todayIso: string,
): {
  draftPlan: EventPlan;
  finalPlan: EventPlan;
  layer2Issues: Issue[];
  unresolvedDomainRisks: Issue[];
  revisedTasks: TaskType[];
  fixSummary: string;
} {
  const budget = Math.max(1000, Math.round(request.budgetInr));
  const guests = Math.max(1, Math.round(request.guestCount));
  const daysUntil = Math.max(0, diffDays(request.eventDate, todayIso));
  const isShortNotice = daysUntil <= 5;
  const isOvernight =
    request.themeId === 'techfest' || /overnight|24-?hour/i.test(request.notes);

  let draftItems: BudgetItem[];
  let finalItems: BudgetItem[];
  let draftSchedule: ScheduleSlot[];
  let finalSchedule: ScheduleSlot[];
  let draftChecklist: ChecklistItem[];
  let finalChecklist: ChecklistItem[];
  let layer2Issues: Issue[];
  const unresolvedDomainRisks: Issue[] = [];
  let fixSummary: string;

  if (request.themeId === 'techfest') {
    draftItems = [
      {
        category: 'Prize Pool & Certificates',
        amountInr: Math.round(budget * 0.34),
        notes: 'Track winners, runner-up awards, and printed certificates',
      },
      {
        category: 'Meals & Coffee',
        amountInr: Math.round(budget * 0.42),
        notes: `Lunch and dinner for ${guests} participants`,
        isFood: true,
      },
      {
        category: 'Swag, Badges & Banners',
        amountInr: Math.round(budget * 0.2),
        notes: 'Lanyards, team table placards, stage standees',
      },
      {
        category: 'AV & Hall Logistics',
        amountInr: Math.round(budget * 0.16),
        notes: 'Projector, demo microphones, registration desks',
      },
    ];

    const i1 = Math.round(budget * 0.26);
    const i2 = Math.round(budget * 0.34);
    const i3 = Math.round(budget * 0.11);
    const i4 = Math.round(budget * 0.11);
    const i5 = Math.round(budget * 0.1);
    const buf = budget - (i1 + i2 + i3 + i4 + i5);
    finalItems = [
      {
        category: 'Prize Pool & Certificates',
        amountInr: i1,
        notes: 'Right-sized top-3 cash prizes & mentor mementos',
      },
      {
        category: 'Meals, Coffee & Midnight Fuel',
        amountInr: i2,
        notes: `Full meals + 2 AM snacks & filter coffee for ${guests} hackers`,
        isFood: true,
      },
      {
        category: 'Power Strips, Backup Wi-Fi & Security',
        amountInr: i3,
        notes: '35 surge-protected extension boards, backup 5G routers & overnight guards',
      },
      {
        category: 'Swag, Badges & Signage',
        amountInr: i4,
        notes: 'Team table numbers, lanyards, judging rubric sheets',
      },
      {
        category: 'AV & Hall Logistics',
        amountInr: i5,
        notes: 'Dual HDMI switchers, cordless mics, registration desks',
      },
      {
        category: 'Contingency Buffer (8%)',
        amountInr: buf,
        notes: 'Emergency cabling, spare power adapters, or last-minute catering',
        isContingency: true,
      },
    ];

    draftSchedule = [
      {
        id: 's1',
        title: 'Power, Wi-Fi Load Test & Registration',
        startMin: 510,
        endMin: 630,
        location: 'Main Innovation Hall',
        owner: 'Infra Lead',
        category: 'setup',
      },
      {
        id: 's2',
        title: 'Opening Keynote & Problem Track Reveal',
        startMin: 600,
        endMin: 690,
        location: 'Main Auditorium',
        owner: 'Organizing Chair',
        category: 'main',
      },
      {
        id: 's3',
        title: 'Hacking Sprint & Mentor Check-ins',
        startMin: 690,
        endMin: 1200,
        location: 'Hacking Floor',
        owner: 'Mentor Desk',
        category: 'main',
      },
      {
        id: 's4',
        title: 'Dinner & Late-Night Prototyping',
        startMin: 1200,
        endMin: 1440,
        location: 'Cafeteria & Floor',
        owner: 'Hospitality',
        category: 'hospitality',
      },
      {
        id: 's5',
        title: 'Midnight Fuel, Code Freeze & Live Demos',
        startMin: 90,
        endMin: 660,
        dayOffset: isOvernight ? 1 : 0,
        location: 'Demo Stage',
        owner: 'Judging Panel',
        category: 'closing',
      },
    ];

    finalSchedule = [
      {
        id: 's1',
        title: 'Power Strips, Wi-Fi Load Test & Check-in',
        startMin: 480,
        endMin: 600,
        location: 'Main Innovation Hall',
        owner: 'Infra Lead',
        category: 'setup',
      },
      {
        id: 's2',
        title: 'Opening Keynote & Problem Track Reveal',
        startMin: 600,
        endMin: 675,
        location: 'Main Auditorium',
        owner: 'Organizing Chair',
        category: 'main',
      },
      {
        id: 's3',
        title: 'Hacking Sprint & Mentor Waves',
        startMin: 675,
        endMin: 1170,
        location: 'Hacking Floor',
        owner: 'Mentor Desk',
        category: 'main',
      },
      {
        id: 's4',
        title: 'Dinner, Overnight Security Shift & Midnight Snacks',
        startMin: 1170,
        endMin: 1440,
        location: 'Cafeteria & Floor',
        owner: 'Hospitality & Security',
        category: 'hospitality',
      },
      {
        id: 's5',
        title: 'Breakfast, Code Freeze, Judging & Awards',
        startMin: 420,
        endMin: 720,
        dayOffset: 1,
        location: 'Demo Stage',
        owner: 'Judging Panel',
        category: 'closing',
      },
    ];

    draftChecklist = [
      {
        id: 'c1',
        title: 'Confirm auditorium and hacking floor booking',
        dueDate: clampDueDate(request.eventDate, 20, todayIso),
        category: 'Venue',
        priority: 'high',
      },
      {
        id: 'c2',
        title: 'Confirm judging panel and scoring rubrics',
        dueDate: clampDueDate(request.eventDate, 14, todayIso),
        category: 'Judging',
        priority: 'high',
      },
      {
        id: 'c3',
        title: 'Finalize catering headcount and dietary split',
        dueDate: clampDueDate(request.eventDate, 7, todayIso),
        category: 'Food',
        priority: 'high',
      },
      {
        id: 'c4',
        title: 'Print team badges and table markers',
        dueDate: clampDueDate(request.eventDate, 4, todayIso),
        category: 'Print',
        priority: 'medium',
      },
      {
        id: 'c5',
        title: 'Run AV check on demo stage HDMI switchers',
        dueDate: clampDueDate(request.eventDate, 1, todayIso),
        category: 'Production',
        priority: 'medium',
      },
      {
        id: 'c6',
        title: 'Brief student volunteers on registration desk',
        dueDate: clampDueDate(request.eventDate, 1, todayIso),
        category: 'Ops',
        priority: 'low',
      },
    ];

    finalChecklist = [
      ...draftChecklist,
      {
        id: 'c7',
        title: 'Procure 35 surge-protected power strips & load-test circuits',
        dueDate: clampDueDate(request.eventDate, 10, todayIso),
        category: 'Infrastructure',
        priority: 'high',
      },
      {
        id: 'c8',
        title: 'Obtain overnight campus security clearance & guard roster',
        dueDate: clampDueDate(request.eventDate, 12, todayIso),
        category: 'Safety',
        priority: 'high',
      },
      {
        id: 'c9',
        title: 'Lock midnight snack & filter-coffee vendor delivery at 1:30 AM',
        dueDate: clampDueDate(request.eventDate, 5, todayIso),
        category: 'Food',
        priority: 'high',
      },
      {
        id: 'c10',
        title: 'Stage backup 5G routers & first-aid desk near mentor hub',
        dueDate: clampDueDate(request.eventDate, 2, todayIso),
        category: 'Infrastructure',
        priority: 'medium',
      },
    ];

    layer2Issues = [
      {
        issueId: 'DA_OVERNIGHT_POWER_SECURITY:checklist:overnight',
        checkId: 'DA_OVERNIGHT_POWER_SECURITY',
        taskId: 'checklist',
        severity: 'warning',
        title: 'Missing overnight security, power strips & midnight snacks',
        detail:
          'A 24-hour hackathon with 30 teams trips standard hall breakers without surge strips, needs night security clearance, and requires 2 AM fuel.',
        source: 'devils_advocate',
      },
    ];
    fixSummary =
      'Rebalanced prizes & meals inside the INR cap, added an 8% buffer, cleared the 30-min keynote overlap, and funded power strips, night security, and midnight snacks.';
  } else if (request.themeId === 'birthday' || isShortNotice) {
    draftItems = [
      {
        category: 'Food, Dinner & Drinks',
        amountInr: Math.round(budget * 0.48),
        notes: `Terrace buffet & mocktails for ${guests} guests`,
        isFood: true,
      },
      {
        category: 'Custom Cake & Dessert Table',
        amountInr: Math.round(budget * 0.24),
        notes: '2-tier custom fondant cake & cupcakes',
      },
      {
        category: 'Decor, Fairy Lights & Florals',
        amountInr: Math.round(budget * 0.22),
        notes: 'Warm string lights, table runner, balloon arch',
      },
      {
        category: 'Music, Games & Favors',
        amountInr: Math.round(budget * 0.16),
        notes: 'Bluetooth PA speaker rental, photo props, gift bags',
      },
    ];

    const i1 = Math.round(budget * 0.44);
    const i2 = Math.round(budget * 0.18);
    const i3 = Math.round(budget * 0.17);
    const i4 = Math.round(budget * 0.13);
    const buf = budget - (i1 + i2 + i3 + i4);
    finalItems = [
      {
        category: 'Food, Dinner & Mocktails',
        amountInr: i1,
        notes: `Curated terrace menu & drinks for ${guests} guests`,
        isFood: true,
      },
      {
        category: 'Artisan Cake & Desserts',
        amountInr: i2,
        notes: 'Same-week buttercream signature cake (faster lead time than fondant)',
      },
      {
        category: 'Decor & Warm Lighting',
        amountInr: i3,
        notes: 'Warm fairy lights, minimalist florals & photo corner',
      },
      {
        category: 'Audio, Playlist & Return Favors',
        amountInr: i4,
        notes: 'Portable PA speaker, curated acoustic playlist & keepsake jars',
      },
      {
        category: 'Contingency Buffer (8%)',
        amountInr: buf,
        notes: 'Last-minute ice, extra plates, or weather tarps',
        isContingency: true,
      },
    ];

    draftSchedule = [
      {
        id: 's1',
        title: 'Terrace String Lights & Table Setup',
        startMin: 990,
        endMin: 1110,
        location: 'Terrace Deck',
        owner: 'Host Team',
        category: 'setup',
      },
      {
        id: 's2',
        title: 'Guest Arrivals & Welcome Drinks',
        startMin: 1080,
        endMin: 1155,
        location: 'Terrace Entry',
        owner: 'Host',
        category: 'hospitality',
      },
      {
        id: 's3',
        title: 'Acoustic Set, Toasts & Cake Cutting',
        startMin: 1155,
        endMin: 1245,
        location: 'Center Lounge',
        owner: 'MC / Friend',
        category: 'main',
      },
      {
        id: 's4',
        title: 'Dinner Service & Group Photos',
        startMin: 1245,
        endMin: 1350,
        location: 'Dining Table',
        owner: 'Catering',
        category: 'hospitality',
      },
      {
        id: 's5',
        title: 'Late-Night Music & Wrap-up',
        startMin: 1350,
        endMin: 1410,
        location: 'Terrace Deck',
        owner: 'Host Team',
        category: 'closing',
      },
    ];

    finalSchedule = [
      {
        id: 's1',
        title: 'Terrace Lighting, Audio & Table Setup',
        startMin: 960,
        endMin: 1080,
        location: 'Terrace Deck',
        owner: 'Host Team',
        category: 'setup',
      },
      ...draftSchedule.slice(1),
    ];

    const tomorrow = clampDueDate(request.eventDate, Math.max(0, daysUntil - 1), todayIso);
    draftChecklist = [
      {
        id: 'c1',
        title: 'Confirm terrace seating & weather cover',
        dueDate: todayIso,
        category: 'Venue',
        priority: 'high',
      },
      {
        id: 'c2',
        title: 'Order custom tiered birthday cake',
        dueDate: addDays(request.eventDate, 1), // Intentional Layer 1 trap!
        category: 'Bakery',
        priority: 'high',
      },
      {
        id: 'c3',
        title: 'Confirm catering menu and veg/non-veg count',
        dueDate: tomorrow,
        category: 'Food',
        priority: 'high',
      },
      {
        id: 'c4',
        title: 'Buy string lights, candles, and table linen',
        dueDate: tomorrow,
        category: 'Decor',
        priority: 'medium',
      },
      {
        id: 'c5',
        title: 'Build offline acoustic playlist & test speaker',
        dueDate: request.eventDate,
        category: 'Audio',
        priority: 'medium',
      },
    ];

    finalChecklist = [
      {
        id: 'c1',
        title: 'Confirm terrace layout, mosquito coils & backup indoor room',
        dueDate: todayIso,
        category: 'Venue',
        priority: 'high',
      },
      {
        id: 'c2',
        title: 'Lock same-week signature buttercream cake order (skip 5-day fondant)',
        dueDate: todayIso,
        category: 'Bakery',
        priority: 'high',
      },
      {
        id: 'c3',
        title: 'Confirm final RSVP headcount & catering menu with local caterer',
        dueDate: todayIso,
        category: 'Food',
        priority: 'high',
      },
      {
        id: 'c4',
        title: 'Pick up warm fairy lights, table runners & polaroid film',
        dueDate: tomorrow,
        category: 'Decor',
        priority: 'medium',
      },
      {
        id: 'c5',
        title: 'Arrange ice boxes, chilled glasses & drinking water jars',
        dueDate: tomorrow,
        category: 'Hospitality',
        priority: 'medium',
      },
      {
        id: 'c6',
        title: 'Assemble return favor bags & handwritten thank-you tags',
        dueDate: tomorrow,
        category: 'Favors',
        priority: 'low',
      },
      {
        id: 'c7',
        title: 'Download offline acoustic playlist & charge portable PA speaker',
        dueDate: request.eventDate,
        category: 'Audio',
        priority: 'medium',
      },
      {
        id: 'c8',
        title: 'Receive cake delivery & refrigerate 3 hours before arrival',
        dueDate: request.eventDate,
        category: 'Bakery',
        priority: 'high',
      },
    ];

    layer2Issues = [
      {
        issueId: 'DA_COMPRESSED_TIMELINE:checklist:leadtime',
        checkId: 'DA_COMPRESSED_TIMELINE',
        taskId: 'checklist',
        severity: 'warning',
        title: `Compressed timeline (${daysUntil} days): custom fondant cake lead-time risk`,
        detail:
          'Custom tiered fondant cakes typically require 5–7 days notice. Switched to a local signature buttercream cake and compressed vendor bookings to today.',
        source: 'devils_advocate',
      },
    ];

    if (isShortNotice) {
      unresolvedDomainRisks.push({
        issueId: 'DA_SHORT_NOTICE_RESIDUAL:checklist:leadtime',
        checkId: 'DA_SHORT_NOTICE_RESIDUAL',
        taskId: 'checklist',
        severity: 'warning',
        title: `Short-notice vendor confirmation (${daysUntil} days left)`,
        detail:
          'Call your caterer and bakery today before 6 PM IST—weekend slots within 5 days require immediate deposit confirmation.',
        source: 'devils_advocate',
      });
    }

    fixSummary =
      'Trimmed spend within cap, added an 8% buffer, eliminated the 30-min setup overlap, fixed the past-event cake deadline, and compressed all 8 tasks to today/tomorrow.';
  } else {
    // Cultural Fest + Workshop + Sports + Freshers + Farewell + Custom
    const theme = getThemeConfig(request.themeId);
    const primaryProductionLabel =
      request.themeId === 'sports'
        ? 'Ground Setup, Referees & Equipment'
        : request.themeId === 'workshop'
          ? 'AV Rig, Workbooks & Speaker Kit'
          : 'Stage, Sound & Lighting';
    const safetyLabel =
      request.themeId === 'sports'
        ? 'Medical Standby, ORS & Shade Tents'
        : request.themeId === 'workshop'
          ? 'AV Backups & Hall Permissions'
          : 'Power Backup & Sound Permissions';

    draftItems = [
      {
        category: primaryProductionLabel,
        amountInr: Math.round(budget * 0.36),
        notes: `Primary production setup for ${theme.label}`,
      },
      {
        category: 'Food & Refreshments',
        amountInr: Math.round(budget * 0.42),
        notes: `Catering & snacks for ${guests} guests`,
        isFood: true,
      },
      {
        category: 'Decor & Signage',
        amountInr: Math.round(budget * 0.18),
        notes: 'Main backdrop, directional boards, entrance arch',
      },
      {
        category: 'Logistics & Hospitality',
        amountInr: Math.round(budget * 0.16),
        notes: 'Seating, registration desks, green room',
      },
    ];

    const i1 = Math.round(budget * 0.28);
    const i2 = Math.round(budget * 0.36);
    const i3 = Math.round(budget * 0.12);
    const i4 = Math.round(budget * 0.1);
    const i5 = Math.round(budget * 0.06);
    const buf = budget - (i1 + i2 + i3 + i4 + i5);
    finalItems = [
      {
        category: primaryProductionLabel,
        amountInr: i1,
        notes: `Right-sized vendor package for ${theme.label}`,
      },
      {
        category: 'Food & Refreshments',
        amountInr: i2,
        notes: `Balanced per-head veg catering for ${guests} guests`,
        isFood: true,
      },
      {
        category: 'Decor & Signage',
        amountInr: i3,
        notes: 'Modular stage backdrop & clear wayfinding boards',
      },
      {
        category: 'Logistics & Hospitality',
        amountInr: i4,
        notes: 'Seating layout, volunteer kits, drinking water stations',
      },
      {
        category: safetyLabel,
        amountInr: i5,
        notes: 'Silent DG set backup + campus/local sound NOC & safety kit',
      },
      {
        category: 'Contingency Buffer (8%)',
        amountInr: buf,
        notes: 'Reserve for weather cover, vendor overages, or extra heads',
        isContingency: true,
      },
    ];

    draftSchedule = [
      {
        id: 's1',
        title: 'Setup & Sound Check',
        startMin: 540,
        endMin: 660,
        location: 'Main Ground',
        owner: 'Production',
        category: 'setup',
      },
      {
        id: 's2',
        title: 'Guest Check-in & Welcome',
        startMin: 630,
        endMin: 720,
        location: 'Entry Gate',
        owner: 'Hospitality',
        category: 'hospitality',
      },
      {
        id: 's3',
        title: 'Main Showcase & Programming',
        startMin: 720,
        endMin: 960,
        location: 'Main Stage',
        owner: 'Program Lead',
        category: 'main',
      },
      {
        id: 's4',
        title: 'Refreshments & Networking',
        startMin: 960,
        endMin: 1050,
        location: 'Food Court',
        owner: 'Catering',
        category: 'hospitality',
      },
      {
        id: 's5',
        title: 'Closing Note & Pack-down',
        startMin: 1050,
        endMin: 1140,
        location: 'Main Ground',
        owner: 'Operations',
        category: 'closing',
      },
    ];

    finalSchedule = [
      {
        id: 's1',
        title: 'Setup, Generator Test & Sound Check',
        startMin: 510,
        endMin: 630,
        location: 'Main Ground',
        owner: 'Production',
        category: 'setup',
      },
      ...draftSchedule.slice(1),
    ];

    draftChecklist = [
      {
        id: 'c1',
        title: 'Lock venue booking & site layout map',
        dueDate: clampDueDate(request.eventDate, 28, todayIso),
        category: 'Venue',
        priority: 'high',
      },
      {
        id: 'c2',
        title: 'Confirm AV vendor, mixer & microphone count',
        dueDate: clampDueDate(request.eventDate, 20, todayIso),
        category: 'Production',
        priority: 'high',
      },
      {
        id: 'c3',
        title: 'Finalize catering headcount & veg snack menu',
        dueDate: clampDueDate(request.eventDate, 10, todayIso),
        category: 'Food',
        priority: 'high',
      },
      {
        id: 'c4',
        title: 'Print entry passes & directional signage',
        dueDate: clampDueDate(request.eventDate, 5, todayIso),
        category: 'Print',
        priority: 'medium',
      },
      {
        id: 'c5',
        title: 'Brief student volunteers on crowd flow & gate check-in',
        dueDate: clampDueDate(request.eventDate, 2, todayIso),
        category: 'Ops',
        priority: 'medium',
      },
      {
        id: 'c6',
        title: 'Arrange drinking water dispensers & waste bins',
        dueDate: clampDueDate(request.eventDate, 1, todayIso),
        category: 'Logistics',
        priority: 'low',
      },
    ];

    finalChecklist = [
      ...draftChecklist,
      {
        id: 'c7',
        title: 'Obtain outdoor sound & campus security NOC',
        dueDate: clampDueDate(request.eventDate, 18, todayIso),
        category: 'Permissions',
        priority: 'high',
      },
      {
        id: 'c8',
        title: 'Book silent generator backup + fuel standby',
        dueDate: clampDueDate(request.eventDate, 14, todayIso),
        category: 'Power',
        priority: 'high',
      },
      {
        id: 'c9',
        title: 'Stock first-aid kit & assign dedicated medical point',
        dueDate: clampDueDate(request.eventDate, 3, todayIso),
        category: 'Safety',
        priority: 'medium',
      },
    ];

    layer2Issues = [
      {
        issueId: 'DA_GENERATOR_NOC:checklist:infra',
        checkId: 'DA_GENERATOR_NOC',
        taskId: 'checklist',
        severity: 'warning',
        title: 'Missing generator backup, sound NOC & first-aid standby',
        detail:
          'Outdoor events with live audio require prior local/campus noise clearance, a silent DG set in case of power trips, and a staffed medical point.',
        source: 'devils_advocate',
      },
    ];
    fixSummary =
      'Trimmed production and decor to fit strictly inside the INR cap, added an 8% buffer, shifted Sound Check to 8:30–10:30 AM, and added NOC, generator, and medical tasks.';
  }

  const draftTotal = draftItems.reduce((s, i) => s + i.amountInr, 0);
  const finalTotal = finalItems.reduce((s, i) => s + i.amountInr, 0);

  return {
    draftPlan: {
      budget: {
        totalAllocatedInr: draftTotal,
        perGuestInr: Math.round(draftTotal / guests),
        items: draftItems,
      },
      schedule: draftSchedule,
      checklist: draftChecklist,
    },
    finalPlan: {
      budget: {
        totalAllocatedInr: finalTotal,
        perGuestInr: Math.round(finalTotal / guests),
        items: finalItems,
      },
      schedule: finalSchedule,
      checklist: finalChecklist,
    },
    layer2Issues,
    unresolvedDomainRisks,
    revisedTasks: ['budget_split', 'schedule', 'checklist'],
    fixSummary,
  };
}

/**
 * Synthesizes a complete, deterministic multi-agent orchestration run
 * powered by the real Layer 1 Deterministic Validators.
 */
export function simulateAgentPlanRun(
  request: PlanRequest,
  username: string,
  options?: {
    todayIso?: string;
    mode?: 'live' | 'demo_replay';
    lineage?: PlanRevisionLineage;
  },
): SimulatedRunBundle {
  const todayIso = options?.todayIso ?? todayInIst();
  const planId = createUuidV4();
  const taskGraph = buildTaskGraph(request);

  const {
    draftPlan,
    finalPlan,
    layer2Issues,
    unresolvedDomainRisks,
    revisedTasks,
    fixSummary,
  } = buildThemeDraftAndFinal(request, todayIso);

  // Run REAL Layer 1 deterministic checks on Round 1 draft
  const layer1DraftIssues = runDeterministicValidators(draftPlan, request, todayIso);
  const allCaughtIssues = [...layer1DraftIssues, ...layer2Issues];

  // Run REAL Layer 1 deterministic checks on Final plan (guaranteed math & schedule accuracy)
  const finalLayer1Issues = runDeterministicValidators(finalPlan, request, todayIso);
  const unresolvedRisks = [...finalLayer1Issues, ...unresolvedDomainRisks];

  const remainingIds = new Set(unresolvedRisks.map((i) => i.issueId));
  const resolvedIssueIds = allCaughtIssues
    .map((i) => i.issueId)
    .filter((id) => !remainingIds.has(id));

  const riskLevel = computeRiskLevel(unresolvedRisks);
  const nowIso = new Date().toISOString();

  const events: WarRoomEvent[] = [
    {
      seq: 1,
      type: 'agent_start',
      agent: 'mastermind',
      round: 1,
      timestamp: nowIso,
      label: 'Mastermind architecting dependency task graph…',
    },
    {
      seq: 2,
      type: 'agent_message',
      agent: 'mastermind',
      round: 1,
      timestamp: nowIso,
      text: `Decomposed "${request.eventType}" into 2 parallel waves: Budget Split & Run Sheet in Wave 1, followed by a backward-planned Checklist in Wave 2.`,
      tasks: taskGraph,
    },
    {
      seq: 3,
      type: 'agent_start',
      agent: 'workhorse',
      round: 1,
      timestamp: nowIso,
      label: 'Workhorse executing Wave 1 (Budget + Schedule) & Wave 2 (Checklist)…',
    },
    {
      seq: 4,
      type: 'task_result',
      agent: 'workhorse',
      round: 1,
      timestamp: nowIso,
      taskId: 'budget_split',
      text: `Drafted ${draftPlan.budget.items.length} INR line items totaling ₹${draftPlan.budget.totalAllocatedInr.toLocaleString('en-IN')}.`,
    },
    {
      seq: 5,
      type: 'task_result',
      agent: 'workhorse',
      round: 1,
      timestamp: nowIso,
      taskId: 'schedule',
      text: `Sequenced ${draftPlan.schedule.length} venue blocks across the event day.`,
    },
    {
      seq: 6,
      type: 'task_result',
      agent: 'workhorse',
      round: 1,
      timestamp: nowIso,
      taskId: 'checklist',
      text: `Compiled ${draftPlan.checklist.length} initial pre-event deliverables.`,
    },
    {
      seq: 7,
      type: 'validators',
      agent: 'validator',
      round: 1,
      timestamp: nowIso,
      label: `Layer 1 Deterministic Code Check caught ${layer1DraftIssues.length} issue${layer1DraftIssues.length === 1 ? '' : 's'}`,
      issues: layer1DraftIssues,
    },
    {
      seq: 8,
      type: 'review',
      agent: 'devils_advocate',
      round: 1,
      timestamp: nowIso,
      label: "Layer 2 Devil's Advocate domain audit",
      verdict: 'fail',
      issues: layer2Issues,
      text: `Flagged ${layer2Issues.length} domain risk${layer2Issues.length === 1 ? '' : 's'} and routed failing tasks back to Workhorse.`,
    },
    {
      seq: 9,
      type: 'agent_start',
      agent: 'workhorse',
      round: 2,
      timestamp: nowIso,
      label: 'Round 2: Workhorse running targeted fixes on failing tasks…',
    },
    {
      seq: 10,
      type: 'revised',
      agent: 'workhorse',
      round: 2,
      timestamp: nowIso,
      revisedTasks,
      resolvedIssueIds,
      text: fixSummary,
    },
    {
      seq: 11,
      type: 'validators',
      agent: 'validator',
      round: 2,
      timestamp: nowIso,
      label:
        unresolvedRisks.length === 0
          ? 'Final Validation Pass: 0 critical or warning issues remain'
          : `Final Validation Pass: ${unresolvedRisks.length} advisory risk surfaced`,
      issues: unresolvedRisks,
    },
    {
      seq: 12,
      type: 'final',
      agent: 'system',
      round: 2,
      timestamp: nowIso,
      label:
        riskLevel === 'LOW'
          ? 'Plan verified and saved to Your Plans.'
          : 'Plan finalized with transparent advisory warnings.',
    },
  ];

  const savedPlan: SavedPlan = {
    id: planId,
    request,
    draftPlan,
    finalPlan,
    taskGraph,
    events,
    unresolvedRisks,
    riskLevel,
    stats: {
      roundsUsed: 2,
      issuesCaught: allCaughtIssues.length,
      issuesFixed: resolvedIssueIds.length,
      durationMs: 6400,
    },
    shareEnabled: false,
    plannedBy: username,
    mode: options?.mode ?? 'demo_replay',
    createdAt: nowIso,
    lineage: options?.lineage,
    checkedChecklistIds: [],
  };

  return {
    planId,
    taskGraph,
    draftPlan,
    finalPlan,
    layer1DraftIssues,
    layer2DomainIssues: layer2Issues,
    unresolvedRisks,
    events,
    savedPlan,
  };
}
