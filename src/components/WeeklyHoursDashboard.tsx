import { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Holiday, TimeEntry } from '../types';
import {
  addDays,
  calculateDayStats,
  formatDatePtBR,
  formatMinutesToHHMM,
  getWeekRange,
} from '../utils/time';

interface WeeklyHoursDashboardProps {
  entries: TimeEntry[];
  employeeName: string;
  dailyTargetMinutes: number;
  holidays?: Holiday[];
}

interface WeekDayChartPoint {
  date: string;
  shortLabel: string;
  fullDateLabel: string;
  workedMinutes: number;
  workedHours: number;
  breakMinutes: number;
  expectedMinutes: number;
  balanceMinutes: number;
  totalPunches: number;
  isWeekend: boolean;
  holidayName: string | null;
  metTarget: boolean;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: WeekDayChartPoint }>;
}

function WeeklyTooltip({ active, payload }: CustomTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;

  return (
    <div className="bg-white border border-slate-200 rounded-lg p-3 shadow-sm text-xs space-y-1.5 min-w-[180px]">
      <div className="font-semibold text-slate-900 border-b border-slate-100 pb-1">
        {point.fullDateLabel}
        {point.holidayName && (
          <span className="block text-[11px] text-emerald-700 font-medium mt-0.5">
            Feriado: {point.holidayName}
          </span>
        )}
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-500">Trabalhado</span>
        <span className="font-mono tabular-nums font-semibold text-slate-900">
          {formatMinutesToHHMM(point.workedMinutes)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-500">Intervalo</span>
        <span className="font-mono tabular-nums text-slate-700">
          {formatMinutesToHHMM(point.breakMinutes)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4">
        <span className="text-slate-500">Previsto</span>
        <span className="font-mono tabular-nums text-slate-700">
          {formatMinutesToHHMM(point.expectedMinutes)}
        </span>
      </div>
      <div className="flex items-center justify-between gap-4 border-t border-slate-100 pt-1">
        <span className="text-slate-500">Saldo</span>
        <span
          className={`font-mono tabular-nums font-semibold ${
            point.balanceMinutes >= 0 ? 'text-emerald-700' : 'text-red-700'
          }`}
        >
          {formatMinutesToHHMM(point.balanceMinutes, true)}
        </span>
      </div>
    </div>
  );
}

const WEEKDAY_ABBR = ['Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb', 'Dom'];

export function WeeklyHoursDashboard({
  entries,
  employeeName,
  dailyTargetMinutes,
  holidays = [],
}: WeeklyHoursDashboardProps) {
  const week = useMemo(() => getWeekRange(new Date()), []);
  const targetHours = Number((dailyTargetMinutes / 60).toFixed(2));

  const chartData: WeekDayChartPoint[] = useMemo(() => {
    const nowMs = Date.now();
    const days: WeekDayChartPoint[] = [];

    for (let i = 0; i < 7; i += 1) {
      const dateStr = addDays(week.start, i);
      const dayEntries = entries.filter((e) => e.date === dateStr);
      const stats = calculateDayStats(dateStr, dayEntries, dailyTargetMinutes, nowMs, holidays);
      const isWeekend = i >= 5;
      const [, month, dayNum] = dateStr.split('-');

      const [y, m, d] = dateStr.split('-').map(Number);
      const fullDate = new Intl.DateTimeFormat('pt-BR', {
        weekday: 'long',
        day: '2-digit',
        month: '2-digit',
      }).format(new Date(y, m - 1, d));

      days.push({
        date: dateStr,
        shortLabel: `${WEEKDAY_ABBR[i]} ${dayNum}/${month}`,
        fullDateLabel: fullDate.charAt(0).toUpperCase() + fullDate.slice(1),
        workedMinutes: stats.workedMinutes,
        workedHours: Number((stats.workedMinutes / 60).toFixed(2)),
        breakMinutes: stats.breakMinutes,
        expectedMinutes: stats.expectedMinutes,
        balanceMinutes: stats.balanceMinutes,
        totalPunches: stats.totalPunches,
        isWeekend,
        holidayName: stats.holiday ? stats.holiday.name : null,
        metTarget:
          stats.expectedMinutes > 0
            ? stats.workedMinutes >= stats.expectedMinutes
            : stats.workedMinutes > 0,
      });
    }

    return days;
  }, [dailyTargetMinutes, entries, holidays, week.start]);

  const weeklyTotals = useMemo(() => {
    const totalMinutes = chartData.reduce((acc, d) => acc + d.workedMinutes, 0);
    const activeDays = chartData.filter((d) => d.workedMinutes > 0).length;
    const avgMinutes = activeDays > 0 ? Math.round(totalMinutes / activeDays) : 0;
    const maxHours = Math.max(
      targetHours + 1,
      ...chartData.map((d) => Math.ceil(d.workedHours))
    );
    return { totalMinutes, activeDays, avgMinutes, maxHours };
  }, [chartData, targetHours]);

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Dashboard Semanal — {employeeName}
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Horas trabalhadas por dia na semana atual ({formatDatePtBR(week.start)} a{' '}
            {formatDatePtBR(week.end)})
          </p>
        </div>

        <div className="flex items-center gap-6 text-xs shrink-0">
          <div>
            <span className="text-slate-500 block">Total da semana</span>
            <span className="font-mono tabular-nums text-base font-bold text-slate-900">
              {formatMinutesToHHMM(weeklyTotals.totalMinutes)}
            </span>
          </div>
          <div>
            <span className="text-slate-500 block">Média / dia ativo</span>
            <span className="font-mono tabular-nums text-base font-bold text-slate-900">
              {formatMinutesToHHMM(weeklyTotals.avgMinutes)}
            </span>
          </div>
        </div>
      </div>

      <div className="h-64 sm:h-72 w-full min-w-0">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={chartData}
            margin={{ top: 12, right: 12, left: -16, bottom: 4 }}
          >
            <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
            <XAxis
              dataKey="shortLabel"
              tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
              axisLine={{ stroke: '#e2e8f0' }}
              tickLine={false}
              interval={0}
            />
            <YAxis
              domain={[0, Math.max(10, weeklyTotals.maxHours)]}
              tickFormatter={(val: number) => `${val}h`}
              tick={{ fill: '#64748b', fontSize: 11, fontFamily: 'JetBrains Mono, monospace' }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              cursor={{ fill: 'rgba(241, 245, 249, 0.7)' }}
              content={<WeeklyTooltip />}
            />
            <ReferenceLine
              y={targetHours}
              stroke="#64748b"
              strokeDasharray="4 4"
              strokeWidth={1.5}
            />
            <Bar dataKey="workedHours" radius={[6, 6, 0, 0]} maxBarSize={44}>
              {chartData.map((entry) => {
                const fill =
                  entry.workedMinutes === 0
                    ? '#e2e8f0'
                    : entry.metTarget
                      ? '#15803d'
                      : '#1d4ed8';
                return <Cell key={entry.date} fill={fill} />;
              })}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3 text-xs text-slate-600">
        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-emerald-700 inline-block" />
            Meta atingida ({formatMinutesToHHMM(dailyTargetMinutes)})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-blue-700 inline-block" />
            Jornada parcial
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-4 border-t-2 border-dashed border-slate-500 inline-block" />
            Linha de meta diária
          </span>
        </div>

        {weeklyTotals.activeDays === 0 && (
          <span className="text-slate-500">
            Nenhuma marcação registrada nesta semana até o momento.
          </span>
        )}
      </div>
    </section>
  );
}
