import assert from 'node:assert/strict';
import test from 'node:test';
import { simulateAgentPlanRun } from '../engine/planSimulator';
import { addDays, diffDays, formatMinutes, validateEventDate } from './time';
import { generateAutoHandle, validateUsername } from './usernames';
import { computeRiskLevel, runDeterministicValidators } from './validators';
import { buildIcsCalendar, escapeIcsText, foldIcsLine } from '../utils/ics';
import type { EventPlan, PlanRequest } from './types';

const TODAY = '2026-12-09';

test('IST date helpers compute accurate deltas and formatting', () => {
  assert.equal(addDays(TODAY, 45), '2027-01-23');
  assert.equal(diffDays('2026-12-12', TODAY), 3);
  assert.equal(formatMinutes(510), '8:30 AM');
  assert.equal(formatMinutes(720), '12:00 PM');
  assert.equal(formatMinutes(1140), '7:00 PM');
  assert.equal(validateEventDate('2026-12-08', TODAY).valid, false);
  assert.equal(validateEventDate('2026-12-09', TODAY).valid, true);
  assert.equal(validateEventDate('2031-01-01', TODAY).valid, false);
});

test('username validation enforces format, bounds, and reserved names', () => {
  assert.equal(validateUsername('Fest_Lead_99').valid, true);
  assert.equal(validateUsername('Fest_Lead_99').normalized, 'fest_lead_99');
  assert.equal(validateUsername('ab').valid, false);
  assert.equal(validateUsername('admin').valid, false);
  assert.equal(validateUsername('mastermind').valid, false);
  assert.equal(validateUsername('bad___name').valid, false);
  assert.equal(validateUsername('no-dashes').valid, false);
  const auto = generateAutoHandle(42);
  assert.equal(validateUsername(auto).valid, true);
});

test('deterministic validators catch budget overflow, missing contingency, overlap, and past-event deadlines', () => {
  const req: PlanRequest = {
    themeId: 'cultural',
    eventType: 'Annual Cultural Fest',
    eventDate: '2027-01-23',
    budgetInr: 50000,
    guestCount: 250,
    notes: 'Outdoor stage, live band',
  };

  const flawedPlan: EventPlan = {
    budget: {
      totalAllocatedInr: 56000,
      perGuestInr: 224,
      items: [
        { category: 'Stage', amountInr: 36000, notes: 'PA' },
        { category: 'Food', amountInr: 20000, notes: 'Snacks', isFood: true },
      ],
    },
    schedule: [
      {
        id: 's1',
        title: 'Sound Check',
        startMin: 540,
        endMin: 660,
        location: 'Ground',
        owner: 'Prod',
        category: 'setup',
      },
      {
        id: 's2',
        title: 'Check-in',
        startMin: 630,
        endMin: 720,
        location: 'Gate',
        owner: 'Ops',
        category: 'hospitality',
      },
    ],
    checklist: [
      {
        id: 'c1',
        title: 'Late Task',
        dueDate: '2027-01-25',
        category: 'Ops',
        priority: 'high',
      },
    ],
  };

  const issues = runDeterministicValidators(flawedPlan, req, TODAY);
  const checkIds = new Set(issues.map((i) => i.checkId));
  assert.equal(checkIds.has('BUDGET_OVERFLOW'), true);
  assert.equal(checkIds.has('BUDGET_NO_CONTINGENCY'), true);
  assert.equal(checkIds.has('SCHEDULE_OVERLAP'), true);
  assert.equal(checkIds.has('CHECKLIST_PAST_EVENT'), true);
  assert.equal(checkIds.has('CHECKLIST_EMPTY'), true);
  assert.equal(computeRiskLevel(issues), 'HIGH');
});

test('plan simulator catches real flaws on Round 1 and ships a verified final plan for all 3 scenarios', () => {
  const culturalReq: PlanRequest = {
    themeId: 'cultural',
    eventType: 'Annual Cultural Fest',
    eventDate: addDays(TODAY, 45),
    budgetInr: 50000,
    guestCount: 250,
    notes: 'Outdoor stage, live band, veg snacks',
  };
  const culturalRun = simulateAgentPlanRun(culturalReq, 'marigold_otter_482', {
    todayIso: TODAY,
  });
  assert.ok(culturalRun.layer1DraftIssues.length >= 3);
  assert.equal(culturalRun.savedPlan.riskLevel, 'LOW');
  assert.equal(culturalRun.finalPlan.budget.totalAllocatedInr, 50000);
  assert.equal(
    runDeterministicValidators(culturalRun.finalPlan, culturalReq, TODAY).length,
    0,
  );

  // Short-notice birthday surfaces compressed timeline advisory (MEDIUM)
  const birthdayReq: PlanRequest = {
    themeId: 'birthday',
    eventType: '21st Birthday Celebration',
    eventDate: addDays(TODAY, 3),
    budgetInr: 15000,
    guestCount: 35,
    notes: 'Terrace dinner, custom cake',
  };
  const birthdayRun = simulateAgentPlanRun(birthdayReq, 'marigold_otter_482', {
    todayIso: TODAY,
  });
  assert.ok(birthdayRun.layer1DraftIssues.some((i) => i.checkId === 'CHECKLIST_PAST_EVENT'));
  assert.equal(birthdayRun.savedPlan.riskLevel, 'MEDIUM');
  assert.equal(birthdayRun.finalPlan.budget.totalAllocatedInr, 15000);
});

test('ICS calendar builder escapes commas/semicolons and folds lines at 75 octets', () => {
  assert.equal(escapeIcsText('Food, Drinks; Fun\nNow'), 'Food\\, Drinks\\; Fun\\nNow');
  const longLine = `SUMMARY:${'A'.repeat(110)}`;
  const folded = foldIcsLine(longLine);
  const parts = folded.split('\r\n');
  assert.ok(parts.length >= 2);
  assert.ok(parts[1].startsWith(' '));

  const req: PlanRequest = {
    themeId: 'techfest',
    eventType: '24-Hour Hackathon',
    eventDate: '2027-01-10',
    budgetInr: 60000,
    guestCount: 150,
    notes: 'Overnight',
  };
  const run = simulateAgentPlanRun(req, 'cobalt_falcon_212', { todayIso: TODAY });
  const ics = buildIcsCalendar(run.planId, req, run.finalPlan, new Date('2026-12-09T10:00:00Z'));
  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('TZID=Asia/Kolkata'));
  assert.ok(ics.includes('END:VCALENDAR'));
});
