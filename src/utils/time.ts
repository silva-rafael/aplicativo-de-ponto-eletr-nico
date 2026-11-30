import type { DailySummary, Holiday, PunchType, TimeEntry } from '../types';

export const PUNCH_LABELS: Record<PunchType, string> = {
  clock_in: 'Entrada',
  break_start: 'Saída Intervalo',
  break_end: 'Retorno Intervalo',
  clock_out: 'Saída',
};

export function getLocalDateString(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDays(dateStr: string, delta: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + delta);
  return getLocalDateString(dt);
}

export function getWeekRange(referenceDate: Date = new Date()): { start: string; end: string } {
  const dayOfWeek = referenceDate.getDay(); // 0 = Sun, 1 = Mon
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const monday = new Date(referenceDate);
  monday.setDate(referenceDate.getDate() + diffToMonday);
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  return {
    start: getLocalDateString(monday),
    end: getLocalDateString(sunday),
  };
}

export function getMonthRange(offsetMonths = 0): { start: string; end: string; label: string } {
  const now = new Date();
  const target = new Date(now.getFullYear(), now.getMonth() + offsetMonths, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0);
  const label = new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
  }).format(target);
  return {
    start: getLocalDateString(target),
    end: getLocalDateString(lastDay),
    label: label.charAt(0).toUpperCase() + label.slice(1),
  };
}

export function getEntryTimeMs(entry: TimeEntry): number {
  if (entry.offlineRecorded) {
    const parsedOffline = Date.parse(entry.clientTimeIso);
    if (!Number.isNaN(parsedOffline)) {
      return parsedOffline;
    }
  }
  if (entry.timestamp && typeof entry.timestamp.toMillis === 'function') {
    return entry.timestamp.toMillis();
  }
  const parsed = Date.parse(entry.clientTimeIso);
  return Number.isNaN(parsed) ? Date.now() : parsed;
}

export function formatEntryTime(entry: TimeEntry | null): string {
  if (!entry) return '—';
  const ms = getEntryTimeMs(entry);
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function formatEntryTimeFull(entry: TimeEntry): string {
  const ms = getEntryTimeMs(entry);
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(new Date(ms));
}

export function formatDatePtBR(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(dt);
}

export function formatWeekdayShortPtBR(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  const formatted = new Intl.DateTimeFormat('pt-BR', { weekday: 'short' }).format(dt);
  return formatted.replace('.', '').toUpperCase();
}

export function formatMinutesToHHMM(minutes: number, showSign = false): string {
  const sign = minutes < 0 ? '-' : showSign && minutes > 0 ? '+' : '';
  const abs = Math.abs(Math.round(minutes));
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  return `${sign}${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function findHolidayForDate(
  dateStr: string,
  holidays: Holiday[] = []
): Holiday | null {
  if (!holidays || holidays.length === 0) return null;
  const exact = holidays.find((h) => h.date === dateStr);
  if (exact) return exact;
  const monthDay = dateStr.slice(5); // MM-DD
  return holidays.find((h) => h.recurring && h.date.slice(5) === monthDay) ?? null;
}

export function calculateDayStats(
  date: string,
  dayEntries: TimeEntry[],
  dailyTargetMinutes: number,
  nowMs: number = Date.now(),
  holidays: Holiday[] = []
): DailySummary {
  const sorted = [...dayEntries].sort((a, b) => getEntryTimeMs(a) - getEntryTimeMs(b));
  const todayStr = getLocalDateString(new Date(nowMs));
  const isToday = date === todayStr;

  let workedMs = 0;
  let breakMs = 0;
  let currentWorkStart: number | null = null;
  let currentBreakStart: number | null = null;

  for (const entry of sorted) {
    const t = getEntryTimeMs(entry);
    if (entry.type === 'clock_in') {
      if (currentWorkStart === null) {
        currentWorkStart = t;
      }
    } else if (entry.type === 'break_start') {
      if (currentWorkStart !== null) {
        workedMs += Math.max(0, t - currentWorkStart);
        currentWorkStart = null;
      }
      if (currentBreakStart === null) {
        currentBreakStart = t;
      }
    } else if (entry.type === 'break_end') {
      if (currentBreakStart !== null) {
        breakMs += Math.max(0, t - currentBreakStart);
        currentBreakStart = null;
      }
      if (currentWorkStart === null) {
        currentWorkStart = t;
      }
    } else if (entry.type === 'clock_out') {
      if (currentWorkStart !== null) {
        workedMs += Math.max(0, t - currentWorkStart);
        currentWorkStart = null;
      }
      if (currentBreakStart !== null) {
        breakMs += Math.max(0, t - currentBreakStart);
        currentBreakStart = null;
      }
    }
  }

  const isActiveShift = currentWorkStart !== null;
  const isOnBreak = currentBreakStart !== null;

  if (isToday && currentWorkStart !== null) {
    workedMs += Math.max(0, nowMs - currentWorkStart);
  }
  if (isToday && currentBreakStart !== null) {
    breakMs += Math.max(0, nowMs - currentBreakStart);
  }

  const workedMinutes = Math.round(workedMs / 60000);
  const breakMinutes = Math.round(breakMs / 60000);

  const [y, m, d] = date.split('-').map(Number);
  const weekday = new Date(y, m - 1, d).getDay();
  const isWeekend = weekday === 0 || weekday === 6;
  const holiday = findHolidayForDate(date, holidays);
  const isNonWorkingDay = isWeekend || holiday !== null;
  const expectedMinutes = isNonWorkingDay ? 0 : dailyTargetMinutes;
  const balanceMinutes = workedMinutes - expectedMinutes;

  const clockIn = sorted.find((e) => e.type === 'clock_in') ?? null;
  const breakStart = sorted.find((e) => e.type === 'break_start') ?? null;
  const breakEnd = sorted.find((e) => e.type === 'break_end') ?? null;
  const clockOut = [...sorted].reverse().find((e) => e.type === 'clock_out') ?? null;

  const workplaceNames = Array.from(new Set(sorted.map((e) => e.workplaceName)));
  const geoVerifiedCount = sorted.filter((e) => e.geoVerified).length;

  return {
    date,
    entries: sorted,
    clockIn,
    breakStart,
    breakEnd,
    clockOut,
    workedMinutes,
    breakMinutes,
    expectedMinutes,
    balanceMinutes,
    geoVerifiedCount,
    totalPunches: sorted.length,
    workplaceNames,
    isActiveShift,
    isOnBreak,
    holiday,
  };
}

export function buildPeriodSummaries(
  entries: TimeEntry[],
  startDate: string,
  endDate: string,
  dailyTargetMinutes: number,
  includeEmptyWeekdays = false,
  nowMs: number = Date.now(),
  holidays: Holiday[] = []
): DailySummary[] {
  const filtered = entries.filter((e) => e.date >= startDate && e.date <= endDate);
  const grouped = new Map<string, TimeEntry[]>();

  for (const entry of filtered) {
    const list = grouped.get(entry.date) ?? [];
    list.push(entry);
    grouped.set(entry.date, list);
  }

  if (includeEmptyWeekdays) {
    const todayStr = getLocalDateString(new Date(nowMs));
    const effectiveEnd = endDate > todayStr ? todayStr : endDate;
    let cursor = startDate;
    let guard = 0;
    while (cursor <= effectiveEnd && guard < 400) {
      const [y, m, d] = cursor.split('-').map(Number);
      const day = new Date(y, m - 1, d).getDay();
      if (day !== 0 && day !== 6 && !grouped.has(cursor)) {
        grouped.set(cursor, []);
      }
      cursor = addDays(cursor, 1);
      guard += 1;
    }
  }

  const dates = Array.from(grouped.keys()).sort((a, b) => b.localeCompare(a));
  return dates.map((date) =>
    calculateDayStats(date, grouped.get(date) ?? [], dailyTargetMinutes, nowMs, holidays)
  );
}

export function getNextAllowedPunches(dayEntries: TimeEntry[]): {
  primary: PunchType;
  secondary?: PunchType;
  statusLabel: string;
} {
  if (dayEntries.length === 0) {
    return {
      primary: 'clock_in',
      statusLabel: 'Aguardando entrada',
    };
  }
  const sorted = [...dayEntries].sort((a, b) => getEntryTimeMs(a) - getEntryTimeMs(b));
  const last = sorted[sorted.length - 1];

  switch (last.type) {
    case 'clock_in':
    case 'break_end':
      return {
        primary: 'clock_out',
        secondary: 'break_start',
        statusLabel: 'Em expediente',
      };
    case 'break_start':
      return {
        primary: 'break_end',
        statusLabel: 'Em intervalo',
      };
    case 'clock_out':
      return {
        primary: 'clock_in',
        statusLabel: 'Expediente encerrado',
      };
  }
}

export function exportReportToCSV(
  summaries: DailySummary[],
  employeeName: string,
  periodLabel: string
): void {
  const headers = [
    'Colaborador',
    'Data',
    'Dia',
    'Entrada',
    'Saída Intervalo',
    'Retorno Intervalo',
    'Saída',
    'Horas Trabalhadas',
    'Jornada Prevista',
    'Saldo',
    'Locais',
    'Autenticação Geo',
  ];

  const rows = [...summaries]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((s) => [
      employeeName,
      formatDatePtBR(s.date),
      formatWeekdayShortPtBR(s.date),
      formatEntryTime(s.clockIn),
      formatEntryTime(s.breakStart),
      formatEntryTime(s.breakEnd),
      formatEntryTime(s.clockOut),
      formatMinutesToHHMM(s.workedMinutes),
      formatMinutesToHHMM(s.expectedMinutes),
      formatMinutesToHHMM(s.balanceMinutes, true),
      s.workplaceNames.join(' / ') || (s.holiday ? `Feriado: ${s.holiday.name}` : '—'),
      s.totalPunches > 0 ? `${s.geoVerifiedCount}/${s.totalPunches}` : '—',
    ]);

  const totalWorked = summaries.reduce((acc, s) => acc + s.workedMinutes, 0);
  const totalExpected = summaries.reduce((acc, s) => acc + s.expectedMinutes, 0);
  const totalBalance = totalWorked - totalExpected;

  rows.push([
    'TOTAL',
    periodLabel,
    '',
    '',
    '',
    '',
    '',
    formatMinutesToHHMM(totalWorked),
    formatMinutesToHHMM(totalExpected),
    formatMinutesToHHMM(totalBalance, true),
    '',
    '',
  ]);

  const escapeCsv = (val: string) => `"${val.replace(/"/g, '""')}"`;
  const csvContent =
    '\uFEFF' + [headers, ...rows].map((row) => row.map(escapeCsv).join(';')).join('\n');

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const safeName = employeeName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  link.href = url;
  link.download = `espelho-ponto-${safeName || 'colaborador'}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
