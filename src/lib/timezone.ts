const PORTO_NOVO_OFFSET_MS = 60 * 60 * 1000; // UTC+1 all year round

const WEEKDAY_SHORT_FR = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'] as const;
const WEEKDAY_LONG_FR = [
  'dimanche',
  'lundi',
  'mardi',
  'mercredi',
  'jeudi',
  'vendredi',
  'samedi',
] as const;
const MONTH_SHORT_FR = [
  'Jan',
  'Fév',
  'Mar',
  'Avr',
  'Mai',
  'Juin',
  'Juil',
  'Aoû',
  'Sep',
  'Oct',
  'Nov',
  'Déc',
] as const;

export interface DayOption {
  dateStr: string;
  weekdayShort: string;
  dayNumber: string;
  monthShort: string;
  fullLabel: string;
  isToday: boolean;
}

function pad2(value: number): string {
  return value.toString().padStart(2, '0');
}

export function isValidDateStr(dateStr: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return false;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return (
    probe.getUTCFullYear() === y &&
    probe.getUTCMonth() === m - 1 &&
    probe.getUTCDate() === d
  );
}

/**
 * Returns YYYY-MM-DD in Africa/Porto-Novo (UTC+1) without relying on server TZ.
 */
export function getPortoNovoDateStr(now: Date = new Date()): string {
  const shifted = new Date(now.getTime() + PORTO_NOVO_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = pad2(shifted.getUTCMonth() + 1);
  const day = pad2(shifted.getUTCDate());
  return `${year}-${month}-${day}`;
}

export function addDaysToDateStr(dateStr: string, offsetDays: number): string {
  if (!isValidDateStr(dateStr)) {
    throw new RangeError(`Invalid date string: ${dateStr}`);
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcDate = new Date(Date.UTC(y, m - 1, d + offsetDays));
  return `${utcDate.getUTCFullYear()}-${pad2(utcDate.getUTCMonth() + 1)}-${pad2(
    utcDate.getUTCDate()
  )}`;
}

export const VALID_SLOT_MINUTES = [0, 30] as const;
export type SlotMinute = (typeof VALID_SLOT_MINUTES)[number];

/**
 * Builds the exact UTC Date for a 60-min or 90-min slot in Africa/Porto-Novo (+01:00).
 */
export function buildPortoNovoSlotRange(
  dateStr: string,
  hour: number,
  minute: SlotMinute = 0,
  durationMinutes: 60 | 90 = 60
): { startsAt: Date; endsAt: Date } {
  if (!isValidDateStr(dateStr)) {
    throw new RangeError(`Invalid date string: ${dateStr}`);
  }
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new RangeError(`Invalid slot hour: ${hour}`);
  }
  if (minute !== 0 && minute !== 30) {
    throw new RangeError(`Invalid slot minute: ${minute}`);
  }
  if (durationMinutes !== 60 && durationMinutes !== 90) {
    throw new RangeError(`Invalid slot duration: ${durationMinutes}`);
  }

  const startsAt = new Date(
    `${dateStr}T${pad2(hour)}:${pad2(minute)}:00+01:00`
  );
  const endsAt = new Date(startsAt.getTime() + durationMinutes * 60 * 1000);
  return { startsAt, endsAt };
}

function formatHourMinutePair(
  startH: number,
  startM: number,
  endH: number,
  endM: number
): string {
  if (startM === 0 && endM === 0) {
    return `${pad2(startH)}h–${pad2(endH)}h`;
  }
  return `${pad2(startH)}h${pad2(startM)}–${pad2(endH)}h${pad2(endM)}`;
}

export function formatSlotRangeLabel(
  hour: number,
  minute: SlotMinute = 0,
  durationMinutes: 60 | 90 = 60
): string {
  const startTotalMin = hour * 60 + minute;
  const endTotalMin = (startTotalMin + durationMinutes) % (24 * 60);
  const startH = Math.floor(startTotalMin / 60);
  const startM = startTotalMin % 60;
  const endH = Math.floor(endTotalMin / 60);
  const endM = endTotalMin % 60;
  return formatHourMinutePair(startH, startM, endH, endM);
}

export function formatSlotShortHour(
  hour: number,
  minute: SlotMinute = 0
): string {
  return minute === 0 ? `${pad2(hour)}h` : `${pad2(hour)}h${pad2(minute)}`;
}

export function formatDateLongFr(dateStr: string): string {
  if (!isValidDateStr(dateStr)) return dateStr;
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcMidnight = new Date(Date.UTC(y, m - 1, d));
  const weekday = WEEKDAY_LONG_FR[utcMidnight.getUTCDay()];
  const month = MONTH_SHORT_FR[m - 1];
  return `${weekday.charAt(0).toUpperCase()}${weekday.slice(1)} ${d} ${month} ${y}`;
}

export function getUpcoming7Days(now: Date = new Date()): DayOption[] {
  const todayStr = getPortoNovoDateStr(now);
  const days: DayOption[] = [];

  for (let i = 0; i < 7; i++) {
    const dateStr = addDaysToDateStr(todayStr, i);
    const [y, m, d] = dateStr.split('-').map(Number);
    const utcDate = new Date(Date.UTC(y, m - 1, d));
    const dayIdx = utcDate.getUTCDay();

    days.push({
      dateStr,
      weekdayShort: i === 0 ? "Auj." : WEEKDAY_SHORT_FR[dayIdx],
      dayNumber: pad2(d),
      monthShort: MONTH_SHORT_FR[m - 1],
      fullLabel: formatDateLongFr(dateStr),
      isToday: i === 0,
    });
  }

  return days;
}

export function formatPortoNovoSlotRangeFromDates(
  startsAt: Date,
  endsAt: Date
): string {
  const startShifted = new Date(startsAt.getTime() + PORTO_NOVO_OFFSET_MS);
  const endShifted = new Date(endsAt.getTime() + PORTO_NOVO_OFFSET_MS);
  const startH = startShifted.getUTCHours();
  const startM = startShifted.getUTCMinutes();
  const endH = endShifted.getUTCHours();
  const endM = endShifted.getUTCMinutes();
  return formatHourMinutePair(startH, startM, endH, endM);
}

export function formatPortoNovoTimeHHMM(date: Date = new Date()): string {
  const shifted = new Date(date.getTime() + PORTO_NOVO_OFFSET_MS);
  return `${pad2(shifted.getUTCHours())}:${pad2(shifted.getUTCMinutes())}`;
}

export function getPortoNovoWeekRange(dateStr: string): {
  start: Date;
  end: Date;
} {
  if (!isValidDateStr(dateStr)) {
    throw new RangeError(`Invalid date string: ${dateStr}`);
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=Sun..6=Sat
  const daysFromMonday = (utcDay + 6) % 7;
  const mondayStr = addDaysToDateStr(dateStr, -daysFromMonday);
  const nextMondayStr = addDaysToDateStr(mondayStr, 7);
  return {
    start: new Date(`${mondayStr}T00:00:00+01:00`),
    end: new Date(`${nextMondayStr}T00:00:00+01:00`),
  };
}

export function getPortoNovoMonthRange(dateStr: string): {
  start: Date;
  end: Date;
} {
  if (!isValidDateStr(dateStr)) {
    throw new RangeError(`Invalid date string: ${dateStr}`);
  }
  const [y, m] = dateStr.split('-').map(Number);
  const startStr = `${y}-${pad2(m)}-01`;
  const nextMonthYear = m === 12 ? y + 1 : y;
  const nextMonth = m === 12 ? 1 : m + 1;
  const endStr = `${nextMonthYear}-${pad2(nextMonth)}-01`;
  return {
    start: new Date(`${startStr}T00:00:00+01:00`),
    end: new Date(`${endStr}T00:00:00+01:00`),
  };
}


