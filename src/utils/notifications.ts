import type { ActiveReminderAlert, Holiday, LocalNotificationPrefs, TimeEntry, UserProfile } from '../types';
import { findHolidayForDate, getEntryTimeMs, getLocalDateString } from './time';

export const DEFAULT_WORK_DAYS = [1, 2, 3, 4, 5]; // Segunda a Sexta

export const WEEKDAY_OPTIONS: { day: number; short: string; full: string }[] = [
  { day: 1, short: 'Seg', full: 'Segunda-feira' },
  { day: 2, short: 'Ter', full: 'Terça-feira' },
  { day: 3, short: 'Qua', full: 'Quarta-feira' },
  { day: 4, short: 'Qui', full: 'Quinta-feira' },
  { day: 5, short: 'Sex', full: 'Sexta-feira' },
  { day: 6, short: 'Sáb', full: 'Sábado' },
  { day: 0, short: 'Dom', full: 'Domingo' },
];

export type BrowserNotificationPermission = NotificationPermission | 'unsupported';

const PREFS_KEY = (uid: string) => `cronoponto_notif_prefs_v1_${uid}`;
const FIRED_KEY = (uid: string) => `cronoponto_notif_fired_v1_${uid}`;

export function isValidHHMM(val: string): boolean {
  return /^([01]\d|2[0-3]):[0-5]\d$/.test(val);
}

export function parseHHMMToMinutes(hhmm: string): number {
  if (!isValidHHMM(hhmm)) return 9 * 60;
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

export function minutesToHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function computeDefaultExitTime(
  entryTime: string,
  dailyTargetMinutes: number
): string {
  const startMin = parseHHMMToMinutes(entryTime);
  const lunchBreak = dailyTargetMinutes > 360 ? 60 : 0;
  return minutesToHHMM(startMin + dailyTargetMinutes + lunchBreak);
}

export function buildDefaultNotificationPrefs(profile?: UserProfile | null): LocalNotificationPrefs {
  const entryTime =
    profile?.scheduledEntryTime && isValidHHMM(profile.scheduledEntryTime)
      ? profile.scheduledEntryTime
      : '09:00';
  const exitTime =
    profile?.scheduledExitTime && isValidHHMM(profile.scheduledExitTime)
      ? profile.scheduledExitTime
      : computeDefaultExitTime(entryTime, profile?.dailyTargetMinutes ?? 480);
  const workDays =
    Array.isArray(profile?.workDays) && profile.workDays.length > 0
      ? profile.workDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      : [...DEFAULT_WORK_DAYS];

  return {
    enabled: true,
    entryTime,
    exitTime,
    workDays: workDays.length > 0 ? workDays : [...DEFAULT_WORK_DAYS],
    advanceMinutes: 5,
    overdueReminderMinutes: 10,
    soundEnabled: true,
  };
}

export function loadNotificationPrefs(
  uid: string,
  profile?: UserProfile | null
): LocalNotificationPrefs {
  const fallback = buildDefaultNotificationPrefs(profile);
  if (typeof window === 'undefined' || !window.localStorage) {
    return fallback;
  }

  try {
    const raw = window.localStorage.getItem(PREFS_KEY(uid));
    if (!raw) {
      return fallback;
    }
    const parsed = JSON.parse(raw) as Partial<LocalNotificationPrefs>;
    return {
      enabled: typeof parsed.enabled === 'boolean' ? parsed.enabled : fallback.enabled,
      entryTime:
        profile?.scheduledEntryTime && isValidHHMM(profile.scheduledEntryTime)
          ? profile.scheduledEntryTime
          : parsed.entryTime && isValidHHMM(parsed.entryTime)
            ? parsed.entryTime
            : fallback.entryTime,
      exitTime:
        profile?.scheduledExitTime && isValidHHMM(profile.scheduledExitTime)
          ? profile.scheduledExitTime
          : parsed.exitTime && isValidHHMM(parsed.exitTime)
            ? parsed.exitTime
            : fallback.exitTime,
      workDays:
        Array.isArray(profile?.workDays) && profile.workDays.length > 0
          ? profile.workDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
          : Array.isArray(parsed.workDays) && parsed.workDays.length > 0
            ? parsed.workDays.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
            : fallback.workDays,
      advanceMinutes:
        typeof parsed.advanceMinutes === 'number' &&
        [0, 5, 10, 15].includes(parsed.advanceMinutes)
          ? parsed.advanceMinutes
          : fallback.advanceMinutes,
      overdueReminderMinutes:
        typeof parsed.overdueReminderMinutes === 'number' &&
        [0, 10, 15, 30].includes(parsed.overdueReminderMinutes)
          ? parsed.overdueReminderMinutes
          : fallback.overdueReminderMinutes,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : fallback.soundEnabled,
    };
  } catch {
    return fallback;
  }
}

export function saveNotificationPrefs(uid: string, prefs: LocalNotificationPrefs): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(PREFS_KEY(uid), JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

function getFiredMap(uid: string): Record<string, number> {
  if (typeof window === 'undefined' || !window.localStorage) return {};
  try {
    const raw = window.localStorage.getItem(FIRED_KEY(uid));
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, number>;
  } catch {
    return {};
  }
}

function markFired(uid: string, compoundKey: string, nowMs: number): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const current = getFiredMap(uid);
    const threeDaysAgo = nowMs - 3 * 24 * 60 * 60 * 1000;
    const cleaned: Record<string, number> = {};
    for (const [k, ts] of Object.entries(current)) {
      if (typeof ts === 'number' && ts >= threeDaysAgo) {
        cleaned[k] = ts;
      }
    }
    cleaned[compoundKey] = nowMs;
    window.localStorage.setItem(FIRED_KEY(uid), JSON.stringify(cleaned));
  } catch {
    // ignore storage errors
  }
}

export function clearFiredRemindersForToday(uid: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    const todayPrefix = `${getLocalDateString()}:`;
    const current = getFiredMap(uid);
    const remaining: Record<string, number> = {};
    for (const [k, ts] of Object.entries(current)) {
      if (!k.startsWith(todayPrefix)) {
        remaining[k] = ts;
      }
    }
    window.localStorage.setItem(FIRED_KEY(uid), JSON.stringify(remaining));
  } catch {
    // ignore
  }
}

export function getBrowserNotificationPermission(): BrowserNotificationPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotificationPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return Notification.permission;
  }
}

export function playReminderChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.0001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.08, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    playTone(587.33, 0, 0.16); // D5
    playTone(880.0, 0.14, 0.24); // A5

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 600);
  } catch {
    // Audio playback may be blocked prior to user gesture
  }
}

export function dispatchBrowserNotification(
  title: string,
  body: string,
  tag: string,
  onClick?: () => void
): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;

  try {
    const notif = new Notification(title, {
      body,
      tag,
      requireInteraction: false,
    });
    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore focus restriction
      }
      onClick?.();
      notif.close();
    };
    return true;
  } catch {
    return false;
  }
}

export function evaluateDueReminder(params: {
  uid: string;
  now: Date;
  prefs: LocalNotificationPrefs;
  todayEntries: TimeEntry[];
  holidays?: Holiday[];
}): ActiveReminderAlert | null {
  const { uid, now, prefs, todayEntries, holidays = [] } = params;
  if (!prefs.enabled) return null;

  const todayStr = getLocalDateString(now);
  if (findHolidayForDate(todayStr, holidays)) {
    return null;
  }

  const weekday = now.getDay();
  if (!prefs.workDays.includes(weekday)) return null;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  const firedMap = getFiredMap(uid);

  const sorted = [...todayEntries].sort((a, b) => getEntryTimeMs(a) - getEntryTimeMs(b));
  const hasAnyClockIn = sorted.some((e) => e.type === 'clock_in');
  const lastEntry = sorted.length > 0 ? sorted[sorted.length - 1] : null;
  const isShiftOpen = hasAnyClockIn && lastEntry !== null && lastEntry.type !== 'clock_out';

  const entryMin = parseHHMMToMinutes(prefs.entryTime);
  const exitMin = parseHHMMToMinutes(prefs.exitTime);

  // 1. Entry reminders (only if no clock_in registered today)
  if (!hasAnyClockIn) {
    const entryDueStart = Math.max(0, entryMin - prefs.advanceMinutes);
    const entryDueEnd = Math.min(1439, entryMin + 4);
    const dueKey = `${todayStr}:entry_due`;

    if (nowMinutes >= entryDueStart && nowMinutes <= entryDueEnd && !firedMap[dueKey]) {
      markFired(uid, dueKey, now.getTime());
      const remaining = Math.max(0, entryMin - nowMinutes);
      return {
        id: dueKey,
        kind: 'clock_in',
        isOverdue: false,
        scheduledTime: prefs.entryTime,
        triggeredAtMs: now.getTime(),
        title: `Lembrete de Entrada (${prefs.entryTime})`,
        body:
          remaining > 0
            ? `Faltam ${remaining} min para o início programado da sua jornada (${prefs.entryTime}).`
            : `Seu horário programado de entrada (${prefs.entryTime}) chegou. Registre seu ponto.`,
      };
    }

    if (prefs.overdueReminderMinutes > 0) {
      const overdueStart = Math.min(1439, entryMin + prefs.overdueReminderMinutes);
      const overdueEnd = Math.min(1439, overdueStart + 20);
      const overdueKey = `${todayStr}:entry_overdue`;

      if (nowMinutes >= overdueStart && nowMinutes <= overdueEnd && !firedMap[overdueKey]) {
        markFired(uid, overdueKey, now.getTime());
        return {
          id: overdueKey,
          kind: 'clock_in',
          isOverdue: true,
          scheduledTime: prefs.entryTime,
          triggeredAtMs: now.getTime(),
          title: `Entrada ainda não registrada (${prefs.entryTime})`,
          body: `Já passaram ${prefs.overdueReminderMinutes} min do horário previsto de entrada (${prefs.entryTime}). Não esqueça de bater o ponto.`,
        };
      }
    }
  }

  // 2. Exit reminders (only if shift started today and hasn't clocked out yet)
  if (isShiftOpen) {
    const exitDueStart = Math.max(0, exitMin - prefs.advanceMinutes);
    const exitDueEnd = Math.min(1439, exitMin + 4);
    const dueKey = `${todayStr}:exit_due`;

    if (nowMinutes >= exitDueStart && nowMinutes <= exitDueEnd && !firedMap[dueKey]) {
      markFired(uid, dueKey, now.getTime());
      const remaining = Math.max(0, exitMin - nowMinutes);
      const breakSuffix =
        lastEntry?.type === 'break_start'
          ? ' Você ainda está com intervalo em aberto.'
          : '';
      return {
        id: dueKey,
        kind: 'clock_out',
        isOverdue: false,
        scheduledTime: prefs.exitTime,
        triggeredAtMs: now.getTime(),
        title: `Lembrete de Saída (${prefs.exitTime})`,
        body:
          (remaining > 0
            ? `Faltam ${remaining} min para o fim programado da jornada (${prefs.exitTime}).`
            : `Seu horário programado de saída (${prefs.exitTime}) chegou. Registre sua saída.`) +
          breakSuffix,
      };
    }

    if (prefs.overdueReminderMinutes > 0) {
      const overdueStart = Math.min(1439, exitMin + prefs.overdueReminderMinutes);
      const overdueEnd = Math.min(1439, overdueStart + 20);
      const overdueKey = `${todayStr}:exit_overdue`;

      if (nowMinutes >= overdueStart && nowMinutes <= overdueEnd && !firedMap[overdueKey]) {
        markFired(uid, overdueKey, now.getTime());
        return {
          id: overdueKey,
          kind: 'clock_out',
          isOverdue: true,
          scheduledTime: prefs.exitTime,
          triggeredAtMs: now.getTime(),
          title: `Saída ainda não registrada (${prefs.exitTime})`,
          body: `O horário programado de saída (${prefs.exitTime}) já passou e seu expediente continua em aberto.`,
        };
      }
    }
  }

  return null;
}

export function getNextScheduledReminderSummary(
  now: Date,
  prefs: LocalNotificationPrefs,
  todayEntries: TimeEntry[],
  holidays: Holiday[] = []
): { label: string; detail: string; isActiveToday: boolean } {
  const todayStr = getLocalDateString(now);
  const holiday = findHolidayForDate(todayStr, holidays);
  if (holiday) {
    return {
      label: `Feriado hoje: ${holiday.name}`,
      detail: 'Dia sem obrigatoriedade de registro de ponto — lembretes pausados',
      isActiveToday: false,
    };
  }

  if (!prefs.enabled) {
    return {
      label: 'Lembretes locais desativados',
      detail: 'Ative os avisos de entrada e saída para receber alertas nos horários da jornada.',
      isActiveToday: false,
    };
  }

  const weekday = now.getDay();
  const isWorkDay = prefs.workDays.includes(weekday);
  const sorted = [...todayEntries].sort((a, b) => getEntryTimeMs(a) - getEntryTimeMs(b));
  const hasAnyClockIn = sorted.some((e) => e.type === 'clock_in');
  const lastEntry = sorted.length > 0 ? sorted[sorted.length - 1] : null;
  const isShiftOpen = hasAnyClockIn && lastEntry !== null && lastEntry.type !== 'clock_out';
  const isShiftClosed = hasAnyClockIn && lastEntry?.type === 'clock_out';

  const entryAlertHHMM = minutesToHHMM(Math.max(0, parseHHMMToMinutes(prefs.entryTime) - prefs.advanceMinutes));
  const exitAlertHHMM = minutesToHHMM(Math.max(0, parseHHMMToMinutes(prefs.exitTime) - prefs.advanceMinutes));

  if (!isWorkDay) {
    const nextDay = findNextWorkDayLabel(weekday, prefs.workDays);
    return {
      label: `Folga programada hoje · Próximo em ${nextDay}`,
      detail: `Jornada configurada: ${prefs.entryTime} às ${prefs.exitTime}`,
      isActiveToday: false,
    };
  }

  if (!hasAnyClockIn) {
    return {
      label: `Lembrete de Entrada às ${entryAlertHHMM}`,
      detail:
        prefs.advanceMinutes > 0
          ? `Entrada prevista às ${prefs.entryTime} (aviso ${prefs.advanceMinutes} min antes)`
          : `Entrada prevista para ${prefs.entryTime}`,
      isActiveToday: true,
    };
  }

  if (isShiftOpen) {
    return {
      label: `Lembrete de Saída às ${exitAlertHHMM}`,
      detail:
        prefs.advanceMinutes > 0
          ? `Saída prevista às ${prefs.exitTime} (aviso ${prefs.advanceMinutes} min antes)`
          : `Saída prevista para ${prefs.exitTime}`,
      isActiveToday: true,
    };
  }

  if (isShiftClosed) {
    return {
      label: 'Entrada e saída concluídas hoje',
      detail: `Próximo ciclo programado: Entrada às ${prefs.entryTime}`,
      isActiveToday: true,
    };
  }

  return {
    label: `Jornada ${prefs.entryTime} – ${prefs.exitTime}`,
    detail: 'Notificações locais ativas',
    isActiveToday: true,
  };
}

function findNextWorkDayLabel(currentWeekday: number, workDays: number[]): string {
  if (workDays.length === 0) return 'próximo dia útil';
  for (let offset = 1; offset <= 7; offset += 1) {
    const candidate = (currentWeekday + offset) % 7;
    if (workDays.includes(candidate)) {
      const found = WEEKDAY_OPTIONS.find((w) => w.day === candidate);
      return found ? found.short : 'próximo dia útil';
    }
  }
  return 'próximo dia útil';
}
