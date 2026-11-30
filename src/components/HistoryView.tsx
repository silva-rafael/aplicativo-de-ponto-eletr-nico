import { useMemo, useState } from 'react';
import { AlertTriangle, Search, ShieldCheck, Trash2 } from 'lucide-react';
import type { DailySummary, Holiday, TimeEntry, UserProfile } from '../types';
import { formatDistance } from '../utils/geo';
import {
  PUNCH_LABELS,
  buildPeriodSummaries,
  formatDatePtBR,
  formatEntryTime,
  formatEntryTimeFull,
  formatMinutesToHHMM,
  formatWeekdayShortPtBR,
  getLocalDateString,
  getMonthRange,
  getWeekRange,
} from '../utils/time';

interface HistoryViewProps {
  profile: UserProfile;
  employees: UserProfile[];
  entries: TimeEntry[];
  holidays: Holiday[];
  onDeleteEntry: (entryId: string) => Promise<void>;
}

type PeriodFilter = 'week' | 'month' | 'prev_month';

export function HistoryView({
  profile,
  employees,
  entries,
  holidays,
  onDeleteEntry,
}: HistoryViewProps) {
  const [periodFilter, setPeriodFilter] = useState<PeriodFilter>('month');
  const [selectedUserId, setSelectedUserId] = useState<string>(profile.uid);
  const [searchTerm, setSearchTerm] = useState('');
  const [expandedDate, setExpandedDate] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const isAdmin = profile.role === 'admin';
  const targetUser =
    employees.find((e) => e.uid === selectedUserId) ?? profile;

  const range = useMemo(() => {
    if (periodFilter === 'week') {
      const r = getWeekRange();
      return { start: r.start, end: r.end };
    }
    if (periodFilter === 'prev_month') {
      const r = getMonthRange(-1);
      return { start: r.start, end: r.end };
    }
    const r = getMonthRange(0);
    return { start: r.start, end: r.end };
  }, [periodFilter]);

  const userEntries = useMemo(() => {
    const uid = isAdmin ? selectedUserId : profile.uid;
    return entries.filter((e) => e.userId === uid);
  }, [entries, isAdmin, profile.uid, selectedUserId]);

  const summaries: DailySummary[] = useMemo(() => {
    const todayStr = getLocalDateString();
    const effectiveEnd = range.end > todayStr ? todayStr : range.end;
    const all = buildPeriodSummaries(
      userEntries,
      range.start,
      effectiveEnd,
      targetUser.dailyTargetMinutes,
      false,
      Date.now(),
      holidays
    );
    if (!searchTerm.trim()) return all;
    const q = searchTerm.toLowerCase();
    return all.filter(
      (s) =>
        formatDatePtBR(s.date).includes(q) ||
        s.workplaceNames.some((w) => w.toLowerCase().includes(q)) ||
        (s.holiday?.name.toLowerCase().includes(q) ?? false)
    );
  }, [holidays, range.end, range.start, searchTerm, targetUser.dailyTargetMinutes, userEntries]);

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteEntry(id);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold text-slate-900">Espelho de Ponto</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Histórico detalhado de entradas, intervalos, saídas e comprovação geográfica
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['week', 'Semana'],
                  ['month', 'Este Mês'],
                  ['prev_month', 'Mês Anterior'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPeriodFilter(key)}
                  className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    periodFilter === key
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3 pt-1">
          {isAdmin && employees.length > 0 && (
            <select
              aria-label="Selecionar colaborador"
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="sm:w-64 min-h-[44px] px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
            >
              {employees.map((emp) => (
                <option key={emp.uid} value={emp.uid}>
                  {emp.displayName} ({emp.department})
                </option>
              ))}
            </select>
          )}

          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filtrar por data (dd/mm/aaaa) ou local..."
              className="w-full min-h-[44px] pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>
        </div>
      </div>

      {/* Desktop High-Density Table */}
      <div className="hidden md:block bg-white border border-slate-200 rounded-xl overflow-hidden">
        {summaries.length === 0 ? (
          <div className="p-12 text-center space-y-1">
            <p className="text-sm font-medium text-slate-700">
              Nenhum registro encontrado no período
            </p>
            <p className="text-xs text-slate-500">
              Altere o filtro de período ou registre um novo ponto na aba principal.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-3 px-4">Data</th>
                  <th className="py-3 px-3">Entrada</th>
                  <th className="py-3 px-3">Saída Int.</th>
                  <th className="py-3 px-3">Retorno</th>
                  <th className="py-3 px-3">Saída</th>
                  <th className="py-3 px-3 text-right">Trabalhado</th>
                  <th className="py-3 px-3 text-right">Saldo</th>
                  <th className="py-3 px-4">Autenticação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {summaries.map((day) => {
                  const isOpen = expandedDate === day.date;
                  return (
                    <tr
                      key={day.date}
                      onClick={() => setExpandedDate(isOpen ? null : day.date)}
                      className="hover:bg-slate-50/80 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 whitespace-nowrap">
                        <span className="font-mono tabular-nums font-medium text-slate-900">
                          {formatDatePtBR(day.date)}
                        </span>
                        <span className="text-xs text-slate-500 ml-2">
                          {formatWeekdayShortPtBR(day.date)}
                        </span>
                        {day.holiday && (
                          <span className="block text-[11px] text-emerald-700 font-medium">
                            Feriado: {day.holiday.name}
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-700">
                        {formatEntryTime(day.clockIn)}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-700">
                        {formatEntryTime(day.breakStart)}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-700">
                        {formatEntryTime(day.breakEnd)}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-700">
                        {formatEntryTime(day.clockOut)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                        {formatMinutesToHHMM(day.workedMinutes)}
                      </td>
                      <td
                        className={`py-3 px-3 text-right font-mono tabular-nums font-medium ${
                          day.balanceMinutes >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatMinutesToHHMM(day.balanceMinutes, true)}
                      </td>
                      <td className="py-3 px-4 text-xs">
                        {day.geoVerifiedCount === day.totalPunches ? (
                          <span className="text-emerald-700 inline-flex items-center gap-1 font-medium">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {day.geoVerifiedCount}/{day.totalPunches} GPS
                          </span>
                        ) : (
                          <span className="text-amber-700 inline-flex items-center gap-1 font-medium">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            {day.geoVerifiedCount}/{day.totalPunches} GPS
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Expanded Day Punch Audit Drawer (for desktop inspection / admin delete) */}
      {expandedDate && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900">
              Detalhes de {formatDatePtBR(expandedDate)}
            </h3>
            <button
              type="button"
              onClick={() => setExpandedDate(null)}
              className="text-xs text-slate-500 hover:text-slate-900"
            >
              Fechar
            </button>
          </div>
          <ul className="divide-y divide-slate-100">
            {(summaries.find((s) => s.date === expandedDate)?.entries ?? []).map((entry) => (
              <li
                key={entry.id}
                className="py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <div className="min-w-0">
                  <span className="font-mono tabular-nums font-semibold text-slate-900 mr-2.5">
                    {formatEntryTimeFull(entry)}
                  </span>
                  <span className="font-medium text-slate-800">{PUNCH_LABELS[entry.type]}</span>
                  <span className="text-slate-500 ml-2">
                    · {entry.workplaceName} ({formatDistance(entry.distanceMeters)})
                  </span>
                  {entry.notes && (
                    <span className="text-slate-500 ml-2">· {entry.notes}</span>
                  )}
                </div>
                {isAdmin && (
                  <button
                    type="button"
                    disabled={deletingId === entry.id}
                    onClick={() => handleDelete(entry.id)}
                    className="min-h-[36px] px-2.5 text-red-700 hover:bg-red-50 rounded-md inline-flex items-center gap-1 shrink-0"
                    title="Remover marcação"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Excluir
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Mobile Tap-Friendly Cards */}
      <div className="md:hidden space-y-3">
        {summaries.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-8 text-center">
            <p className="text-sm font-medium text-slate-700">
              Nenhum registro no período
            </p>
          </div>
        ) : (
          summaries.map((day) => (
            <div
              key={day.date}
              className="bg-white border border-slate-200 rounded-xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between">
                <div>
                  <span className="font-mono tabular-nums text-sm font-semibold text-slate-900">
                    {formatDatePtBR(day.date)}
                  </span>
                  <span className="text-xs text-slate-500 ml-2">
                    {formatWeekdayShortPtBR(day.date)}
                  </span>
                  {day.holiday && (
                    <span className="block text-[11px] text-emerald-700 font-medium">
                      Feriado: {day.holiday.name}
                    </span>
                  )}
                </div>
                <span className="font-mono tabular-nums text-sm font-bold text-slate-900">
                  {formatMinutesToHHMM(day.workedMinutes)}
                </span>
              </div>

              <div className="grid grid-cols-4 gap-2 text-center border-t border-slate-100 pt-2.5 text-xs">
                <div>
                  <span className="text-slate-500 block">Entrada</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {formatEntryTime(day.clockIn)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Int. Início</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {formatEntryTime(day.breakStart)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Int. Fim</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {formatEntryTime(day.breakEnd)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Saída</span>
                  <span className="font-mono tabular-nums font-medium text-slate-900">
                    {formatEntryTime(day.clockOut)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs">
                <span className="text-slate-500 truncate max-w-[60%]">
                  {day.workplaceNames.join(', ') || '—'}
                </span>
                <span
                  className={`font-mono tabular-nums font-medium ${
                    day.balanceMinutes >= 0 ? 'text-emerald-700' : 'text-red-700'
                  }`}
                >
                  Saldo {formatMinutesToHHMM(day.balanceMinutes, true)}
                </span>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
