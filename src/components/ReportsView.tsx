import { useMemo, useState } from 'react';
import {
  BookmarkCheck,
  CheckCircle2,
  Download,
  FileDown,
  FileText,
  Printer,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import type { Holiday, TimeEntry, TimeReport, UserProfile } from '../types';
import {
  buildPeriodSummaries,
  exportReportToCSV,
  formatDatePtBR,
  formatEntryTime,
  formatMinutesToHHMM,
  formatWeekdayShortPtBR,
  getLocalDateString,
  getMonthRange,
  getWeekRange,
} from '../utils/time';
import { generateStyledTimesheetPdf } from '../utils/pdfExport';
import { SignatureModal } from './SignatureModal';
import { WeeklyHoursDashboard } from './WeeklyHoursDashboard';

interface ReportsViewProps {
  profile: UserProfile;
  employees: UserProfile[];
  entries: TimeEntry[];
  holidays: Holiday[];
  savedReports: TimeReport[];
  onSaveReport: (report: Omit<TimeReport, 'id' | 'createdAt'>) => Promise<void>;
  onDeleteReport: (reportId: string) => Promise<void>;
}

type ReportPreset = 'week' | 'current_month' | 'prev_month' | 'custom';

export function ReportsView({
  profile,
  employees,
  entries,
  holidays,
  savedReports,
  onSaveReport,
  onDeleteReport,
}: ReportsViewProps) {
  const isAdmin = profile.role === 'admin';
  const currentMonth = getMonthRange(0);
  const [preset, setPreset] = useState<ReportPreset>('current_month');
  const [customStart, setCustomStart] = useState(currentMonth.start);
  const [customEnd, setCustomEnd] = useState(getLocalDateString());
  const [selectedUserId, setSelectedUserId] = useState<string>(profile.uid);
  const [saving, setSaving] = useState(false);
  const [savedFeedback, setSavedFeedback] = useState<string | null>(null);
  const [isSignatureOpen, setIsSignatureOpen] = useState(false);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);

  const targetUser = employees.find((e) => e.uid === selectedUserId) ?? profile;

  const period = useMemo(() => {
    const today = getLocalDateString();
    if (preset === 'week') {
      const r = getWeekRange();
      return {
        start: r.start,
        end: r.end > today ? today : r.end,
        label: `Semana (${formatDatePtBR(r.start)} a ${formatDatePtBR(r.end)})`,
      };
    }
    if (preset === 'prev_month') {
      const r = getMonthRange(-1);
      return { start: r.start, end: r.end, label: r.label };
    }
    if (preset === 'custom') {
      const start = customStart <= customEnd ? customStart : customEnd;
      const end = customStart <= customEnd ? customEnd : customStart;
      return {
        start,
        end,
        label: `${formatDatePtBR(start)} a ${formatDatePtBR(end)}`,
      };
    }
    const r = getMonthRange(0);
    return {
      start: r.start,
      end: r.end > today ? today : r.end,
      label: r.label,
    };
  }, [customEnd, customStart, preset]);

  const userEntries = useMemo(() => {
    const uid = isAdmin ? targetUser.uid : profile.uid;
    return entries.filter((e) => e.userId === uid);
  }, [entries, isAdmin, profile.uid, targetUser.uid]);

  const summaries = useMemo(() => {
    return buildPeriodSummaries(
      userEntries,
      period.start,
      period.end,
      targetUser.dailyTargetMinutes,
      true,
      Date.now(),
      holidays
    );
  }, [holidays, period.end, period.start, targetUser.dailyTargetMinutes, userEntries]);

  const totals = useMemo(() => {
    const totalWorkedMinutes = summaries.reduce((acc, s) => acc + s.workedMinutes, 0);
    const totalExpectedMinutes = summaries.reduce((acc, s) => acc + s.expectedMinutes, 0);
    const balanceMinutes = totalWorkedMinutes - totalExpectedMinutes;
    const daysWorked = summaries.filter((s) => s.totalPunches > 0).length;
    const totalPunches = summaries.reduce((acc, s) => acc + s.totalPunches, 0);
    const totalGeoVerified = summaries.reduce((acc, s) => acc + s.geoVerifiedCount, 0);
    const geoCompliancePercent =
      totalPunches > 0 ? Math.round((totalGeoVerified / totalPunches) * 100) : 100;

    return {
      totalWorkedMinutes,
      totalExpectedMinutes,
      balanceMinutes,
      daysWorked,
      totalPunches,
      totalGeoVerified,
      geoCompliancePercent,
    };
  }, [summaries]);

  const visibleReports = useMemo(() => {
    if (isAdmin) return savedReports;
    return savedReports.filter((r) => r.userId === profile.uid);
  }, [isAdmin, profile.uid, savedReports]);

  const handleSaveSnapshot = async () => {
    setSaving(true);
    setSavedFeedback(null);
    try {
      await onSaveReport({
        userId: targetUser.uid,
        userName: targetUser.displayName,
        periodStart: period.start,
        periodEnd: period.end,
        periodLabel: period.label.slice(0, 80),
        totalWorkedMinutes: Math.min(50000, Math.max(0, Math.round(totals.totalWorkedMinutes))),
        totalExpectedMinutes: Math.min(50000, Math.max(0, Math.round(totals.totalExpectedMinutes))),
        balanceMinutes: Math.min(50000, Math.max(-50000, Math.round(totals.balanceMinutes))),
        daysWorked: Math.min(366, Math.max(0, totals.daysWorked)),
        geoCompliancePercent: totals.geoCompliancePercent,
        entryCount: Math.min(2000, totals.totalPunches),
        generatedBy: profile.uid,
      });
      setSavedFeedback('Fechamento salvo com sucesso.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmPdf = async (signatureDataUrl: string | null) => {
    setIsGeneratingPdf(true);
    setSavedFeedback(null);
    try {
      const docCode = await generateStyledTimesheetPdf({
        employee: targetUser,
        signerName: profile.displayName,
        signerEmail: profile.email,
        periodStart: period.start,
        periodEnd: period.end,
        periodLabel: period.label,
        summaries,
        entries: userEntries,
        signatureDataUrl,
      });
      setIsSignatureOpen(false);
      setSavedFeedback(
        `PDF ${docCode} gerado com assinatura digital e detalhes das marcações geolocalizadas.`
      );
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Controls Bar (hidden when printing) */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 print-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-lg font-semibold text-slate-900">Relatórios Automáticos</h1>
            <p className="text-xs text-slate-500 mt-0.5">
              Consolidação automática de jornada, banco de horas e auditoria por geolocalização
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => exportReportToCSV(summaries, targetUser.displayName, period.label)}
              className="min-h-[44px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Exportar CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[44px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Printer className="w-4 h-4" />
              Imprimir
            </button>
            <button
              type="button"
              onClick={() => setIsSignatureOpen(true)}
              className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <FileDown className="w-4 h-4" />
              Gerar PDF Assinado
            </button>
            <button
              type="button"
              onClick={handleSaveSnapshot}
              disabled={saving}
              className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <BookmarkCheck className="w-4 h-4" />
              {saving ? 'Salvando...' : 'Salvar Fechamento'}
            </button>
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-center gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(
              [
                ['week', 'Esta Semana'],
                ['current_month', 'Este Mês'],
                ['prev_month', 'Mês Anterior'],
                ['custom', 'Personalizado'],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setPreset(key)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  preset === key
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {preset === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                aria-label="Data inicial"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="min-h-[44px] px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono"
              />
              <span className="text-xs text-slate-400">até</span>
              <input
                type="date"
                aria-label="Data final"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="min-h-[44px] px-3 py-1.5 text-xs bg-white border border-slate-200 rounded-lg font-mono"
              />
            </div>
          )}

          {isAdmin && employees.length > 0 && (
            <select
              aria-label="Colaborador do relatório"
              value={selectedUserId}
              onChange={(e) => setSelectedUserId(e.target.value)}
              className="md:ml-auto md:w-64 min-h-[44px] px-3 py-2 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-700"
            >
              {employees.map((emp) => (
                <option key={emp.uid} value={emp.uid}>
                  {emp.displayName} · {emp.department}
                </option>
              ))}
            </select>
          )}
        </div>

        {savedFeedback && (
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{savedFeedback}</span>
          </div>
        )}
      </div>

      {/* Print-Only Official Header */}
      <div className="hidden print-only border-b border-slate-300 pb-4 mb-4">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-xl font-bold text-slate-900">
              CronoPonto — Espelho de Ponto Eletrônico
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              Colaborador: {targetUser.displayName} · {targetUser.department} · {targetUser.roleTitle}
            </p>
            <p className="text-xs text-slate-600">E-mail: {targetUser.email}</p>
          </div>
          <div className="text-right text-xs text-slate-600">
            <p className="font-semibold text-slate-900">Período: {period.label}</p>
            <p>Meta diária: {formatMinutesToHHMM(targetUser.dailyTargetMinutes)}</p>
          </div>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <span className="text-xs text-slate-500 block">Horas Trabalhadas</span>
          <span className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1 block">
            {formatMinutesToHHMM(totals.totalWorkedMinutes)}
          </span>
          <span className="text-xs text-slate-500 mt-1 block">
            {totals.daysWorked} {totals.daysWorked === 1 ? 'dia com registro' : 'dias com registro'}
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <span className="text-xs text-slate-500 block">Jornada Prevista</span>
          <span className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1 block">
            {formatMinutesToHHMM(totals.totalExpectedMinutes)}
          </span>
          <span className="text-xs text-slate-500 mt-1 block">
            Base {formatMinutesToHHMM(targetUser.dailyTargetMinutes)}/dia útil
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <span className="text-xs text-slate-500 block">Banco de Horas</span>
          <span
            className={`font-mono tabular-nums text-2xl font-bold mt-1 block ${
              totals.balanceMinutes >= 0 ? 'text-emerald-700' : 'text-red-700'
            }`}
          >
            {formatMinutesToHHMM(totals.balanceMinutes, true)}
          </span>
          <span className="text-xs text-slate-500 mt-1 block">
            {totals.balanceMinutes >= 0 ? 'Saldo positivo no período' : 'Horas a compensar'}
          </span>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <span className="text-xs text-slate-500 block">Autenticação GPS</span>
          <span className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1 block">
            {totals.geoCompliancePercent}%
          </span>
          <span className="text-xs text-slate-500 mt-1 block">
            {totals.totalGeoVerified} de {totals.totalPunches} marcações
          </span>
        </div>
      </div>

      {/* Recharts Dashboard: Current Week Daily Hours */}
      <div className="break-inside-avoid">
        <WeeklyHoursDashboard
          entries={userEntries}
          employeeName={targetUser.displayName}
          dailyTargetMinutes={targetUser.dailyTargetMinutes}
          holidays={holidays}
        />
      </div>

      {/* Automatic Espelho de Ponto Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Detalhamento Diário — {targetUser.displayName}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{period.label}</p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {summaries.length} dias no período
          </span>
        </div>

        {summaries.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Nenhum dia útil ou registro encontrado para o período selecionado.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-4">Data</th>
                  <th className="py-2.5 px-2.5">Ent.</th>
                  <th className="py-2.5 px-2.5">Int. Início</th>
                  <th className="py-2.5 px-2.5">Int. Fim</th>
                  <th className="py-2.5 px-2.5">Saída</th>
                  <th className="py-2.5 px-2.5 text-right">Trabalhado</th>
                  <th className="py-2.5 px-2.5 text-right">Previsto</th>
                  <th className="py-2.5 px-3 text-right">Saldo</th>
                  <th className="py-2.5 px-4">GPS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {[...summaries]
                  .sort((a, b) => a.date.localeCompare(b.date))
                  .map((row) => (
                    <tr key={row.date} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 whitespace-nowrap">
                        <span className="font-mono tabular-nums text-slate-900">
                          {formatDatePtBR(row.date)}
                        </span>
                        <span className="text-xs text-slate-500 ml-1.5">
                          {formatWeekdayShortPtBR(row.date)}
                        </span>
                        {row.holiday && (
                          <span className="block text-[11px] text-emerald-700 font-medium">
                            Feriado: {row.holiday.name}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-slate-700">
                        {formatEntryTime(row.clockIn)}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-slate-700">
                        {formatEntryTime(row.breakStart)}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-slate-700">
                        {formatEntryTime(row.breakEnd)}
                      </td>
                      <td className="py-2.5 px-2.5 font-mono tabular-nums text-slate-700">
                        {formatEntryTime(row.clockOut)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums font-medium text-slate-900">
                        {formatMinutesToHHMM(row.workedMinutes)}
                      </td>
                      <td className="py-2.5 px-2.5 text-right font-mono tabular-nums text-slate-500">
                        {formatMinutesToHHMM(row.expectedMinutes)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                          row.balanceMinutes >= 0 ? 'text-emerald-700' : 'text-red-700'
                        }`}
                      >
                        {formatMinutesToHHMM(row.balanceMinutes, true)}
                      </td>
                      <td className="py-2.5 px-4 text-xs whitespace-nowrap">
                        {row.totalPunches === 0 ? (
                          <span className="text-slate-400">—</span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-emerald-700 font-mono tabular-nums">
                            <ShieldCheck className="w-3.5 h-3.5" />
                            {row.geoVerifiedCount}/{row.totalPunches}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Print-Only Signature Block */}
      <div className="hidden print-only pt-10 grid grid-cols-2 gap-12">
        <div className="border-t border-slate-400 pt-2 text-center text-xs text-slate-700">
          <p className="font-semibold text-slate-900">{targetUser.displayName}</p>
          <p>Assinatura do Colaborador</p>
        </div>
        <div className="border-t border-slate-400 pt-2 text-center text-xs text-slate-700">
          <p className="font-semibold text-slate-900">Recursos Humanos / Gestão</p>
          <p>Responsável pela Aprovação</p>
        </div>
      </div>

      {/* Saved Report Snapshots (hidden when printing) */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4 print-hidden">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Fechamentos Salvos</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Histórico de relatórios mensais e semanais consolidados no sistema
            </p>
          </div>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {visibleReports.length} {visibleReports.length === 1 ? 'relatório' : 'relatórios'}
          </span>
        </div>

        {visibleReports.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            Nenhum fechamento salvo ainda. Use o botão Salvar Fechamento acima para arquivar este período.
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {visibleReports.map((rep) => (
              <li
                key={rep.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <FileText className="w-4 h-4 text-slate-400 mt-0.5 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 truncate">
                      {rep.userName} · {rep.periodLabel}
                    </p>
                    <p className="text-xs text-slate-500 font-mono tabular-nums">
                      Trabalhado: {formatMinutesToHHMM(rep.totalWorkedMinutes)} · Saldo:{' '}
                      {formatMinutesToHHMM(rep.balanceMinutes, true)} · GPS: {rep.geoCompliancePercent}%
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteReport(rep.id)}
                  className="min-h-[36px] px-2.5 text-xs text-red-700 hover:bg-red-50 rounded-md inline-flex items-center gap-1 self-end sm:self-center shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Remover
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <SignatureModal
        isOpen={isSignatureOpen}
        employeeName={targetUser.displayName}
        signerName={profile.displayName}
        signerEmail={profile.email}
        periodLabel={period.label}
        totalWorkedLabel={formatMinutesToHHMM(totals.totalWorkedMinutes)}
        geoSummaryLabel={`${totals.totalGeoVerified}/${totals.totalPunches} (${totals.geoCompliancePercent}%)`}
        isGenerating={isGeneratingPdf}
        onClose={() => setIsSignatureOpen(false)}
        onConfirmGenerate={handleConfirmPdf}
      />
    </div>
  );
}
