import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  CalendarOff,
  CheckCircle2,
  Clock,
  CloudOff,
  Coffee,
  LogIn,
  LogOut,
  MapPin,
  PlusCircle,
  ShieldCheck,
} from 'lucide-react';
import type {
  GeoPosition,
  GeofenceEvaluation,
  Holiday,
  LocalNotificationPrefs,
  PunchType,
  TimeEntry,
  UserProfile,
  Workplace,
} from '../types';
import { formatDistance } from '../utils/geo';
import {
  type BrowserNotificationPermission,
  getNextScheduledReminderSummary,
} from '../utils/notifications';
import {
  PUNCH_LABELS,
  calculateDayStats,
  formatEntryTimeFull,
  formatMinutesToHHMM,
  getLocalDateString,
  getNextAllowedPunches,
} from '../utils/time';
import { GeofenceRadar } from './GeofenceRadar';

interface ClockInViewProps {
  profile: UserProfile;
  workplaces: Workplace[];
  todayEntries: TimeEntry[];
  position: GeoPosition | null;
  evaluation: GeofenceEvaluation;
  geoError: string | null;
  isLocating: boolean;
  selectedWorkplaceId: string;
  onSelectWorkplace: (id: string) => void;
  onRefreshGps: () => void;
  onRegisterPunch: (type: PunchType, notes: string) => Promise<void>;
  onQuickCreateCurrentWorkplace: () => Promise<void>;
  isSubmitting: boolean;
  feedback: { kind: 'success' | 'error'; message: string } | null;
  holidays: Holiday[];
  notifPrefs: LocalNotificationPrefs;
  browserPermission: BrowserNotificationPermission;
  onRequestNotificationPermission: () => Promise<void>;
  onOpenNotificationSettings: () => void;
}

export function ClockInView({
  profile,
  workplaces,
  todayEntries,
  position,
  evaluation,
  geoError,
  isLocating,
  selectedWorkplaceId,
  onSelectWorkplace,
  onRefreshGps,
  onRegisterPunch,
  onQuickCreateCurrentWorkplace,
  isSubmitting,
  feedback,
  holidays,
  notifPrefs,
  browserPermission,
  onRequestNotificationPermission,
  onOpenNotificationSettings,
}: ClockInViewProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [notes, setNotes] = useState('');

  useEffect(() => {
    const interval = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(interval);
  }, []);

  const nowDate = new Date(nowMs);
  const todayStr = getLocalDateString(nowDate);
  const dayStats = calculateDayStats(
    todayStr,
    todayEntries,
    profile.dailyTargetMinutes,
    nowMs,
    holidays
  );
  const todayHoliday = dayStats.holiday ?? null;
  const nextPunches = getNextAllowedPunches(todayEntries);

  const timeFormatted = new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(nowDate);

  const dateFormatted = new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(nowDate);

  const effectiveTarget = todayHoliday ? 0 : profile.dailyTargetMinutes;
  const progressRatio =
    effectiveTarget > 0
      ? Math.min(100, Math.round((dayStats.workedMinutes / effectiveTarget) * 100))
      : dayStats.workedMinutes > 0
        ? 100
        : 0;

  const activeWorkplaces = workplaces.filter((w) => w.active);
  const canSubmit = evaluation.canRegister && !isSubmitting && !isLocating && position !== null;
  const reminderSummary = getNextScheduledReminderSummary(
    nowDate,
    notifPrefs,
    todayEntries,
    holidays
  );

  const handlePunchClick = async (type: PunchType) => {
    await onRegisterPunch(type, notes.trim().slice(0, 300));
    setNotes('');
  };

  const getPunchIcon = (type: PunchType) => {
    switch (type) {
      case 'clock_in':
        return <LogIn className="w-5 h-5" />;
      case 'break_start':
        return <Coffee className="w-5 h-5" />;
      case 'break_end':
        return <Clock className="w-5 h-5" />;
      case 'clock_out':
        return <LogOut className="w-5 h-5" />;
    }
  };

  return (
    <div className="space-y-6">
      {/* Main 2-Column Responsive Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left: Live Clock & Primary Thumb-Zone Action */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-5 sm:p-6 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
              <span>
                {profile.department} <span aria-hidden="true">·</span> {profile.roleTitle}{' '}
                <span aria-hidden="true">·</span> Meta {formatMinutesToHHMM(profile.dailyTargetMinutes)}
              </span>
              <span className="font-medium text-slate-700">
                {nextPunches.statusLabel}
              </span>
            </div>

            <div>
              <div className="font-mono tabular-nums text-4xl sm:text-5xl font-bold tracking-tight text-slate-900">
                {timeFormatted}
              </div>
              <p className="text-sm text-slate-600 capitalize mt-1.5">{dateFormatted}</p>
            </div>

            {todayHoliday && (
              <div className="flex items-start gap-2.5 text-xs bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg px-3.5 py-2.5">
                <CalendarOff className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <p className="font-semibold">
                    {todayHoliday.name} ({todayHoliday.scope === 'national' ? 'Feriado Nacional' : 'Feriado da Empresa'})
                  </p>
                  <p className="text-emerald-800 mt-0.5">
                    Dia sem obrigatoriedade de registro de ponto (jornada prevista 00:00). Marcações realizadas hoje contam como saldo positivo.
                  </p>
                </div>
              </div>
            )}

            {/* Today's Progress Summary */}
            <div className="border-t border-slate-100 pt-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600 font-medium">Horas trabalhadas hoje</span>
                <span className="font-mono tabular-nums font-semibold text-slate-900">
                  {formatMinutesToHHMM(dayStats.workedMinutes)} /{' '}
                  {formatMinutesToHHMM(effectiveTarget)}
                </span>
              </div>
              <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
                <div
                  className="h-full bg-blue-700 transition-all duration-300"
                  style={{ width: `${progressRatio}%` }}
                />
              </div>
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span>
                  Intervalo:{' '}
                  <strong className="font-mono tabular-nums text-slate-700 font-medium">
                    {formatMinutesToHHMM(dayStats.breakMinutes)}
                  </strong>
                </span>
                <span>
                  Saldo do dia:{' '}
                  <strong
                    className={`font-mono tabular-nums font-medium ${
                      dayStats.balanceMinutes >= 0 ? 'text-emerald-700' : 'text-slate-700'
                    }`}
                  >
                    {formatMinutesToHHMM(dayStats.balanceMinutes, true)}
                  </strong>
                </span>
              </div>

              {/* Scheduled Shift & Local Reminder Strip */}
              <div className="pt-2 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="flex items-start sm:items-center gap-2 text-slate-600 min-w-0">
                  {notifPrefs.enabled ? (
                    <Bell className="w-3.5 h-3.5 text-blue-700 shrink-0 mt-0.5 sm:mt-0" />
                  ) : (
                    <BellOff className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5 sm:mt-0" />
                  )}
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 truncate">
                      {reminderSummary.label}
                    </p>
                    <p className="text-slate-500 truncate">{reminderSummary.detail}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 pl-5 sm:pl-0">
                  {notifPrefs.enabled && browserPermission === 'default' && (
                    <button
                      type="button"
                      onClick={() => void onRequestNotificationPermission()}
                      className="min-h-[34px] px-2.5 py-1 bg-blue-50 hover:bg-blue-100 text-blue-800 font-medium rounded-md whitespace-nowrap"
                    >
                      Permitir avisos
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenNotificationSettings}
                    className="min-h-[34px] px-2.5 py-1 text-slate-600 hover:text-slate-900 hover:bg-slate-100 font-medium rounded-md whitespace-nowrap"
                  >
                    Configurar horários
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Workplace selector + Notes + Primary Punch Buttons */}
          <div className="space-y-4 border-t border-slate-100 pt-5">
            {activeWorkplaces.length === 0 ? (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 space-y-3">
                <div className="flex items-start gap-2.5 text-amber-700">
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                  <p className="text-xs text-slate-700 leading-relaxed">
                    Nenhum local com cerca geográfica foi cadastrado ainda.{' '}
                    {profile.role === 'admin'
                      ? 'Você pode definir sua localização GPS atual como a sede principal em um toque.'
                      : 'Solicite ao administrador que cadastre um local autorizado.'}
                  </p>
                </div>
                {profile.role === 'admin' && (
                  <button
                    type="button"
                    onClick={onQuickCreateCurrentWorkplace}
                    disabled={!position || isSubmitting}
                    className="w-full min-h-[44px] px-4 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-medium rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
                  >
                    <PlusCircle className="w-4 h-4" />
                    Definir minha localização atual como Sede (200 m)
                  </button>
                )}
              </div>
            ) : (
              <>
                {activeWorkplaces.length > 1 && (
                  <div>
                    <label
                      htmlFor="workplace-select"
                      className="block text-xs font-medium text-slate-700 mb-1.5"
                    >
                      Local de referência
                    </label>
                    <select
                      id="workplace-select"
                      value={selectedWorkplaceId || evaluation.nearestWorkplace?.id || ''}
                      onChange={(e) => onSelectWorkplace(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
                    >
                      {activeWorkplaces.map((wp) => (
                        <option key={wp.id} value={wp.id}>
                          {wp.name} (raio de {wp.radiusMeters} m)
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label
                    htmlFor="punch-notes"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    Observação opcional
                  </label>
                  <input
                    id="punch-notes"
                    type="text"
                    maxLength={300}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ex.: Início de turno, visita externa..."
                    className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700"
                  />
                </div>
              </>
            )}

            {feedback && (
              <div
                role="status"
                className={`flex items-center gap-2 text-xs font-medium py-2 px-3 rounded-lg border ${
                  feedback.kind === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-800'
                }`}
              >
                {feedback.kind === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                )}
                <span>{feedback.message}</span>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              {nextPunches.secondary && (
                <button
                  type="button"
                  onClick={() => handlePunchClick(nextPunches.secondary!)}
                  disabled={!canSubmit}
                  className="sm:flex-1 min-h-[52px] px-5 py-3 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 disabled:cursor-not-allowed text-slate-900 text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                >
                  {getPunchIcon(nextPunches.secondary)}
                  {PUNCH_LABELS[nextPunches.secondary]}
                </button>
              )}
              <button
                type="button"
                onClick={() => handlePunchClick(nextPunches.primary)}
                disabled={!canSubmit}
                className="sm:flex-1 min-h-[52px] px-5 py-3 bg-blue-700 hover:bg-blue-800 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-sm font-semibold rounded-xl inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap active:scale-[0.99]"
              >
                {getPunchIcon(nextPunches.primary)}
                {isSubmitting ? 'Registrando...' : `Registrar ${PUNCH_LABELS[nextPunches.primary]}`}
              </button>
            </div>
          </div>
        </section>

        {/* Right: Geofence Radar */}
        <section className="lg:col-span-5 flex flex-col">
          <div className="flex-1 flex flex-col [&>div]:flex-1">
            <GeofenceRadar
              position={position}
              evaluation={evaluation}
              geoError={geoError}
              isLocating={isLocating}
              onRefreshGps={onRefreshGps}
            />
          </div>
        </section>
      </div>

      {/* Full-Width Today's Punches Timeline */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6">
        <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Marcações de hoje</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Horários auditados pelo servidor e autenticados por GPS
            </p>
          </div>
          <span className="font-mono tabular-nums text-xs text-slate-600 font-medium">
            {todayEntries.length} {todayEntries.length === 1 ? 'registro' : 'registros'}
          </span>
        </div>

        {todayEntries.length === 0 ? (
          <div className="py-10 text-center space-y-1.5">
            <p className="text-sm font-medium text-slate-700">
              Nenhuma marcação registrada hoje
            </p>
            <p className="text-xs text-slate-500">
              Garanta que sua localização está dentro da cerca geográfica e toque em Registrar Entrada.
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {todayEntries.map((entry) => (
              <li
                key={entry.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="flex items-center gap-3.5 min-w-0">
                  <span className="font-mono tabular-nums text-base font-semibold text-slate-900 shrink-0">
                    {formatEntryTimeFull(entry)}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {PUNCH_LABELS[entry.type]}
                    </p>
                    <p className="text-xs text-slate-500 truncate">
                      {entry.workplaceName}
                      {entry.notes ? ` · ${entry.notes}` : ''}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 text-xs shrink-0">
                  {entry.syncStatus === 'pending' && (
                    <span className="text-amber-700 font-medium inline-flex items-center gap-1">
                      <CloudOff className="w-3.5 h-3.5" />
                      Salvo offline
                    </span>
                  )}
                  {entry.syncStatus === 'failed' && (
                    <span className="text-red-700 font-medium inline-flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Erro ao sincronizar
                    </span>
                  )}
                  <span className="font-mono tabular-nums text-slate-500 inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5" />
                    {formatDistance(entry.distanceMeters)}
                  </span>
                  {entry.geoVerified ? (
                    <span className="text-emerald-700 font-medium inline-flex items-center gap-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Autenticado
                    </span>
                  ) : (
                    <span className="text-amber-700 font-medium inline-flex items-center gap-1">
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Externo
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
