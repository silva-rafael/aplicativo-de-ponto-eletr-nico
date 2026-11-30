import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  Ban,
  Bell,
  BellRing,
  CalendarOff,
  CalendarPlus,
  Check,
  CheckCircle2,
  Copy,
  Link2,
  MapPin,
  Navigation,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
  Volume2,
} from 'lucide-react';
import type {
  EmployeeInvite,
  GeoPosition,
  Holiday,
  HolidayScope,
  InviteStatus,
  LocalNotificationPrefs,
  UserProfile,
  Workplace,
} from '../types';
import { formatCoordinates } from '../utils/geo';
import {
  type BrowserNotificationPermission,
  WEEKDAY_OPTIONS,
  computeDefaultExitTime,
  isValidHHMM,
} from '../utils/notifications';
import { formatDatePtBR, formatMinutesToHHMM, formatWeekdayShortPtBR } from '../utils/time';

interface ManagementViewProps {
  profile: UserProfile;
  employees: UserProfile[];
  invites: EmployeeInvite[];
  workplaces: Workplace[];
  holidays: Holiday[];
  position: GeoPosition | null;
  notifPrefs: LocalNotificationPrefs;
  browserPermission: BrowserNotificationPermission;
  onRefreshGps: () => void;
  onUpdateOwnProfile: (data: {
    displayName: string;
    department: string;
    roleTitle: string;
  }) => Promise<void>;
  onSaveNotificationPrefs: (prefs: LocalNotificationPrefs) => Promise<void>;
  onRequestNotificationPermission: () => Promise<void>;
  onTestNotification: () => Promise<void>;
  onCreateInvite: (data: {
    email: string;
    displayName: string;
    department: string;
    roleTitle: string;
    dailyTargetMinutes: number;
    scheduledEntryTime: string;
    scheduledExitTime: string;
  }) => Promise<string>;
  onUpdateInviteStatus: (inviteId: string, status: InviteStatus) => Promise<void>;
  onDeleteInvite: (inviteId: string) => Promise<void>;
  onSaveWorkplace: (
    data: {
      name: string;
      address: string;
      latitude: number;
      longitude: number;
      radiusMeters: number;
      allowRemoteException: boolean;
      active: boolean;
    },
    editId?: string
  ) => Promise<void>;
  onDeleteWorkplace: (id: string) => Promise<void>;
  onSaveHoliday: (
    data: {
      date: string;
      name: string;
      scope: HolidayScope;
      recurring: boolean;
      notes: string;
    },
    editId?: string
  ) => Promise<void>;
  onImportNationalHolidays: (
    items: Array<{
      date: string;
      name: string;
      scope: HolidayScope;
      recurring: boolean;
      notes: string;
    }>
  ) => Promise<number>;
  onDeleteHoliday: (id: string) => Promise<void>;
  onUpdateEmployeeTarget: (
    uid: string,
    dailyTargetMinutes: number,
    department: string,
    roleTitle: string,
    scheduledEntryTime?: string,
    scheduledExitTime?: string
  ) => Promise<void>;
}

type AdminSubTab = 'profile' | 'workplaces' | 'team' | 'holidays';

function getBrazilianNationalHolidays(year: number): Array<{
  date: string;
  name: string;
  scope: HolidayScope;
  recurring: boolean;
  notes: string;
}> {
  // Anonymous Gregorian Easter algorithm for movable holidays (Carnaval, Sexta-Feira Santa, Corpus Christi)
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  const easter = new Date(year, month - 1, day);

  const formatOffset = (offsetDays: number) => {
    const dt = new Date(easter);
    dt.setDate(dt.getDate() + offsetDays);
    const y = dt.getFullYear();
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const dd = String(dt.getDate()).padStart(2, '0');
    return `${y}-${mm}-${dd}`;
  };

  const yStr = String(year);
  return [
    { date: `${yStr}-01-01`, name: 'Confraternização Universal', scope: 'national', recurring: true, notes: 'Feriado nacional fixo' },
    { date: formatOffset(-48), name: 'Carnaval (Segunda-feira)', scope: 'national', recurring: false, notes: 'Ponto facultativo / feriado móvel' },
    { date: formatOffset(-47), name: 'Carnaval (Terça-feira)', scope: 'national', recurring: false, notes: 'Feriado móvel nacional' },
    { date: formatOffset(-2), name: 'Paixão de Cristo (Sexta-Feira Santa)', scope: 'national', recurring: false, notes: 'Feriado nacional móvel' },
    { date: `${yStr}-04-21`, name: 'Tiradentes', scope: 'national', recurring: true, notes: 'Feriado nacional fixo' },
    { date: `${yStr}-05-01`, name: 'Dia Mundial do Trabalho', scope: 'national', recurring: true, notes: 'Feriado nacional fixo' },
    { date: formatOffset(60), name: 'Corpus Christi', scope: 'national', recurring: false, notes: 'Feriado móvel' },
    { date: `${yStr}-09-07`, name: 'Independência do Brasil', scope: 'national', recurring: true, notes: 'Feriado nacional fixo' },
    { date: `${yStr}-10-12`, name: 'Nossa Senhora Aparecida', scope: 'national', recurring: true, notes: 'Feriado nacional fixo' },
    { date: `${yStr}-11-02`, name: 'Finados', scope: 'national', recurring: true, notes: 'Feriado nacional fixo' },
    { date: `${yStr}-11-15`, name: 'Proclamação da República', scope: 'national', recurring: true, notes: 'Feriado nacional fixo' },
    { date: `${yStr}-11-20`, name: 'Dia Nacional de Zumbi e da Consciência Negra', scope: 'national', recurring: true, notes: 'Feriado nacional (Lei 14.759/2023)' },
    { date: `${yStr}-12-25`, name: 'Natal', scope: 'national', recurring: true, notes: 'Feriado nacional fixo' },
  ];
}

export function ManagementView({
  profile,
  employees,
  invites,
  workplaces,
  holidays,
  position,
  notifPrefs,
  browserPermission,
  onRefreshGps,
  onUpdateOwnProfile,
  onSaveNotificationPrefs,
  onRequestNotificationPermission,
  onTestNotification,
  onCreateInvite,
  onUpdateInviteStatus,
  onDeleteInvite,
  onSaveWorkplace,
  onDeleteWorkplace,
  onSaveHoliday,
  onImportNationalHolidays,
  onDeleteHoliday,
  onUpdateEmployeeTarget,
}: ManagementViewProps) {
  const isAdmin = profile.role === 'admin';
  const [adminSubTab, setAdminSubTab] = useState<AdminSubTab>('profile');

  // Own profile state
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [department, setDepartment] = useState(profile.department);
  const [roleTitle, setRoleTitle] = useState(profile.roleTitle);
  const [profileSaved, setProfileSaved] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);

  // Local notification & shift schedule state
  const [notifEnabled, setNotifEnabled] = useState(notifPrefs.enabled);
  const [entryTime, setEntryTime] = useState(notifPrefs.entryTime);
  const [exitTime, setExitTime] = useState(notifPrefs.exitTime);
  const [workDays, setWorkDays] = useState<number[]>(notifPrefs.workDays);
  const [advanceMinutes, setAdvanceMinutes] = useState(notifPrefs.advanceMinutes);
  const [overdueMinutes, setOverdueMinutes] = useState(notifPrefs.overdueReminderMinutes);
  const [soundEnabled, setSoundEnabled] = useState(notifPrefs.soundEnabled);
  const [savingNotifs, setSavingNotifs] = useState(false);
  const [notifsFeedback, setNotifsFeedback] = useState<string | null>(null);

  useEffect(() => {
    setNotifEnabled(notifPrefs.enabled);
    setEntryTime(notifPrefs.entryTime);
    setExitTime(notifPrefs.exitTime);
    setWorkDays(notifPrefs.workDays);
    setAdvanceMinutes(notifPrefs.advanceMinutes);
    setOverdueMinutes(notifPrefs.overdueReminderMinutes);
    setSoundEnabled(notifPrefs.soundEnabled);
  }, [notifPrefs]);

  // Workplace form state (Admin)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [wpName, setWpName] = useState('');
  const [wpAddress, setWpAddress] = useState('');
  const [wpLat, setWpLat] = useState('');
  const [wpLng, setWpLng] = useState('');
  const [wpRadius, setWpRadius] = useState('200');
  const [wpAllowRemote, setWpAllowRemote] = useState(false);
  const [wpActive, setWpActive] = useState(true);
  const [savingWp, setSavingWp] = useState(false);
  const [wpFeedback, setWpFeedback] = useState<string | null>(null);

  // Employee Invite form state (Admin)
  const [invEmail, setInvEmail] = useState('');
  const [invName, setInvName] = useState('');
  const [invDept, setInvDept] = useState('Operações');
  const [invRoleTitle, setInvRoleTitle] = useState('Colaborador');
  const [invTarget, setInvTarget] = useState(480);
  const [invEntryTime, setInvEntryTime] = useState('09:00');
  const [invExitTime, setInvExitTime] = useState('18:00');
  const [savingInv, setSavingInv] = useState(false);
  const [invFeedback, setInvFeedback] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Holiday form state (Admin)
  const [editingHolidayId, setEditingHolidayId] = useState<string | null>(null);
  const [holDate, setHolDate] = useState('');
  const [holName, setHolName] = useState('');
  const [holScope, setHolScope] = useState<HolidayScope>('national');
  const [holRecurring, setHolRecurring] = useState(false);
  const [holNotes, setHolNotes] = useState('');
  const [savingHoliday, setSavingHoliday] = useState(false);
  const [importingHolidays, setImportingHolidays] = useState(false);
  const [importYear, setImportYear] = useState(() => new Date().getFullYear());
  const [holidayFeedback, setHolidayFeedback] = useState<string | null>(null);

  const sortedHolidays = useMemo(() => {
    return [...holidays].sort((a, b) => a.date.localeCompare(b.date));
  }, [holidays]);

  const handleProfileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!displayName.trim() || !department.trim() || !roleTitle.trim()) return;
    setSavingProfile(true);
    setProfileSaved(false);
    try {
      await onUpdateOwnProfile({
        displayName: displayName.trim().slice(0, 100),
        department: department.trim().slice(0, 80),
        roleTitle: roleTitle.trim().slice(0, 80),
      });
      setProfileSaved(true);
    } finally {
      setSavingProfile(false);
    }
  };

  const toggleWorkDay = (day: number) => {
    setWorkDays((prev) => {
      if (prev.includes(day)) {
        if (prev.length <= 1) return prev; // at least 1 work day required
        return prev.filter((d) => d !== day);
      }
      return [...prev, day].sort((a, b) => a - b);
    });
  };

  const handleNotifsSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isValidHHMM(entryTime) || !isValidHHMM(exitTime)) {
      setNotifsFeedback('Informe horários válidos no formato HH:MM para entrada e saída.');
      return;
    }
    if (workDays.length === 0) {
      setNotifsFeedback('Selecione ao menos um dia da semana para a jornada programada.');
      return;
    }

    setSavingNotifs(true);
    setNotifsFeedback(null);
    try {
      await onSaveNotificationPrefs({
        enabled: notifEnabled,
        entryTime,
        exitTime,
        workDays,
        advanceMinutes,
        overdueReminderMinutes: overdueMinutes,
        soundEnabled,
      });
      setNotifsFeedback('Horários da jornada e lembretes locais salvos com sucesso.');
    } finally {
      setSavingNotifs(false);
    }
  };

  const handleCaptureGps = () => {
    onRefreshGps();
    if (position) {
      setWpLat(position.latitude.toFixed(6));
      setWpLng(position.longitude.toFixed(6));
    }
  };

  const resetWorkplaceForm = () => {
    setEditingId(null);
    setWpName('');
    setWpAddress('');
    setWpLat('');
    setWpLng('');
    setWpRadius('200');
    setWpAllowRemote(false);
    setWpActive(true);
  };

  const handleEditWorkplace = (wp: Workplace) => {
    setEditingId(wp.id);
    setWpName(wp.name);
    setWpAddress(wp.address);
    setWpLat(wp.latitude.toFixed(6));
    setWpLng(wp.longitude.toFixed(6));
    setWpRadius(String(wp.radiusMeters));
    setWpAllowRemote(wp.allowRemoteException);
    setWpActive(wp.active);
    setWpFeedback(null);
  };

  const handleWorkplaceSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const lat = Number(wpLat.replace(',', '.'));
    const lng = Number(wpLng.replace(',', '.'));
    const radius = Number(wpRadius);
    if (
      wpName.trim().length < 2 ||
      wpAddress.trim().length < 2 ||
      Number.isNaN(lat) ||
      Number.isNaN(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180 ||
      Number.isNaN(radius) ||
      radius < 25 ||
      radius > 5000
    ) {
      setWpFeedback('Verifique os campos: nome, endereço, coordenadas válidas e raio entre 25 m e 5000 m.');
      return;
    }

    setSavingWp(true);
    setWpFeedback(null);
    try {
      await onSaveWorkplace(
        {
          name: wpName.trim().slice(0, 100),
          address: wpAddress.trim().slice(0, 180),
          latitude: lat,
          longitude: lng,
          radiusMeters: Math.round(radius),
          allowRemoteException: wpAllowRemote,
          active: wpActive,
        },
        editingId ?? undefined
      );
      setWpFeedback(editingId ? 'Local atualizado com sucesso.' : 'Local autorizado cadastrado.');
      resetWorkplaceForm();
    } finally {
      setSavingWp(false);
    }
  };

  const getInviteUrl = (token: string) => {
    const base = typeof window !== 'undefined' ? window.location.origin : '';
    return `${base}/?convite=${encodeURIComponent(token)}`;
  };

  const handleCopyInviteLink = async (token: string) => {
    const url = getInviteUrl(token);
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(token);
      window.setTimeout(() => setCopiedId((prev) => (prev === token ? null : prev)), 2500);
    } catch {
      setInvFeedback(`Link gerado: ${url}`);
    }
  };

  const handleInviteSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const normalizedEmail = invEmail.trim().toLowerCase();
    if (normalizedEmail.length < 5 || !normalizedEmail.includes('@') || !invName.trim()) {
      setInvFeedback('Informe um e-mail Google válido e o nome completo do colaborador.');
      return;
    }

    const alreadyRegistered = employees.some(
      (emp) => emp.email.toLowerCase() === normalizedEmail
    );
    if (alreadyRegistered) {
      setInvFeedback('Este e-mail já possui cadastro ativo na equipe.');
      return;
    }

    setSavingInv(true);
    setInvFeedback(null);
    try {
      const token = await onCreateInvite({
        email: normalizedEmail.slice(0, 150),
        displayName: invName.trim().slice(0, 100),
        department: invDept.trim().slice(0, 80) || 'Operações',
        roleTitle: invRoleTitle.trim().slice(0, 80) || 'Colaborador',
        dailyTargetMinutes: invTarget,
        scheduledEntryTime: isValidHHMM(invEntryTime) ? invEntryTime : '09:00',
        scheduledExitTime: isValidHHMM(invExitTime)
          ? invExitTime
          : computeDefaultExitTime('09:00', invTarget),
      });
      setInvEmail('');
      setInvName('');
      setInvFeedback(`Convite criado! Envie o link para o colaborador ativar o cadastro.`);
      void handleCopyInviteLink(token);
    } finally {
      setSavingInv(false);
    }
  };

  const resetHolidayForm = () => {
    setEditingHolidayId(null);
    setHolDate('');
    setHolName('');
    setHolScope('national');
    setHolRecurring(false);
    setHolNotes('');
  };

  const handleEditHoliday = (h: Holiday) => {
    setEditingHolidayId(h.id);
    setHolDate(h.date);
    setHolName(h.name);
    setHolScope(h.scope);
    setHolRecurring(h.recurring);
    setHolNotes(h.notes);
    setHolidayFeedback(null);
  };

  const handleHolidaySubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(holDate) || holName.trim().length < 2) {
      setHolidayFeedback('Informe uma data válida e o nome do feriado (mín. 2 caracteres).');
      return;
    }

    setSavingHoliday(true);
    setHolidayFeedback(null);
    try {
      await onSaveHoliday(
        {
          date: holDate,
          name: holName.trim().slice(0, 100),
          scope: holScope,
          recurring: holRecurring,
          notes: holNotes.trim().slice(0, 200),
        },
        editingHolidayId ?? undefined
      );
      setHolidayFeedback(
        editingHolidayId
          ? 'Feriado atualizado com sucesso.'
          : 'Feriado cadastrado! O sistema não exigirá ponto nesta data.'
      );
      resetHolidayForm();
    } finally {
      setSavingHoliday(false);
    }
  };

  const handleImportBrazilHolidays = async () => {
    setImportingHolidays(true);
    setHolidayFeedback(null);
    try {
      const candidates = getBrazilianNationalHolidays(importYear);
      const count = await onImportNationalHolidays(candidates);
      if (count === 0) {
        setHolidayFeedback(`Todos os feriados nacionais de ${importYear} já estavam cadastrados.`);
      } else {
        setHolidayFeedback(
          `${count} ${count === 1 ? 'feriado nacional importado' : 'feriados nacionais importados'} para ${importYear}.`
        );
      }
    } finally {
      setImportingHolidays(false);
    }
  };

  const showProfileSection = !isAdmin || adminSubTab === 'profile';
  const showWorkplacesSection = isAdmin && adminSubTab === 'workplaces';
  const showTeamSection = isAdmin && adminSubTab === 'team';
  const showHolidaysSection = isAdmin && adminSubTab === 'holidays';

  return (
    <div className="space-y-6">
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl p-2 flex flex-wrap gap-1">
          {(
            [
              { id: 'profile', label: 'Perfil e Lembretes', icon: Bell },
              { id: 'workplaces', label: 'Locais e GPS', icon: MapPin },
              { id: 'team', label: 'Equipe e Convites', icon: Users },
              { id: 'holidays', label: `Feriados (${holidays.length})`, icon: CalendarOff },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            const active = adminSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setAdminSubTab(tab.id)}
                className={`min-h-[42px] px-3.5 py-2 rounded-lg text-xs font-semibold inline-flex items-center gap-2 transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {tab.label}
              </button>
            );
          })}
        </div>
      )}

      {/* Own Profile Section */}
      {showProfileSection && (
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Meu Perfil</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {profile.email} · {profile.role === 'admin' ? 'Administrador' : 'Colaborador'} · Meta diária{' '}
            {formatMinutesToHHMM(profile.dailyTargetMinutes)}
          </p>
        </div>

        <form onSubmit={handleProfileSubmit} className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="prof-name" className="block text-xs font-medium text-slate-700 mb-1">
              Nome completo
            </label>
            <input
              id="prof-name"
              type="text"
              required
              maxLength={100}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>
          <div>
            <label htmlFor="prof-dept" className="block text-xs font-medium text-slate-700 mb-1">
              Departamento
            </label>
            <input
              id="prof-dept"
              type="text"
              required
              maxLength={80}
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>
          <div>
            <label htmlFor="prof-title" className="block text-xs font-medium text-slate-700 mb-1">
              Cargo / Função
            </label>
            <input
              id="prof-title"
              type="text"
              required
              maxLength={80}
              value={roleTitle}
              onChange={(e) => setRoleTitle(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
            />
          </div>

          <div className="sm:col-span-3 flex flex-wrap items-center justify-between gap-3 pt-1">
            {profileSaved ? (
              <span className="text-xs text-emerald-700 font-medium inline-flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4" />
                Dados atualizados.
              </span>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={savingProfile}
              className="min-h-[44px] px-4 py-2 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium rounded-lg transition-colors"
            >
              {savingProfile ? 'Salvando...' : 'Salvar Perfil'}
            </button>
          </div>
        </form>
      </section>
      )}

      {/* Local Notifications & Scheduled Shift Section */}
      {showProfileSection && (
      <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <Bell className="w-4 h-4 text-blue-700" />
              Lembretes Locais e Horários da Jornada
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Receba avisos locais neste dispositivo para lembrar de registrar a entrada e a saída
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {browserPermission !== 'granted' && browserPermission !== 'unsupported' && (
              <button
                type="button"
                onClick={() => void onRequestNotificationPermission()}
                className="min-h-[40px] px-3.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5"
              >
                <BellRing className="w-3.5 h-3.5" />
                {browserPermission === 'denied'
                  ? 'Permissão bloqueada no navegador'
                  : 'Permitir notificações'}
              </button>
            )}
            <button
              type="button"
              onClick={() => void onTestNotification()}
              className="min-h-[40px] px-3.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Testar lembrete
            </button>
          </div>
        </div>

        <div className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-slate-600">
          <span>
            Status do navegador:{' '}
            <strong
              className={
                browserPermission === 'granted'
                  ? 'text-emerald-700 font-semibold'
                  : browserPermission === 'denied'
                    ? 'text-amber-700 font-semibold'
                    : 'text-slate-800 font-semibold'
              }
            >
              {browserPermission === 'granted'
                ? 'Notificações do sistema liberadas'
                : browserPermission === 'denied'
                  ? 'Bloqueado no navegador (alertas visuais no app ativos)'
                  : browserPermission === 'unsupported'
                    ? 'API de sistema indisponível (alertas visuais no app ativos)'
                    : 'Aguardando permissão do navegador'}
            </strong>
          </span>
          <span className="font-mono tabular-nums text-slate-500">
            Jornada {entryTime} – {exitTime}
          </span>
        </div>

        <form onSubmit={handleNotifsSubmit} className="space-y-4">
          <label className="inline-flex items-center gap-2.5 text-sm font-medium text-slate-800 cursor-pointer min-h-[36px]">
            <input
              type="checkbox"
              checked={notifEnabled}
              onChange={(e) => setNotifEnabled(e.target.checked)}
              className="w-4 h-4 accent-blue-700"
            />
            Ativar lembretes automáticos de entrada e saída neste dispositivo
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div>
              <label htmlFor="sched-entry" className="block text-xs font-medium text-slate-700 mb-1">
                Entrada programada
              </label>
              <input
                id="sched-entry"
                type="time"
                required
                value={entryTime}
                onChange={(e) => setEntryTime(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div>
              <label htmlFor="sched-exit" className="block text-xs font-medium text-slate-700 mb-1">
                Saída programada
              </label>
              <input
                id="sched-exit"
                type="time"
                required
                value={exitTime}
                onChange={(e) => setExitTime(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div>
              <label htmlFor="notif-advance" className="block text-xs font-medium text-slate-700 mb-1">
                Antecedência do aviso
              </label>
              <select
                id="notif-advance"
                value={advanceMinutes}
                onChange={(e) => setAdvanceMinutes(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              >
                <option value={0}>No horário exato</option>
                <option value={5}>5 minutos antes</option>
                <option value={10}>10 minutos antes</option>
                <option value={15}>15 minutos antes</option>
              </select>
            </div>

            <div>
              <label htmlFor="notif-overdue" className="block text-xs font-medium text-slate-700 mb-1">
                Reforço se esquecer
              </label>
              <select
                id="notif-overdue"
                value={overdueMinutes}
                onChange={(e) => setOverdueMinutes(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              >
                <option value={0}>Desativado</option>
                <option value={10}>10 min após o horário</option>
                <option value={15}>15 min após o horário</option>
                <option value={30}>30 min após o horário</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-slate-700">
              Dias da semana com lembrete ativo
            </span>
            <div className="grid grid-cols-7 gap-1.5 max-w-md">
              {WEEKDAY_OPTIONS.map((w) => {
                const selected = workDays.includes(w.day);
                return (
                  <button
                    key={w.day}
                    type="button"
                    aria-pressed={selected}
                    title={w.full}
                    onClick={() => toggleWorkDay(w.day)}
                    className={`min-h-[40px] px-1.5 py-1.5 text-xs font-medium rounded-lg border transition-colors ${
                      selected
                        ? 'bg-blue-700 border-blue-700 text-white'
                        : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {w.short}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer min-h-[32px]">
            <input
              type="checkbox"
              checked={soundEnabled}
              onChange={(e) => setSoundEnabled(e.target.checked)}
              className="w-4 h-4 accent-blue-700"
            />
            Emitir alerta sonoro discreto ao disparar o lembrete
          </label>

          {notifsFeedback && (
            <div className="text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
              {notifsFeedback}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingNotifs}
              className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors"
            >
              {savingNotifs ? 'Salvando...' : 'Salvar Horários e Lembretes'}
            </button>
          </div>
        </form>
      </section>
      )}

      {/* Employee Read-only Upcoming Holidays */}
      {!isAdmin && sortedHolidays.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <CalendarOff className="w-4 h-4 text-emerald-700" />
              Feriados e Dias Sem Ponto Obrigatório
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Datas cadastradas pela empresa em que o registro de ponto é dispensado
            </p>
          </div>
          <ul className="divide-y divide-slate-100">
            {sortedHolidays.map((h) => (
              <li key={h.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900">{h.name}</span>
                  <span className="text-slate-500 ml-2">
                    · {h.scope === 'national' ? 'Nacional' : 'Empresa'}
                    {h.recurring ? ' · Anual' : ''}
                  </span>
                </div>
                <span className="font-mono tabular-nums font-medium text-slate-700 shrink-0">
                  {formatDatePtBR(h.date)} ({formatWeekdayShortPtBR(h.date)})
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {/* Admin Only: Workplaces & Geofencing */}
      {showWorkplacesSection && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Locais Autorizados e Cercas Geográficas
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Configure as coordenadas e o raio em metros permitidos para registro de ponto
              </p>
            </div>
            <button
              type="button"
              onClick={handleCaptureGps}
              className="min-h-[44px] px-3.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
            >
              <Navigation className="w-3.5 h-3.5" />
              Capturar GPS Atual
            </button>
          </div>

          <form onSubmit={handleWorkplaceSubmit} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 border-t border-slate-100 pt-4">
            <div>
              <label htmlFor="wp-name" className="block text-xs font-medium text-slate-700 mb-1">
                Nome do local
              </label>
              <input
                id="wp-name"
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={wpName}
                onChange={(e) => setWpName(e.target.value)}
                placeholder="Ex.: Sede Paulista"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="wp-addr" className="block text-xs font-medium text-slate-700 mb-1">
                Endereço ou referência
              </label>
              <input
                id="wp-addr"
                type="text"
                required
                minLength={2}
                maxLength={180}
                value={wpAddress}
                onChange={(e) => setWpAddress(e.target.value)}
                placeholder="Av. Paulista, 1000 — Bela Vista"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div>
              <label htmlFor="wp-lat" className="block text-xs font-medium text-slate-700 mb-1">
                Latitude
              </label>
              <input
                id="wp-lat"
                type="text"
                required
                value={wpLat}
                onChange={(e) => setWpLat(e.target.value)}
                placeholder="-23.561414"
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div>
              <label htmlFor="wp-lng" className="block text-xs font-medium text-slate-700 mb-1">
                Longitude
              </label>
              <input
                id="wp-lng"
                type="text"
                required
                value={wpLng}
                onChange={(e) => setWpLng(e.target.value)}
                placeholder="-46.655881"
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div>
              <label htmlFor="wp-radius" className="block text-xs font-medium text-slate-700 mb-1">
                Raio permitido (metros)
              </label>
              <input
                id="wp-radius"
                type="number"
                min={25}
                max={5000}
                required
                value={wpRadius}
                onChange={(e) => setWpRadius(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap items-center gap-6 pt-1">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={wpActive}
                  onChange={(e) => setWpActive(e.target.checked)}
                  className="w-4 h-4 accent-blue-700"
                />
                Local ativo para marcação
              </label>

              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer min-h-[36px]">
                <input
                  type="checkbox"
                  checked={wpAllowRemote}
                  onChange={(e) => setWpAllowRemote(e.target.checked)}
                  className="w-4 h-4 accent-blue-700"
                />
                Permitir registro externo com alerta
              </label>
            </div>

            {wpFeedback && (
              <div className="sm:col-span-2 lg:col-span-3 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                {wpFeedback}
              </div>
            )}

            <div className="sm:col-span-2 lg:col-span-3 flex items-center justify-end gap-2">
              {editingId && (
                <button
                  type="button"
                  onClick={resetWorkplaceForm}
                  className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Cancelar edição
                </button>
              )}
              <button
                type="submit"
                disabled={savingWp}
                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 transition-colors"
              >
                <Plus className="w-4 h-4" />
                {savingWp
                  ? 'Salvando...'
                  : editingId
                    ? 'Atualizar Local'
                    : 'Adicionar Local'}
              </button>
            </div>
          </form>

          {/* Existing Workplaces List */}
          <div className="border-t border-slate-100 pt-4">
            {workplaces.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                Nenhum local cadastrado. Utilize Capturar GPS Atual para preencher rapidamente.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {workplaces.map((wp) => (
                  <li
                    key={wp.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-slate-500 shrink-0" />
                        <span className="text-sm font-semibold text-slate-900 truncate">
                          {wp.name}
                        </span>
                        <span className="text-xs text-slate-500">
                          · {wp.active ? 'Ativo' : 'Inativo'}
                          {wp.allowRemoteException ? ' · Aceita externo' : ' · Cerca estrita'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 pl-6 truncate">
                        {wp.address} ·{' '}
                        <span className="font-mono tabular-nums">
                          {formatCoordinates(wp.latitude, wp.longitude)}
                        </span>{' '}
                        · Raio {wp.radiusMeters} m
                      </p>
                    </div>

                    <div className="flex items-center gap-2 pl-6 sm:pl-0 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleEditWorkplace(wp)}
                        className="min-h-[36px] px-3 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteWorkplace(wp.id)}
                        className="min-h-[36px] px-2.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Excluir
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}

      {/* Admin Only: Pre-Registered Invites & Registration Links */}
      {showTeamSection && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-blue-700" />
              Convites e Pré-Cadastro de Funcionários
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Apenas e-mails pré-cadastrados pelo administrador conseguem criar conta e registrar ponto
            </p>
          </div>

          <form
            onSubmit={handleInviteSubmit}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5 border-t border-slate-100 pt-4"
          >
            <div className="lg:col-span-2">
              <label htmlFor="inv-email" className="block text-xs font-medium text-slate-700 mb-1">
                E-mail Google do colaborador
              </label>
              <input
                id="inv-email"
                type="email"
                required
                maxLength={150}
                value={invEmail}
                onChange={(e) => setInvEmail(e.target.value)}
                placeholder="colaborador@empresa.com"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div>
              <label htmlFor="inv-name" className="block text-xs font-medium text-slate-700 mb-1">
                Nome completo
              </label>
              <input
                id="inv-name"
                type="text"
                required
                maxLength={100}
                value={invName}
                onChange={(e) => setInvName(e.target.value)}
                placeholder="Maria Silva"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div>
              <label htmlFor="inv-dept" className="block text-xs font-medium text-slate-700 mb-1">
                Departamento
              </label>
              <input
                id="inv-dept"
                type="text"
                required
                maxLength={80}
                value={invDept}
                onChange={(e) => setInvDept(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div>
              <label htmlFor="inv-target" className="block text-xs font-medium text-slate-700 mb-1">
                Jornada diária
              </label>
              <select
                id="inv-target"
                value={invTarget}
                onChange={(e) => {
                  const target = Number(e.target.value);
                  setInvTarget(target);
                  setInvExitTime(computeDefaultExitTime(invEntryTime, target));
                }}
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg font-mono"
              >
                <option value={240}>04:00 / dia</option>
                <option value={360}>06:00 / dia</option>
                <option value={440}>07:20 / dia</option>
                <option value={480}>08:00 / dia</option>
                <option value={528}>08:48 / dia</option>
              </select>
            </div>

            <div>
              <label htmlFor="inv-role" className="block text-xs font-medium text-slate-700 mb-1">
                Cargo / Função
              </label>
              <input
                id="inv-role"
                type="text"
                required
                maxLength={80}
                value={invRoleTitle}
                onChange={(e) => setInvRoleTitle(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div>
              <label htmlFor="inv-entry" className="block text-xs font-medium text-slate-700 mb-1">
                Entrada prevista
              </label>
              <input
                id="inv-entry"
                type="time"
                required
                value={invEntryTime}
                onChange={(e) => {
                  const val = e.target.value;
                  setInvEntryTime(val);
                  if (isValidHHMM(val)) {
                    setInvExitTime(computeDefaultExitTime(val, invTarget));
                  }
                }}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div>
              <label htmlFor="inv-exit" className="block text-xs font-medium text-slate-700 mb-1">
                Saída prevista
              </label>
              <input
                id="inv-exit"
                type="time"
                required
                value={invExitTime}
                onChange={(e) => setInvExitTime(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-2 flex items-end justify-end">
              <button
                type="submit"
                disabled={savingInv}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Link2 className="w-4 h-4" />
                {savingInv ? 'Gerando convite...' : 'Gerar Link de Convite'}
              </button>
            </div>
          </form>

          {invFeedback && (
            <div className="text-xs font-medium text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              {invFeedback}
            </div>
          )}

          <div className="border-t border-slate-100 pt-4">
            {invites.length === 0 ? (
              <p className="text-xs text-slate-500 py-4 text-center">
                Nenhum convite emitido. Cadastre um e-mail acima para gerar um link de registro exclusivo.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {invites.map((inv) => {
                  const isCopied = copiedId === inv.token;
                  return (
                    <li
                      key={inv.id}
                      className="py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2 text-sm">
                          <span className="font-semibold text-slate-900">{inv.displayName}</span>
                          <span className="text-xs text-slate-500">· {inv.email}</span>
                        </div>
                        <p className="text-xs text-slate-500">
                          {inv.department} · {inv.roleTitle} · Meta{' '}
                          <span className="font-mono tabular-nums">
                            {formatMinutesToHHMM(inv.dailyTargetMinutes)}
                          </span>{' '}
                          ·{' '}
                          <strong
                            className={
                              inv.status === 'accepted'
                                ? 'text-emerald-700 font-medium'
                                : inv.status === 'revoked'
                                  ? 'text-red-700 font-medium'
                                  : 'text-blue-700 font-medium'
                            }
                          >
                            {inv.status === 'accepted'
                              ? 'Cadastro ativado'
                              : inv.status === 'revoked'
                                ? 'Convite revogado'
                                : 'Aguardando registro'}
                          </strong>
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {inv.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => void handleCopyInviteLink(inv.token)}
                            className="min-h-[36px] px-3 text-xs font-medium text-blue-800 bg-blue-50 hover:bg-blue-100 rounded-md inline-flex items-center gap-1.5"
                          >
                            {isCopied ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                Link copiado
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                Copiar link
                              </>
                            )}
                          </button>
                        )}
                        {inv.status === 'pending' && (
                          <button
                            type="button"
                            onClick={() => void onUpdateInviteStatus(inv.id, 'revoked')}
                            className="min-h-[36px] px-2.5 text-xs font-medium text-amber-700 hover:bg-amber-50 rounded-md inline-flex items-center gap-1"
                          >
                            <Ban className="w-3.5 h-3.5" />
                            Revogar
                          </button>
                        )}
                        {inv.status === 'revoked' && (
                          <button
                            type="button"
                            onClick={() => void onUpdateInviteStatus(inv.id, 'pending')}
                            className="min-h-[36px] px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-md inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Reativar
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => void onDeleteInvite(inv.id)}
                          className="min-h-[36px] px-2.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Excluir
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
      )}

      {/* Admin Only: Team Daily Targets */}
      {showTeamSection && employees.length > 0 && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-600" />
            <h2 className="text-base font-semibold text-slate-900">
              Equipe e Jornadas Diárias
            </h2>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="py-2.5 px-3">Colaborador</th>
                  <th className="py-2.5 px-3">Departamento / Cargo</th>
                  <th className="py-2.5 px-3">Perfil</th>
                  <th className="py-2.5 px-3">Horário (Ent. / Saída)</th>
                  <th className="py-2.5 px-3 text-right">Meta Diária</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {employees.map((emp) => {
                  const empEntry = emp.scheduledEntryTime && isValidHHMM(emp.scheduledEntryTime)
                    ? emp.scheduledEntryTime
                    : '09:00';
                  const empExit = emp.scheduledExitTime && isValidHHMM(emp.scheduledExitTime)
                    ? emp.scheduledExitTime
                    : computeDefaultExitTime(empEntry, emp.dailyTargetMinutes);
                  return (
                    <tr key={emp.uid}>
                      <td className="py-3 px-3">
                        <p className="font-medium text-slate-900">{emp.displayName}</p>
                        <p className="text-xs text-slate-500">{emp.email}</p>
                      </td>
                      <td className="py-3 px-3 text-slate-700">
                        {emp.department} · {emp.roleTitle}
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-600">
                        {emp.role === 'admin' ? 'Administrador' : 'Colaborador'}
                      </td>
                      <td className="py-3 px-3">
                        <div className="inline-flex items-center gap-1.5">
                          <input
                            type="time"
                            aria-label={`Entrada programada de ${emp.displayName}`}
                            value={empEntry}
                            onChange={(e) => {
                              const nextEntry = e.target.value;
                              if (isValidHHMM(nextEntry)) {
                                void onUpdateEmployeeTarget(
                                  emp.uid,
                                  emp.dailyTargetMinutes,
                                  emp.department,
                                  emp.roleTitle,
                                  nextEntry,
                                  empExit
                                );
                              }
                            }}
                            className="min-h-[34px] px-2 py-1 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md"
                          />
                          <span className="text-slate-400">–</span>
                          <input
                            type="time"
                            aria-label={`Saída programada de ${emp.displayName}`}
                            value={empExit}
                            onChange={(e) => {
                              const nextExit = e.target.value;
                              if (isValidHHMM(nextExit)) {
                                void onUpdateEmployeeTarget(
                                  emp.uid,
                                  emp.dailyTargetMinutes,
                                  emp.department,
                                  emp.roleTitle,
                                  empEntry,
                                  nextExit
                                );
                              }
                            }}
                            className="min-h-[34px] px-2 py-1 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md"
                          />
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <select
                          aria-label={`Meta diária de ${emp.displayName}`}
                          value={emp.dailyTargetMinutes}
                          onChange={(e) =>
                            onUpdateEmployeeTarget(
                              emp.uid,
                              Number(e.target.value),
                              emp.department,
                              emp.roleTitle,
                              empEntry,
                              empExit
                            )
                          }
                          className="min-h-[36px] px-2.5 py-1 text-xs font-mono bg-slate-50 border border-slate-200 rounded-md"
                        >
                          <option value={240}>04:00 / dia</option>
                          <option value={360}>06:00 / dia</option>
                          <option value={440}>07:20 / dia</option>
                          <option value={480}>08:00 / dia</option>
                          <option value={528}>08:48 / dia</option>
                        </select>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Admin Only: Holidays Management Tab */}
      {showHolidaysSection && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                <CalendarOff className="w-4 h-4 text-blue-700" />
                Cadastro de Feriados e Recessos
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Dias cadastrados zeram a jornada prevista nos relatórios, pausam lembretes locais e dispensam o registro obrigatório de ponto
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <select
                aria-label="Ano para importação de feriados nacionais"
                value={importYear}
                onChange={(e) => setImportYear(Number(e.target.value))}
                className="min-h-[40px] px-2.5 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg"
              >
                {[new Date().getFullYear() - 1, new Date().getFullYear(), new Date().getFullYear() + 1].map(
                  (y) => (
                    <option key={y} value={y}>
                      {y}
                    </option>
                  )
                )}
              </select>
              <button
                type="button"
                disabled={importingHolidays}
                onClick={() => void handleImportBrazilHolidays()}
                className="min-h-[40px] px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                {importingHolidays ? 'Importando...' : 'Importar Feriados Nacionais'}
              </button>
            </div>
          </div>

          <form
            onSubmit={handleHolidaySubmit}
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 border-t border-slate-100 pt-4"
          >
            <div>
              <label htmlFor="hol-date" className="block text-xs font-medium text-slate-700 mb-1">
                Data do feriado
              </label>
              <input
                id="hol-date"
                type="date"
                required
                value={holDate}
                onChange={(e) => setHolDate(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="hol-name" className="block text-xs font-medium text-slate-700 mb-1">
                Nome do feriado ou recesso
              </label>
              <input
                id="hol-name"
                type="text"
                required
                minLength={2}
                maxLength={100}
                value={holName}
                onChange={(e) => setHolName(e.target.value)}
                placeholder="Ex.: Dia do Trabalho ou Recesso Corporativo"
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div>
              <label htmlFor="hol-scope" className="block text-xs font-medium text-slate-700 mb-1">
                Tipo / Abrangência
              </label>
              <select
                id="hol-scope"
                value={holScope}
                onChange={(e) => setHolScope(e.target.value as HolidayScope)}
                className="w-full min-h-[44px] px-3 py-2 text-sm bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              >
                <option value="national">Feriado Nacional</option>
                <option value="company">Feriado / Recesso da Empresa</option>
              </select>
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="hol-notes" className="block text-xs font-medium text-slate-700 mb-1">
                Observação opcional
              </label>
              <input
                id="hol-notes"
                type="text"
                maxLength={200}
                value={holNotes}
                onChange={(e) => setHolNotes(e.target.value)}
                placeholder="Ex.: Ponto facultativo, emenda de feriado, decreto municipal..."
                className="w-full min-h-[44px] px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>

            <div className="flex items-end">
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer min-h-[44px]">
                <input
                  type="checkbox"
                  checked={holRecurring}
                  onChange={(e) => setHolRecurring(e.target.checked)}
                  className="w-4 h-4 accent-blue-700"
                />
                Repetir todo ano (dia/mês fixo)
              </label>
            </div>

            {holidayFeedback && (
              <div className="sm:col-span-2 lg:col-span-4 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2">
                {holidayFeedback}
              </div>
            )}

            <div className="sm:col-span-2 lg:col-span-4 flex items-center justify-end gap-2">
              {editingHolidayId && (
                <button
                  type="button"
                  onClick={resetHolidayForm}
                  className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                >
                  Cancelar edição
                </button>
              )}
              <button
                type="submit"
                disabled={savingHoliday}
                className="min-h-[44px] px-4 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors"
              >
                <CalendarPlus className="w-4 h-4" />
                {savingHoliday
                  ? 'Salvando...'
                  : editingHolidayId
                    ? 'Atualizar Feriado'
                    : 'Cadastrar Feriado'}
              </button>
            </div>
          </form>

          <div className="border-t border-slate-100 pt-4">
            {sortedHolidays.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Nenhum feriado cadastrado. Cadastre manualmente acima ou clique em Importar Feriados Nacionais.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {sortedHolidays.map((h) => (
                  <li
                    key={h.id}
                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-mono tabular-nums font-semibold text-slate-900">
                          {formatDatePtBR(h.date)}
                        </span>
                        <span className="text-xs text-slate-500">
                          ({formatWeekdayShortPtBR(h.date)})
                        </span>
                        <span className="font-semibold text-slate-900">{h.name}</span>
                      </div>
                      <p className="text-xs text-slate-500">
                        {h.scope === 'national' ? 'Feriado Nacional' : 'Feriado / Recesso da Empresa'}
                        {h.recurring ? ' · Recorrência anual' : ' · Data específica'}
                        {h.notes ? ` · ${h.notes}` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleEditHoliday(h)}
                        className="min-h-[36px] px-3 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        onClick={() => void onDeleteHoliday(h.id)}
                        className="min-h-[36px] px-2.5 text-xs font-medium text-red-700 hover:bg-red-50 rounded-md inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Excluir
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
