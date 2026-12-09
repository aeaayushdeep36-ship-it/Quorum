import { addDays } from '../shared/time';
import type { EventPlan, PlanRequest } from '../shared/types';

const inrFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
});

export function formatInr(amount: number): string {
  return inrFormatter.format(Math.round(amount));
}

export function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

/**
 * Fold RFC 5545 content lines at 75 octets using CRLF + single space continuation.
 */
export function foldIcsLine(line: string): string {
  const maxBytes = 75;
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= maxBytes) return line;

  const chunks: string[] = [];
  let current = '';
  let limit = maxBytes;

  for (const char of line) {
    const next = current + char;
    if (encoder.encode(next).length > limit) {
      chunks.push(current);
      current = char;
      limit = maxBytes - 1; // account for leading continuation space
    } else {
      current = next;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks.map((chunk, idx) => (idx === 0 ? chunk : ` ${chunk}`)).join('\r\n');
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatUtcStamp(date: Date): string {
  return (
    `${date.getUTCFullYear()}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

/**
 * Generate RFC 5545 .ics calendar content with Asia/Kolkata timezone.
 */
export function buildIcsCalendar(
  planId: string,
  request: PlanRequest,
  plan: EventPlan,
  now: Date = new Date(),
): string {
  const dtStamp = formatUtcStamp(now);
  const rawLines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Quorum//Three-Agent Event Planner//EN',
    'CALSCALE:GREGORIAN',
    'X-WR-TIMEZONE:Asia/Kolkata',
    'BEGIN:VTIMEZONE',
    'TZID:Asia/Kolkata',
    'BEGIN:STANDARD',
    'DTSTART:19700101T000000',
    'TZOFFSETFROM:+0530',
    'TZOFFSETTO:+0530',
    'TZNAME:IST',
    'END:STANDARD',
    'END:VTIMEZONE',
  ];

  plan.schedule.forEach((slot) => {
    const dayOffset = slot.dayOffset ?? 0;
    const slotDate = addDays(request.eventDate, dayOffset).replace(/-/g, '');
    const startH = Math.floor((slot.startMin % 1440) / 60);
    const startM = slot.startMin % 60;
    const endDayOverflow = slot.endMin >= 1440 ? 1 : 0;
    const endDate = addDays(request.eventDate, dayOffset + endDayOverflow).replace(/-/g, '');
    const endH = Math.floor((slot.endMin % 1440) / 60);
    const endM = slot.endMin % 60;

    rawLines.push(
      'BEGIN:VEVENT',
      `UID:quorum-${planId}-${slot.id}@quorum.app`,
      `DTSTAMP:${dtStamp}`,
      `DTSTART;TZID=Asia/Kolkata:${slotDate}T${pad2(startH)}${pad2(startM)}00`,
      `DTEND;TZID=Asia/Kolkata:${endDate}T${pad2(endH)}${pad2(endM)}00`,
      `SUMMARY:${escapeIcsText(`${request.eventType}: ${slot.title}`)}`,
      `LOCATION:${escapeIcsText(slot.location)}`,
      `DESCRIPTION:${escapeIcsText(`Lead: ${slot.owner} | Planned with Quorum`)}`,
      'END:VEVENT',
    );
  });

  rawLines.push('END:VCALENDAR');
  return rawLines.map(foldIcsLine).join('\r\n') + '\r\n';
}
