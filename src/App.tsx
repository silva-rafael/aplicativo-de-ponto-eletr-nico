import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import {
  BarChart3,
  Bell,
  CalendarClock,
  Clock,
  CloudUpload,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  RefreshCw,
  Settings,
  ShieldCheck,
  Smartphone,
  UserCheck,
  WifiOff,
  X,
} from 'lucide-react';
import {
  BOOTSTRAP_ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  handleFirestoreError,
  onAuthStateChanged,
  signInWithGoogle,
  signOutUser,
} from './firebase';
import type {
  ActiveReminderAlert,
  EmployeeInvite,
  GeoPosition,
  Holiday,
  HolidayScope,
  InviteStatus,
  LocalNotificationPrefs,
  PendingPunch,
  PunchType,
  TimeEntry,
  TimeReport,
  UserProfile,
  Workplace,
} from './types';
import { evaluateGeofence } from './utils/geo';
import {
  type BrowserNotificationPermission,
  DEFAULT_WORK_DAYS,
  buildDefaultNotificationPrefs,
  clearFiredRemindersForToday,
  computeDefaultExitTime,
  dispatchBrowserNotification,
  evaluateDueReminder,
  getBrowserNotificationPermission,
  isValidHHMM,
  loadNotificationPrefs,
  playReminderChime,
  requestBrowserNotificationPermission,
  saveNotificationPrefs,
} from './utils/notifications';
import {
  cacheEntries,
  cacheHolidays,
  cacheProfile,
  cacheWorkplaces,
  getCachedEntries,
  getCachedHolidays,
  getCachedProfile,
  getCachedWorkplaces,
  getPendingPunches,
  removePendingPunch,
  savePendingPunch,
  updatePendingPunchStatus,
} from './utils/offlineDb';
import { PUNCH_LABELS, getEntryTimeMs, getLocalDateString } from './utils/time';
import { ClockInView } from './components/ClockInView';
import { HistoryView } from './components/HistoryView';
import { ReportsView } from './components/ReportsView';
import { ManagementView } from './components/ManagementView';

function isNetworkOrOfflineError(error: unknown): boolean {
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true;
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; message?: string };
  const code = String(err.code || '').toLowerCase();
  const msg = String(err.message || '').toLowerCase();
  return (
    code === 'unavailable' ||
    msg.includes('offline') ||
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('client is offline')
  );
}

function extractInviteToken(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  try {
    if (trimmed.includes('convite=')) {
      const url = new URL(
        trimmed.startsWith('http')
          ? trimmed
          : `https://cronoponto.local/${trimmed.replace(/^\/+/, '')}`
      );
      const token = url.searchParams.get('convite');
      if (token) return token.trim();
    }
  } catch {
    // fallback to raw token
  }
  return trimmed;
}

function generateInviteToken(): string {
  if (typeof window !== 'undefined' && window.crypto?.getRandomValues) {
    const bytes = new Uint8Array(12);
    window.crypto.getRandomValues(bytes);
    const hex = Array.from(bytes)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `inv_${hex}`;
  }
  return `inv_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

type ActiveTab = 'clock' | 'history' | 'reports' | 'manage';
type LoginPortalMode = 'employee' | 'admin';

export default function App() {
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);

  const [inviteToken, setInviteToken] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    return new URLSearchParams(window.location.search).get('convite')?.trim() ?? '';
  });
  const [loginMode, setLoginMode] = useState<LoginPortalMode>('employee');
  const [accessDeniedReason, setAccessDeniedReason] = useState<string | null>(null);
  const [manualInviteInput, setManualInviteInput] = useState('');
  const [isRetryingInvite, setIsRetryingInvite] = useState(false);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [employees, setEmployees] = useState<UserProfile[]>([]);
  const [invites, setInvites] = useState<EmployeeInvite[]>([]);
  const [workplaces, setWorkplaces] = useState<Workplace[]>([]);
  const [holidays, setHolidays] = useState<Holiday[]>([]);
  const [entries, setEntries] = useState<TimeEntry[]>([]);
  const [savedReports, setSavedReports] = useState<TimeReport[]>([]);
  const [dataLoading, setDataLoading] = useState(false);

  const [activeTab, setActiveTab] = useState<ActiveTab>('clock');
  const [selectedWorkplaceId, setSelectedWorkplaceId] = useState('');

  // Geolocation state
  const [position, setPosition] = useState<GeoPosition | null>(null);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState(false);

  // Offline / IndexedDB queue state
  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingPunches, setPendingPunches] = useState<PendingPunch[]>([]);
  const [isSyncingQueue, setIsSyncingQueue] = useState(false);
  const syncLockRef = useRef(false);

  // Punch submission feedback
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);

  // Local notification state
  const [notifPrefs, setNotifPrefs] = useState<LocalNotificationPrefs>(() =>
    buildDefaultNotificationPrefs(null)
  );
  const [browserPermission, setBrowserPermission] = useState<BrowserNotificationPermission>(() =>
    getBrowserNotificationPermission()
  );
  const [activeReminder, setActiveReminder] = useState<ActiveReminderAlert | null>(null);

  // Live preview clock for signed-out screen
  const [previewTime, setPreviewTime] = useState(() => new Date());
  useEffect(() => {
    if (authUser) return;
    const id = window.setInterval(() => setPreviewTime(new Date()), 1000);
    return () => window.clearInterval(id);
  }, [authUser]);

  const acceptPendingInviteAndCreateProfile = useCallback(
    async (user: User, tokenOverride?: string): Promise<boolean> => {
      const userEmailLower = (user.email || '').trim().toLowerCase();
      if (!userEmailLower || !user.emailVerified) {
        setAccessDeniedReason(
          'Sua conta Google não possui um e-mail verificado válido para ativar o convite.'
        );
        return false;
      }

      const targetToken = extractInviteToken(tokenOverride ?? inviteToken);
      let matchedInvite: EmployeeInvite | null = null;
      let tokenMismatchReason: string | null = null;

      if (targetToken && /^[a-zA-Z0-9_-]+$/.test(targetToken)) {
        try {
          const invSnap = await getDoc(doc(db, 'invites', targetToken));
          if (invSnap.exists()) {
            const invData = {
              id: invSnap.id,
              ...(invSnap.data() as Omit<EmployeeInvite, 'id'>),
            };
            if (invData.email.toLowerCase() !== userEmailLower) {
              tokenMismatchReason = `Este link de convite foi emitido para ${invData.email}, mas você entrou com ${userEmailLower}.`;
            } else if (invData.status === 'revoked') {
              tokenMismatchReason = 'Este convite foi revogado pelo administrador.';
            } else if (invData.status === 'pending') {
              matchedInvite = invData;
            }
          } else {
            tokenMismatchReason = 'O código de convite informado não foi encontrado ou já expirou.';
          }
        } catch {
          // If getDoc was denied because the invite email differs from user's email
          tokenMismatchReason = `Este convite pertence a outro endereço de e-mail ou não está mais ativo para ${userEmailLower}.`;
        }
      }

      if (!matchedInvite) {
        try {
          const emailInvitesQuery = query(
            collection(db, 'invites'),
            where('email', '==', userEmailLower)
          );
          const snap = await getDocs(emailInvitesQuery);
          const pending = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<EmployeeInvite, 'id'>) }))
            .find((i) => i.status === 'pending');
          if (pending) {
            matchedInvite = pending;
          }
        } catch {
          // ignore query failure if offline
        }
      }

      if (!matchedInvite) {
        setAccessDeniedReason(
          tokenMismatchReason ??
            `O e-mail ${userEmailLower} não possui um convite de pré-cadastro ativo emitido pelo administrador.`
        );
        return false;
      }

      const batch = writeBatch(db);
      const inviteRef = doc(db, 'invites', matchedInvite.token);
      const profileRef = doc(db, 'users', user.uid);

      batch.update(inviteRef, {
        status: 'accepted',
        acceptedByUid: user.uid,
        updatedAt: serverTimestamp(),
      });

      const entrySched =
        matchedInvite.scheduledEntryTime && isValidHHMM(matchedInvite.scheduledEntryTime)
          ? matchedInvite.scheduledEntryTime
          : '09:00';
      const exitSched =
        matchedInvite.scheduledExitTime && isValidHHMM(matchedInvite.scheduledExitTime)
          ? matchedInvite.scheduledExitTime
          : computeDefaultExitTime(entrySched, matchedInvite.dailyTargetMinutes);

      batch.set(profileRef, {
        uid: user.uid,
        displayName: (matchedInvite.displayName || user.displayName || 'Colaborador').slice(0, 100),
        email: userEmailLower.slice(0, 150),
        department: matchedInvite.department.slice(0, 80),
        roleTitle: matchedInvite.roleTitle.slice(0, 80),
        role: 'employee',
        dailyTargetMinutes: matchedInvite.dailyTargetMinutes,
        inviteId: matchedInvite.token,
        scheduledEntryTime: entrySched,
        scheduledExitTime: exitSched,
        workDays: [...DEFAULT_WORK_DAYS],
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();

      if (typeof window !== 'undefined' && window.location.search.includes('convite=')) {
        window.history.replaceState({}, '', window.location.pathname);
      }
      setInviteToken('');

      const createdSnap = await getDoc(profileRef);
      if (createdSnap.exists()) {
        const loaded = createdSnap.data() as UserProfile;
        setProfile(loaded);
        void cacheProfile(loaded);
      }
      setAccessDeniedReason(null);
      return true;
    },
    [inviteToken]
  );

  // 1. Auth Listener & Profile Bootstrap
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setAuthUser(user);
      setAuthReady(true);
      setAuthError(null);
      setAccessDeniedReason(null);

      if (!user) {
        setProfile(null);
        setEmployees([]);
        setInvites([]);
        setWorkplaces([]);
        setHolidays([]);
        setEntries([]);
        setSavedReports([]);
        return;
      }

      setDataLoading(true);

      // Immediately hydrate cached IndexedDB data so offline cold-starts work seamlessly
      const [cachedProf, cachedWps, cachedHols, cachedEnts, localPending] = await Promise.all([
        getCachedProfile(user.uid),
        getCachedWorkplaces(),
        getCachedHolidays(),
        getCachedEntries(user.uid),
        getPendingPunches(user.uid),
      ]);
      if (cachedProf) setProfile(cachedProf);
      if (cachedWps.length > 0) setWorkplaces(cachedWps);
      if (cachedHols.length > 0) setHolidays(cachedHols);
      if (cachedEnts.length > 0) setEntries(cachedEnts);
      setPendingPunches(localPending);

      const profileRef = doc(db, 'users', user.uid);
      try {
        const snap = await getDoc(profileRef);
        const isBootstrapAdmin =
          user.email === BOOTSTRAP_ADMIN_EMAIL && user.emailVerified;

        if (!snap.exists()) {
          if (isBootstrapAdmin) {
            const newProfile = {
              uid: user.uid,
              displayName: (user.displayName || user.email?.split('@')[0] || 'Administrador').slice(0, 100),
              email: (user.email || '').slice(0, 150),
              department: 'Diretoria',
              roleTitle: 'Gestor de Ponto',
              role: 'admin' as const,
              dailyTargetMinutes: 480,
              inviteId: '',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            await setDoc(profileRef, newProfile);
            const createdSnap = await getDoc(profileRef);
            if (createdSnap.exists()) {
              const loaded = createdSnap.data() as UserProfile;
              setProfile(loaded);
              void cacheProfile(loaded);
            }
          } else {
            await acceptPendingInviteAndCreateProfile(user);
          }
        } else {
          const existing = snap.data() as UserProfile;
          if (isBootstrapAdmin && existing.role !== 'admin') {
            await updateDoc(profileRef, {
              role: 'admin',
              updatedAt: serverTimestamp(),
            });
            const updated = { ...existing, role: 'admin' as const };
            setProfile(updated);
            void cacheProfile(updated);
          } else {
            setProfile(existing);
            void cacheProfile(existing);
          }
        }
      } catch (error) {
        if (isNetworkOrOfflineError(error)) {
          if (!cachedProf) {
            const isBootstrapAdmin =
              user.email === BOOTSTRAP_ADMIN_EMAIL && user.emailVerified;
            if (isBootstrapAdmin) {
              const fallbackProf: UserProfile = {
                uid: user.uid,
                displayName: (user.displayName || user.email?.split('@')[0] || 'Administrador').slice(0, 100),
                email: (user.email || '').slice(0, 150),
                department: 'Diretoria',
                roleTitle: 'Gestor de Ponto',
                role: 'admin',
                dailyTargetMinutes: 480,
              };
              setProfile(fallbackProf);
              void cacheProfile(fallbackProf);
            } else {
              setAccessDeniedReason(
                'Sem conexão à internet para validar seu convite de primeiro acesso. Conecte-se para ativar seu cadastro.'
              );
            }
          }
        } else {
          handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
        }
      } finally {
        setDataLoading(false);
      }
    });

    return () => unsubscribe();
  }, [acceptPendingInviteAndCreateProfile]);

  // 2. Real-time Firestore Subscriptions (only after auth & profile ready)
  useEffect(() => {
    if (!authReady || !authUser || !profile) return;

    const isBootstrapAdmin =
      authUser.email === BOOTSTRAP_ADMIN_EMAIL && authUser.emailVerified;

    // Users subscription
    const usersQuery = isBootstrapAdmin
      ? collection(db, 'users')
      : query(collection(db, 'users'), where('uid', '==', authUser.uid));

    const unsubUsers = onSnapshot(
      usersQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => d.data() as UserProfile);
        list.sort((a, b) => a.displayName.localeCompare(b.displayName));
        setEmployees(list);
        const own = list.find((u) => u.uid === authUser.uid);
        if (own) {
          setProfile(own);
          void cacheProfile(own);
        }
      },
      (error) => {
        if (!isNetworkOrOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, 'users');
        }
      }
    );

    // Workplaces subscription
    const workplacesQuery = isBootstrapAdmin
      ? collection(db, 'workplaces')
      : query(collection(db, 'workplaces'), where('active', '==', true));

    const unsubWorkplaces = onSnapshot(
      workplacesQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Workplace, 'id'>),
        }));
        list.sort((a, b) => a.name.localeCompare(b.name));
        setWorkplaces(list);
        void cacheWorkplaces(list);
      },
      (error) => {
        if (!isNetworkOrOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, 'workplaces');
        }
      }
    );

    // TimeEntries subscription
    const entriesQuery = isBootstrapAdmin
      ? collection(db, 'timeEntries')
      : query(collection(db, 'timeEntries'), where('userId', '==', authUser.uid));

    const unsubEntries = onSnapshot(
      entriesQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TimeEntry, 'id'>),
          syncStatus: 'synced' as const,
        }));
        list.sort((a, b) => getEntryTimeMs(a) - getEntryTimeMs(b));
        setEntries(list);
        void cacheEntries(list);
      },
      (error) => {
        if (!isNetworkOrOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, 'timeEntries');
        }
      }
    );

    // Reports subscription
    const reportsQuery = isBootstrapAdmin
      ? collection(db, 'reports')
      : query(collection(db, 'reports'), where('userId', '==', authUser.uid));

    const unsubReports = onSnapshot(
      reportsQuery,
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<TimeReport, 'id'>),
        }));
        list.sort((a, b) => b.periodStart.localeCompare(a.periodStart));
        setSavedReports(list);
      },
      (error) => {
        if (!isNetworkOrOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, 'reports');
        }
      }
    );

    // Invites subscription (Admin only)
    const unsubInvites = isBootstrapAdmin
      ? onSnapshot(
          collection(db, 'invites'),
          (snapshot) => {
            const list = snapshot.docs.map((d) => ({
              id: d.id,
              ...(d.data() as Omit<EmployeeInvite, 'id'>),
            }));
            list.sort((a, b) => a.displayName.localeCompare(b.displayName));
            setInvites(list);
          },
          (error) => {
            if (!isNetworkOrOfflineError(error)) {
              handleFirestoreError(error, OperationType.LIST, 'invites');
            }
          }
        )
      : () => {};

    // Holidays subscription (visible to all verified employees/admins)
    const unsubHolidays = onSnapshot(
      collection(db, 'holidays'),
      (snapshot) => {
        const list = snapshot.docs.map((d) => ({
          id: d.id,
          ...(d.data() as Omit<Holiday, 'id'>),
        }));
        list.sort((a, b) => a.date.localeCompare(b.date));
        setHolidays(list);
        void cacheHolidays(list);
      },
      (error) => {
        if (!isNetworkOrOfflineError(error)) {
          handleFirestoreError(error, OperationType.LIST, 'holidays');
        }
      }
    );

    return () => {
      unsubUsers();
      unsubWorkplaces();
      unsubEntries();
      unsubReports();
      unsubInvites();
      unsubHolidays();
    };
  }, [authReady, authUser, profile?.uid]);

  // 3. Browser Geolocation Tracking
  const requestGpsFix = useCallback(() => {
    if (!('geolocation' in navigator)) {
      setGeoError('Seu navegador não oferece suporte à API de geolocalização.');
      return;
    }
    setIsLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPosition({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy,
          capturedAt: pos.timestamp || Date.now(),
        });
        setGeoError(null);
        setIsLocating(false);
      },
      (err) => {
        setIsLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoError(
            'Permissão de localização negada. Ative o acesso ao GPS nas configurações do navegador.'
          );
        } else if (err.code === err.POSITION_UNAVAILABLE) {
          setGeoError('Posição GPS indisponível no momento. Verifique o sinal do dispositivo.');
        } else {
          setGeoError('Tempo limite esgotado ao buscar coordenadas GPS. Tente atualizar.');
        }
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 10000,
      }
    );
  }, []);

  useEffect(() => {
    if (!authUser) return;
    requestGpsFix();

    if (!('geolocation' in navigator)) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setPosition({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracyMeters: pos.coords.accuracy,
          capturedAt: pos.timestamp || Date.now(),
        });
        setGeoError(null);
      },
      () => {
        // Handled cleanly by initial requestGpsFix or manual refresh
      },
      {
        enableHighAccuracy: true,
        maximumAge: 15000,
        timeout: 20000,
      }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  }, [authUser, requestGpsFix]);

  // 4. Online/Offline Listeners & IndexedDB Sync Engine
  const syncPendingPunches = useCallback(async () => {
    if (!authUser || syncLockRef.current) return;
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;

    const queue = await getPendingPunches(authUser.uid);
    if (queue.length === 0) return;

    syncLockRef.current = true;
    setIsSyncingQueue(true);
    let syncedCount = 0;

    try {
      for (const item of queue) {
        await updatePendingPunchStatus(item.localId, 'syncing');
        try {
          await addDoc(collection(db, 'timeEntries'), {
            userId: item.userId,
            userName: item.userName,
            userEmail: item.userEmail,
            date: item.date,
            type: item.type,
            timestamp: serverTimestamp(),
            clientTimeIso: item.clientTimeIso,
            latitude: item.latitude,
            longitude: item.longitude,
            accuracyMeters: item.accuracyMeters,
            workplaceId: item.workplaceId,
            workplaceName: item.workplaceName,
            distanceMeters: item.distanceMeters,
            geoVerified: item.geoVerified,
            notes: item.notes,
            offlineRecorded: true,
            createdAt: serverTimestamp(),
          });
          await removePendingPunch(item.localId);
          syncedCount += 1;
        } catch (err) {
          if (isNetworkOrOfflineError(err)) {
            await updatePendingPunchStatus(item.localId, 'pending');
            break;
          }
          const msg = err instanceof Error ? err.message : 'Erro de validação ao sincronizar.';
          await updatePendingPunchStatus(item.localId, 'failed', msg);
        }
      }

      const remaining = await getPendingPunches(authUser.uid);
      setPendingPunches(remaining);
      if (syncedCount > 0) {
        setFeedback({
          kind: 'success',
          message: `${syncedCount} ${syncedCount === 1 ? 'marcação sincronizada' : 'marcações sincronizadas'} com o Firestore.`,
        });
      }
    } finally {
      syncLockRef.current = false;
      setIsSyncingQueue(false);
    }
  }, [authUser]);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      void syncPendingPunches();
    };
    const handleOffline = () => {
      setIsOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncPendingPunches]);

  useEffect(() => {
    if (authReady && authUser && profile && isOnline && pendingPunches.length > 0) {
      void syncPendingPunches();
    }
  }, [authReady, authUser, isOnline, pendingPunches.length, profile, syncPendingPunches]);

  const evaluation = useMemo(
    () => evaluateGeofence(position, workplaces, selectedWorkplaceId || undefined),
    [position, workplaces, selectedWorkplaceId]
  );

  const mergedEntries = useMemo(() => {
    const pendingAsEntries: TimeEntry[] = pendingPunches.map((p) => ({
      id: p.localId,
      userId: p.userId,
      userName: p.userName,
      userEmail: p.userEmail,
      date: p.date,
      type: p.type,
      timestamp: null,
      clientTimeIso: p.clientTimeIso,
      latitude: p.latitude,
      longitude: p.longitude,
      accuracyMeters: p.accuracyMeters,
      workplaceId: p.workplaceId,
      workplaceName: p.workplaceName,
      distanceMeters: p.distanceMeters,
      geoVerified: p.geoVerified,
      notes: p.notes,
      offlineRecorded: true,
      createdAt: null,
      syncStatus: p.status === 'failed' ? 'failed' : 'pending',
      syncError: p.errorMessage,
    }));

    return [...entries, ...pendingAsEntries].sort(
      (a, b) => getEntryTimeMs(a) - getEntryTimeMs(b)
    );
  }, [entries, pendingPunches]);

  const todayEntries = useMemo(() => {
    if (!profile) return [];
    const today = getLocalDateString();
    return mergedEntries.filter((e) => e.userId === profile.uid && e.date === today);
  }, [mergedEntries, profile]);

  // 5. Local Notification Preferences Sync & Periodic Scheduler
  useEffect(() => {
    if (!authUser || !profile) return;
    const loaded = loadNotificationPrefs(authUser.uid, profile);
    setNotifPrefs(loaded);
    setBrowserPermission(getBrowserNotificationPermission());
  }, [
    authUser,
    profile?.uid,
    profile?.scheduledEntryTime,
    profile?.scheduledExitTime,
    profile?.dailyTargetMinutes,
    profile?.workDays,
  ]);

  const checkDueReminders = useCallback(() => {
    if (!authUser || !profile) return;
    const alert = evaluateDueReminder({
      uid: authUser.uid,
      now: new Date(),
      prefs: notifPrefs,
      todayEntries,
      holidays,
    });
    if (alert) {
      setActiveReminder(alert);
      dispatchBrowserNotification(alert.title, alert.body, alert.id, () => {
        setActiveTab('clock');
      });
      if (notifPrefs.soundEnabled) {
        playReminderChime();
      }
    }
  }, [authUser, profile, notifPrefs, todayEntries, holidays]);

  useEffect(() => {
    if (!authReady || !authUser || !profile) return;

    checkDueReminders();
    const intervalId = window.setInterval(checkDueReminders, 15000);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        setBrowserPermission(getBrowserNotificationPermission());
        checkDueReminders();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [authReady, authUser, profile, checkDueReminders]);

  // Auto-dismiss active reminder once user completes the corresponding punch
  useEffect(() => {
    if (!activeReminder || activeReminder.kind === 'test') return;
    const sorted = [...todayEntries].sort((a, b) => getEntryTimeMs(a) - getEntryTimeMs(b));
    const hasClockIn = sorted.some((e) => e.type === 'clock_in');
    const last = sorted.length > 0 ? sorted[sorted.length - 1] : null;
    if (activeReminder.kind === 'clock_in' && hasClockIn) {
      setActiveReminder(null);
    } else if (activeReminder.kind === 'clock_out' && last?.type === 'clock_out') {
      setActiveReminder(null);
    }
  }, [activeReminder, todayEntries]);

  // Handlers
  const handleLogin = async () => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao autenticar com o Google.';
      setAuthError(msg);
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleRegisterPunch = async (type: PunchType, notes: string) => {
    if (!authUser || !profile || !position || !evaluation.nearestWorkplace) return;
    if (!evaluation.canRegister) {
      setFeedback({
        kind: 'error',
        message: 'Fora da cerca geográfica autorizada para este local.',
      });
      return;
    }

    setIsSubmitting(true);
    setFeedback(null);
    const workplace = evaluation.nearestWorkplace;
    const now = new Date();
    const basePayload = {
      userId: authUser.uid,
      userName: profile.displayName.slice(0, 100),
      userEmail: profile.email.slice(0, 150),
      date: getLocalDateString(now),
      type,
      clientTimeIso: now.toISOString().slice(0, 40),
      latitude: Number(position.latitude.toFixed(6)),
      longitude: Number(position.longitude.toFixed(6)),
      accuracyMeters: Math.min(10000, Math.max(0, Math.round(position.accuracyMeters))),
      workplaceId: workplace.id,
      workplaceName: workplace.name.slice(0, 100),
      distanceMeters: Math.max(0, evaluation.distanceMeters ?? 0),
      geoVerified: evaluation.isWithinFence,
      notes: notes.slice(0, 300),
    };

    const queueLocally = async () => {
      const pending: PendingPunch = {
        ...basePayload,
        localId: `offline_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        status: 'pending',
        queuedAtMs: Date.now(),
      };
      await savePendingPunch(pending);
      const updatedQueue = await getPendingPunches(authUser.uid);
      setPendingPunches(updatedQueue);
      setFeedback({
        kind: 'success',
        message: `${PUNCH_LABELS[type]} salva localmente (IndexedDB). Será sincronizada ao reconectar.`,
      });
    };

    try {
      if (!isOnline || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        await queueLocally();
        return;
      }

      await addDoc(collection(db, 'timeEntries'), {
        ...basePayload,
        offlineRecorded: false,
        timestamp: serverTimestamp(),
        createdAt: serverTimestamp(),
      });
      setFeedback({
        kind: 'success',
        message: `${PUNCH_LABELS[type]} registrada com sucesso em ${workplace.name}.`,
      });
    } catch (error) {
      if (isNetworkOrOfflineError(error)) {
        await queueLocally();
      } else {
        handleFirestoreError(error, OperationType.CREATE, 'timeEntries');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleQuickCreateCurrentWorkplace = async () => {
    if (!authUser || !position) return;
    setIsSubmitting(true);
    try {
      await addDoc(collection(db, 'workplaces'), {
        name: 'Sede Principal',
        address: 'Localização GPS atual cadastrada pelo administrador',
        latitude: Number(position.latitude.toFixed(6)),
        longitude: Number(position.longitude.toFixed(6)),
        radiusMeters: 200,
        allowRemoteException: false,
        active: true,
        createdBy: authUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      setFeedback({
        kind: 'success',
        message: 'Sede Principal cadastrada com raio de 200 m na sua posição atual.',
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'workplaces');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteEntry = async (entryId: string) => {
    if (entryId.startsWith('offline_') && authUser) {
      await removePendingPunch(entryId);
      const remaining = await getPendingPunches(authUser.uid);
      setPendingPunches(remaining);
      return;
    }
    try {
      await deleteDoc(doc(db, 'timeEntries', entryId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `timeEntries/${entryId}`);
    }
  };

  const handleSaveReport = async (report: Omit<TimeReport, 'id' | 'createdAt'>) => {
    try {
      await addDoc(collection(db, 'reports'), {
        ...report,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'reports');
    }
  };

  const handleDeleteReport = async (reportId: string) => {
    try {
      await deleteDoc(doc(db, 'reports', reportId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `reports/${reportId}`);
    }
  };

  const handleUpdateOwnProfile = async (data: {
    displayName: string;
    department: string;
    roleTitle: string;
  }) => {
    if (!authUser) return;
    try {
      await updateDoc(doc(db, 'users', authUser.uid), {
        displayName: data.displayName.slice(0, 100),
        department: data.department.slice(0, 80),
        roleTitle: data.roleTitle.slice(0, 80),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${authUser.uid}`);
    }
  };

  const handleSaveWorkplace = async (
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
  ) => {
    if (!authUser) return;
    try {
      if (editId) {
        await updateDoc(doc(db, 'workplaces', editId), {
          ...data,
          updatedAt: serverTimestamp(),
        });
      } else {
        await addDoc(collection(db, 'workplaces'), {
          ...data,
          createdBy: authUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(
        error,
        editId ? OperationType.UPDATE : OperationType.CREATE,
        editId ? `workplaces/${editId}` : 'workplaces'
      );
    }
  };

  const handleDeleteWorkplace = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'workplaces', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `workplaces/${id}`);
    }
  };

  const handleSaveHoliday = async (
    data: {
      date: string;
      name: string;
      scope: HolidayScope;
      recurring: boolean;
      notes: string;
    },
    editId?: string
  ) => {
    if (!authUser) return;
    try {
      if (editId) {
        await updateDoc(doc(db, 'holidays', editId), {
          ...data,
          updatedAt: serverTimestamp(),
        });
      } else {
        await addDoc(collection(db, 'holidays'), {
          ...data,
          createdBy: authUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (error) {
      handleFirestoreError(
        error,
        editId ? OperationType.UPDATE : OperationType.CREATE,
        editId ? `holidays/${editId}` : 'holidays'
      );
    }
  };

  const handleImportNationalHolidays = async (
    items: Array<{
      date: string;
      name: string;
      scope: HolidayScope;
      recurring: boolean;
      notes: string;
    }>
  ): Promise<number> => {
    if (!authUser) return 0;
    const toCreate = items.filter((item) => {
      const monthDay = item.date.slice(5);
      return !holidays.some(
        (existing) =>
          existing.date === item.date ||
          (existing.recurring && item.recurring && existing.date.slice(5) === monthDay)
      );
    });
    if (toCreate.length === 0) return 0;

    try {
      const batch = writeBatch(db);
      for (const item of toCreate) {
        const ref = doc(collection(db, 'holidays'));
        batch.set(ref, {
          ...item,
          createdBy: authUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      return toCreate.length;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, 'holidays');
    }
  };

  const handleDeleteHoliday = async (id: string) => {
    try {
      await deleteDoc(doc(db, 'holidays', id));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `holidays/${id}`);
    }
  };

  const handleUpdateEmployeeTarget = async (
    uid: string,
    dailyTargetMinutes: number,
    department: string,
    roleTitle: string,
    scheduledEntryTime?: string,
    scheduledExitTime?: string
  ) => {
    try {
      const payload: Record<string, unknown> = {
        dailyTargetMinutes,
        department,
        roleTitle,
        updatedAt: serverTimestamp(),
      };
      if (scheduledEntryTime && isValidHHMM(scheduledEntryTime)) {
        payload.scheduledEntryTime = scheduledEntryTime;
      }
      if (scheduledExitTime && isValidHHMM(scheduledExitTime)) {
        payload.scheduledExitTime = scheduledExitTime;
      }
      await updateDoc(doc(db, 'users', uid), payload);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${uid}`);
    }
  };

  const handleRequestNotificationPermission = async () => {
    const perm = await requestBrowserNotificationPermission();
    setBrowserPermission(perm);
    if (perm === 'granted') {
      dispatchBrowserNotification(
        'CronoPonto · Lembretes Ativados',
        'Você receberá avisos locais para registrar sua entrada e saída nos horários programados.',
        'cronoponto_permission_granted',
        () => setActiveTab('clock')
      );
    }
  };

  const handleSaveNotificationPrefs = async (nextPrefs: LocalNotificationPrefs) => {
    if (!authUser || !profile) return;

    if (
      nextPrefs.entryTime !== notifPrefs.entryTime ||
      nextPrefs.exitTime !== notifPrefs.exitTime
    ) {
      clearFiredRemindersForToday(authUser.uid);
    }

    setNotifPrefs(nextPrefs);
    saveNotificationPrefs(authUser.uid, nextPrefs);

    if (nextPrefs.enabled && browserPermission === 'default') {
      const perm = await requestBrowserNotificationPermission();
      setBrowserPermission(perm);
    }

    const updatedLocalProfile: UserProfile = {
      ...profile,
      scheduledEntryTime: nextPrefs.entryTime,
      scheduledExitTime: nextPrefs.exitTime,
      workDays: nextPrefs.workDays,
    };
    setProfile(updatedLocalProfile);
    void cacheProfile(updatedLocalProfile);

    try {
      await updateDoc(doc(db, 'users', authUser.uid), {
        scheduledEntryTime: nextPrefs.entryTime,
        scheduledExitTime: nextPrefs.exitTime,
        workDays: nextPrefs.workDays,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      if (!isNetworkOrOfflineError(error)) {
        handleFirestoreError(error, OperationType.UPDATE, `users/${authUser.uid}`);
      }
    }
  };

  const handleTestNotification = async () => {
    let currentPerm = browserPermission;
    if (currentPerm === 'default') {
      currentPerm = await requestBrowserNotificationPermission();
      setBrowserPermission(currentPerm);
    }

    const testAlert: ActiveReminderAlert = {
      id: `test_${Date.now()}`,
      kind: 'test',
      isOverdue: false,
      scheduledTime: notifPrefs.entryTime,
      triggeredAtMs: Date.now(),
      title: `Teste de Lembrete · Jornada ${notifPrefs.entryTime} – ${notifPrefs.exitTime}`,
      body:
        currentPerm === 'granted'
          ? 'Notificação local enviada ao navegador e exibida no aplicativo.'
          : 'Alerta visual exibido no aplicativo (libere notificações no navegador para receber com a aba minimizada).',
    };

    setActiveReminder(testAlert);
    if (currentPerm === 'granted') {
      dispatchBrowserNotification(testAlert.title, testAlert.body, testAlert.id, () => {
        setActiveTab('clock');
      });
    }
    if (notifPrefs.soundEnabled) {
      playReminderChime();
    }
  };

  const handleCreateInvite = async (data: {
    email: string;
    displayName: string;
    department: string;
    roleTitle: string;
    dailyTargetMinutes: number;
    scheduledEntryTime: string;
    scheduledExitTime: string;
  }): Promise<string> => {
    if (!authUser) throw new Error('Usuário não autenticado.');
    const token = generateInviteToken();
    try {
      await setDoc(doc(db, 'invites', token), {
        token,
        email: data.email.trim().toLowerCase().slice(0, 150),
        displayName: data.displayName.trim().slice(0, 100),
        department: data.department.trim().slice(0, 80),
        roleTitle: data.roleTitle.trim().slice(0, 80),
        dailyTargetMinutes: data.dailyTargetMinutes,
        scheduledEntryTime: data.scheduledEntryTime,
        scheduledExitTime: data.scheduledExitTime,
        role: 'employee',
        status: 'pending',
        invitedBy: authUser.uid,
        acceptedByUid: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      return token;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `invites/${token}`);
    }
  };

  const handleUpdateInviteStatus = async (inviteId: string, status: InviteStatus) => {
    try {
      await updateDoc(doc(db, 'invites', inviteId), {
        status,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `invites/${inviteId}`);
    }
  };

  const handleDeleteInvite = async (inviteId: string) => {
    try {
      await deleteDoc(doc(db, 'invites', inviteId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `invites/${inviteId}`);
    }
  };

  const handleRetryManualInvite = async () => {
    if (!authUser || !manualInviteInput.trim()) return;
    setIsRetryingInvite(true);
    try {
      await acceptPendingInviteAndCreateProfile(authUser, manualInviteInput);
    } finally {
      setIsRetryingInvite(false);
    }
  };

  // Loading gate
  if (!authReady || (authUser && dataLoading && !profile)) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <div className="w-8 h-8 border-2 border-blue-700 border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-600">Carregando CronoPonto...</p>
        </div>
      </div>
    );
  }

  // Protected Gate: Authenticated with Google, but not invited/registered
  if (authUser && !profile) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4 sm:p-6">
        <div className="max-w-md w-full bg-white border border-slate-200 rounded-2xl p-6 space-y-5">
          <div className="flex items-start gap-3">
            <Lock className="w-6 h-6 text-red-700 shrink-0 mt-0.5" />
            <div>
              <h1 className="text-lg font-semibold text-slate-900">
                Acesso Restrito por Convite
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Conta conectada: {authUser.email}
              </p>
            </div>
          </div>

          <p className="text-sm text-slate-600 leading-relaxed">
            {accessDeniedReason ??
              'Este sistema permite apenas o acesso de colaboradores previamente cadastrados pelo administrador.'}
          </p>

          <div className="border-t border-slate-100 pt-4 space-y-2.5">
            <label
              htmlFor="manual-invite"
              className="block text-xs font-medium text-slate-700"
            >
              Recebeu um link ou código de convite? Cole abaixo:
            </label>
            <div className="flex gap-2">
              <input
                id="manual-invite"
                type="text"
                value={manualInviteInput}
                onChange={(e) => setManualInviteInput(e.target.value)}
                placeholder="inv_... ou link completo"
                className="flex-1 min-h-[44px] px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
              <button
                type="button"
                onClick={() => void handleRetryManualInvite()}
                disabled={isRetryingInvite || !manualInviteInput.trim()}
                className="min-h-[44px] px-3.5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-medium rounded-lg whitespace-nowrap"
              >
                {isRetryingInvite ? 'Validando...' : 'Ativar'}
              </button>
            </div>
          </div>

          <div className="border-t border-slate-100 pt-4 flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={() => void signOutUser()}
              className="flex-1 min-h-[44px] px-4 py-2 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              Sair e usar outra conta Google
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Signed-out Landing Screen
  if (!authUser || !profile) {
    const clockStr = new Intl.DateTimeFormat('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(previewTime);

    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        {/* Top Bar Contract: 3 zones separated by gap-8 */}
        <header className="bg-white border-b border-slate-200 px-4 sm:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="#inicio"
            className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            CronoPonto
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a
              href="#recursos"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Geolocalização
            </a>
            <a
              href="#recursos"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Espelho de Ponto
            </a>
            <a
              href="#recursos"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Relatórios
            </a>
            <a
              href="#recursos"
              className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0"
            >
              Mobilidade
            </a>
          </nav>

          <button
            type="button"
            onClick={handleLogin}
            disabled={isSigningIn}
            className="min-h-[40px] px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            {isSigningIn ? 'Conectando...' : 'Entrar com Google'}
          </button>
        </header>

        <main id="inicio" className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-8 py-10 sm:py-16 space-y-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="lg:col-span-7 space-y-6">
              <h1
                className="text-3xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.12]"
                style={{ textWrap: 'balance' }}
              >
                Registro de ponto com cerca geográfica e relatórios automáticos
              </h1>
              <p className="text-base sm:text-lg text-slate-600 max-w-2xl leading-relaxed">
                Controle a jornada diária da sua equipe pelo celular ou computador com
                validação de coordenadas GPS, horário auditado no servidor e fechamento
                instantâneo de banco de horas.
              </p>

              {authError && (
                <div className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
                  {authError}
                </div>
              )}

              <div className="pt-1 flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={handleLogin}
                  disabled={isSigningIn}
                  className="min-h-[52px] px-6 py-3 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors whitespace-nowrap"
                >
                  {isSigningIn ? 'Autenticando...' : 'Acessar Ponto Eletrônico'}
                </button>
                <span className="text-xs text-slate-500">
                  Autenticação segura via conta Google
                </span>
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              {inviteToken ? (
                <div className="space-y-4">
                  <div className="flex items-center justify-between text-xs text-slate-500 border-b border-slate-100 pb-3">
                    <span className="font-semibold text-blue-700 inline-flex items-center gap-1.5">
                      <UserCheck className="w-4 h-4" />
                      Convite de Cadastro Recebido
                    </span>
                    <span className="font-mono">{inviteToken.slice(0, 12)}</span>
                  </div>
                  <p className="text-sm text-slate-700 leading-relaxed">
                    Você acessou o link exclusivo emitido pelo administrador. Entre com a
                    conta Google informada no seu pré-cadastro para ativar seu ponto
                    eletrônico.
                  </p>
                  <button
                    type="button"
                    onClick={handleLogin}
                    disabled={isSigningIn}
                    className="w-full min-h-[48px] px-5 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors"
                  >
                    {isSigningIn ? 'Validando convite...' : 'Aceitar Convite e Entrar com Google'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setInviteToken('');
                      if (typeof window !== 'undefined') {
                        window.history.replaceState({}, '', window.location.pathname);
                      }
                    }}
                    className="w-full text-xs text-slate-500 hover:text-slate-800 py-1"
                  >
                    Voltar para seleção de acesso
                  </button>
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-xs text-slate-500 border-b border-slate-100 pb-3">
                    <span>Horário Oficial</span>
                    <span className="font-mono tabular-nums font-semibold text-slate-900 text-sm">
                      {clockStr}
                    </span>
                  </div>

                  {/* Separated Portal Mode Toggle: Employee vs Administrator */}
                  <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setLoginMode('employee')}
                      className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-md inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                        loginMode === 'employee'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      Colaborador
                    </button>
                    <button
                      type="button"
                      onClick={() => setLoginMode('admin')}
                      className={`min-h-[38px] px-3 py-1.5 text-xs font-semibold rounded-md inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                        loginMode === 'admin'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      <KeyRound className="w-3.5 h-3.5" />
                      Administrador
                    </button>
                  </div>

                  {loginMode === 'employee' ? (
                    <div className="space-y-3">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Acesso exclusivo para colaboradores pré-cadastrados ou convidados pelo
                        link do administrador.
                      </p>
                      <button
                        type="button"
                        onClick={handleLogin}
                        disabled={isSigningIn}
                        className="w-full min-h-[48px] px-5 py-2.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors"
                      >
                        {isSigningIn ? 'Conectando...' : 'Entrar como Colaborador'}
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        Portal administrativo para gerenciar cercas geográficas, gerar links
                        de convite e auditar espelhos de ponto da equipe.
                      </p>
                      <button
                        type="button"
                        onClick={handleLogin}
                        disabled={isSigningIn}
                        className="w-full min-h-[48px] px-5 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-sm font-semibold rounded-xl transition-colors"
                      >
                        {isSigningIn ? 'Conectando...' : 'Entrar na Área Administrativa'}
                      </button>
                    </div>
                  )}

                  <div className="border-t border-slate-100 pt-3 space-y-1.5 text-xs text-slate-500">
                    <div className="flex items-center justify-between">
                      <span>Cadastro aberto ao público</span>
                      <span className="font-mono text-emerald-700 font-medium">Bloqueado</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span>Autenticação geográfica</span>
                      <span className="font-mono text-slate-900 font-medium">GPS ativo</span>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>

          <section id="recursos" className="grid grid-cols-1 md:grid-cols-3 gap-6 border-t border-slate-200 pt-10">
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
                <ShieldCheck className="w-4 h-4 text-blue-700" />
                Autenticação por Geolocalização
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                Calcula a distância exata até os locais autorizados e bloqueia marcações fora
                do raio permitido pela empresa.
              </p>
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
                <BarChart3 className="w-4 h-4 text-blue-700" />
                Relatórios e Espelho Automáticos
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                Apuração automática de horas trabalhadas, intervalos e saldo de banco de horas
                com exportação em CSV e impressão A4.
              </p>
            </div>
            <div className="space-y-2">
              <div className="flex items-center gap-2 text-slate-900 font-semibold text-sm">
                <Smartphone className="w-4 h-4 text-blue-700" />
                Ergonomia Mobile-First
              </div>
              <p className="text-sm text-slate-600 leading-relaxed">
                Botões amplos na zona do polegar para registrar entrada, intervalo e saída em
                segundos pelo smartphone.
              </p>
            </div>
          </section>
        </main>
      </div>
    );
  }

  const navItems: { id: ActiveTab; label: string; mobileLabel: string; icon: typeof Clock }[] = [
    { id: 'clock', label: 'Registrar Ponto', mobileLabel: 'Ponto', icon: Clock },
    { id: 'history', label: 'Espelho de Ponto', mobileLabel: 'Histórico', icon: CalendarClock },
    { id: 'reports', label: 'Relatórios', mobileLabel: 'Relatórios', icon: BarChart3 },
    {
      id: 'manage',
      label: profile.role === 'admin' ? 'Gerenciamento' : 'Meu Perfil',
      mobileLabel: profile.role === 'admin' ? 'Gestão' : 'Perfil',
      icon: profile.role === 'admin' ? MapPin : Settings,
    },
  ];

  const activeNavTitle = navItems.find((n) => n.id === activeTab)?.label ?? 'Registrar Ponto';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200 print-hidden">
        <div className="h-16 px-6 flex items-center border-b border-slate-100">
          <span className="text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            CronoPonto
          </span>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-lg text-sm font-medium flex items-center gap-3 transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-blue-50 text-blue-800'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-100 space-y-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-slate-900 truncate">{profile.displayName}</p>
            <p className="text-xs text-slate-500 truncate">
              {profile.role === 'admin' ? 'Administrador' : 'Colaborador'} · {profile.department}
            </p>
          </div>
          <button
            type="button"
            onClick={() => signOutUser()}
            className="w-full min-h-[40px] px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center justify-center gap-2 transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sair da conta
          </button>
        </div>
      </aside>

      {/* Mobile Compact Sticky Top Bar (48px, within 15% mobile sticky cap) */}
      <header className="lg:hidden sticky top-0 z-30 h-12 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 flex items-center justify-between gap-4 print-hidden">
        <span className="text-base font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
          CronoPonto
        </span>
        <span className="text-xs font-medium text-slate-600 truncate">{activeNavTitle}</span>
        <button
          type="button"
          onClick={() => signOutUser()}
          aria-label="Sair da conta"
          className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-slate-600 hover:text-slate-900"
        >
          <LogOut className="w-4 h-4" />
        </button>
      </header>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Desktop Top Bar */}
        <header className="hidden lg:flex h-16 bg-white border-b border-slate-200 px-8 items-center justify-between gap-8 print-hidden">
          <div className="flex items-center gap-2 text-sm text-slate-500 whitespace-nowrap">
            <span>CronoPonto</span>
            <span aria-hidden="true">/</span>
            <span className="font-medium text-slate-900">{activeNavTitle}</span>
          </div>

          <div className="text-xs text-slate-500 whitespace-nowrap">
            {profile.displayName} · {profile.email}
          </div>
        </header>

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-5 sm:py-7 pb-24 lg:pb-10 space-y-5">
          {activeReminder && (
            <div
              role="alert"
              className={`border rounded-xl px-4 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs print-hidden ${
                activeReminder.isOverdue
                  ? 'bg-amber-50 border-amber-300 text-amber-950'
                  : 'bg-blue-50 border-blue-200 text-blue-950'
              }`}
            >
              <div className="flex items-start gap-2.5 min-w-0">
                <Bell
                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                    activeReminder.isOverdue ? 'text-amber-700' : 'text-blue-700'
                  }`}
                />
                <div className="min-w-0 space-y-0.5">
                  <p className="font-semibold text-sm leading-tight">{activeReminder.title}</p>
                  <p className="text-xs opacity-90">{activeReminder.body}</p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                {activeReminder.kind !== 'test' && activeTab !== 'clock' && (
                  <button
                    type="button"
                    onClick={() => {
                      setActiveTab('clock');
                      setActiveReminder(null);
                    }}
                    className="min-h-[36px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 text-white font-semibold rounded-lg whitespace-nowrap"
                  >
                    Registrar ponto
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveReminder(null)}
                  aria-label="Dispensar lembrete"
                  className="min-h-[36px] px-2.5 py-1.5 text-slate-700 hover:bg-black/5 rounded-lg inline-flex items-center gap-1 font-medium whitespace-nowrap"
                >
                  <X className="w-3.5 h-3.5" />
                  Dispensar
                </button>
              </div>
            </div>
          )}

          {(!isOnline || pendingPunches.length > 0) && (
            <div
              role="status"
              className={`border rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs print-hidden ${
                !isOnline
                  ? 'bg-amber-50 border-amber-200 text-amber-900'
                  : 'bg-blue-50 border-blue-200 text-blue-900'
              }`}
            >
              <div className="flex items-start sm:items-center gap-2.5">
                {!isOnline ? (
                  <WifiOff className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
                ) : (
                  <CloudUpload className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0" />
                )}
                <span>
                  {!isOnline
                    ? 'Dispositivo sem conexão. As marcações de ponto serão armazenadas no IndexedDB local e sincronizadas ao reconectar.'
                    : `${pendingPunches.length} ${pendingPunches.length === 1 ? 'marcação salva offline aguardando' : 'marcações salvas offline aguardando'} envio ao Firestore.`}
                  {!isOnline && pendingPunches.length > 0
                    ? ` (${pendingPunches.length} ${pendingPunches.length === 1 ? 'pendente' : 'pendentes'})`
                    : ''}
                </span>
              </div>

              {isOnline && pendingPunches.length > 0 && (
                <button
                  type="button"
                  onClick={() => void syncPendingPunches()}
                  disabled={isSyncingQueue}
                  className="min-h-[36px] px-3 py-1.5 bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-medium rounded-lg inline-flex items-center justify-center gap-1.5 whitespace-nowrap self-end sm:self-auto shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingQueue ? 'animate-spin' : ''}`} />
                  {isSyncingQueue ? 'Sincronizando...' : 'Sincronizar agora'}
                </button>
              )}
            </div>
          )}

          {activeTab === 'clock' && (
            <ClockInView
              profile={profile}
              workplaces={workplaces}
              todayEntries={todayEntries}
              position={position}
              evaluation={evaluation}
              geoError={geoError}
              isLocating={isLocating}
              selectedWorkplaceId={selectedWorkplaceId}
              onSelectWorkplace={setSelectedWorkplaceId}
              onRefreshGps={requestGpsFix}
              onRegisterPunch={handleRegisterPunch}
              onQuickCreateCurrentWorkplace={handleQuickCreateCurrentWorkplace}
              isSubmitting={isSubmitting}
              feedback={feedback}
              holidays={holidays}
              notifPrefs={notifPrefs}
              browserPermission={browserPermission}
              onRequestNotificationPermission={handleRequestNotificationPermission}
              onOpenNotificationSettings={() => setActiveTab('manage')}
            />
          )}

          {activeTab === 'history' && (
            <HistoryView
              profile={profile}
              employees={employees}
              entries={mergedEntries}
              holidays={holidays}
              onDeleteEntry={handleDeleteEntry}
            />
          )}

          {activeTab === 'reports' && (
            <ReportsView
              profile={profile}
              employees={employees}
              entries={mergedEntries}
              holidays={holidays}
              savedReports={savedReports}
              onSaveReport={handleSaveReport}
              onDeleteReport={handleDeleteReport}
            />
          )}

          {activeTab === 'manage' && (
            <ManagementView
              profile={profile}
              employees={employees}
              invites={invites}
              workplaces={workplaces}
              holidays={holidays}
              position={position}
              notifPrefs={notifPrefs}
              browserPermission={browserPermission}
              onRefreshGps={requestGpsFix}
              onUpdateOwnProfile={handleUpdateOwnProfile}
              onSaveNotificationPrefs={handleSaveNotificationPrefs}
              onRequestNotificationPermission={handleRequestNotificationPermission}
              onTestNotification={handleTestNotification}
              onCreateInvite={handleCreateInvite}
              onUpdateInviteStatus={handleUpdateInviteStatus}
              onDeleteInvite={handleDeleteInvite}
              onSaveWorkplace={handleSaveWorkplace}
              onDeleteWorkplace={handleDeleteWorkplace}
              onSaveHoliday={handleSaveHoliday}
              onImportNationalHolidays={handleImportNationalHolidays}
              onDeleteHoliday={handleDeleteHoliday}
              onUpdateEmployeeTarget={handleUpdateEmployeeTarget}
            />
          )}
        </main>
      </div>

      {/* Mobile Fixed Bottom Tab Bar (56px, thumb zone) */}
      <nav
        aria-label="Navegação principal"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 pb-safe print-hidden"
      >
        <div className="grid grid-cols-4 h-14 items-center">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`min-h-[44px] h-full flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  isActive ? 'text-blue-700 font-semibold' : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[11px] leading-none tracking-tight whitespace-nowrap">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
