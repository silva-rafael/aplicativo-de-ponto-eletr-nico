import type { Timestamp } from 'firebase/firestore';

export type UserRole = 'admin' | 'employee';

export type PunchType = 'clock_in' | 'break_start' | 'break_end' | 'clock_out';

export type InviteStatus = 'pending' | 'accepted' | 'revoked';

export type HolidayScope = 'national' | 'company';

export interface Holiday {
  id: string;
  date: string; // YYYY-MM-DD
  name: string;
  scope: HolidayScope;
  recurring: boolean;
  notes: string;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  department: string;
  roleTitle: string;
  role: UserRole;
  dailyTargetMinutes: number;
  inviteId?: string;
  scheduledEntryTime?: string;
  scheduledExitTime?: string;
  workDays?: number[];
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface EmployeeInvite {
  id: string;
  token: string;
  email: string;
  displayName: string;
  department: string;
  roleTitle: string;
  dailyTargetMinutes: number;
  role: 'employee';
  status: InviteStatus;
  invitedBy: string;
  acceptedByUid: string;
  scheduledEntryTime?: string;
  scheduledExitTime?: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface LocalNotificationPrefs {
  enabled: boolean;
  entryTime: string;
  exitTime: string;
  workDays: number[];
  advanceMinutes: number;
  overdueReminderMinutes: number;
  soundEnabled: boolean;
}

export interface ActiveReminderAlert {
  id: string;
  kind: 'clock_in' | 'clock_out' | 'test';
  isOverdue: boolean;
  title: string;
  body: string;
  scheduledTime: string;
  triggeredAtMs: number;
}

export interface Workplace {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  radiusMeters: number;
  allowRemoteException: boolean;
  active: boolean;
  createdBy: string;
  createdAt?: Timestamp | null;
  updatedAt?: Timestamp | null;
}

export interface TimeEntry {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  date: string; // YYYY-MM-DD
  type: PunchType;
  timestamp?: Timestamp | null;
  clientTimeIso: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  workplaceId: string;
  workplaceName: string;
  distanceMeters: number;
  geoVerified: boolean;
  notes: string;
  offlineRecorded?: boolean;
  createdAt?: Timestamp | null;
  // Client-only UI metadata for offline queue entries
  syncStatus?: 'synced' | 'pending' | 'failed';
  syncError?: string;
}

export interface PendingPunch {
  localId: string;
  userId: string;
  userName: string;
  userEmail: string;
  date: string;
  type: PunchType;
  clientTimeIso: string;
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  workplaceId: string;
  workplaceName: string;
  distanceMeters: number;
  geoVerified: boolean;
  notes: string;
  status: 'pending' | 'syncing' | 'failed';
  errorMessage?: string;
  queuedAtMs: number;
}

export interface TimeReport {
  id: string;
  userId: string;
  userName: string;
  periodStart: string;
  periodEnd: string;
  periodLabel: string;
  totalWorkedMinutes: number;
  totalExpectedMinutes: number;
  balanceMinutes: number;
  daysWorked: number;
  geoCompliancePercent: number;
  entryCount: number;
  generatedBy: string;
  createdAt?: Timestamp | null;
}

export interface GeoPosition {
  latitude: number;
  longitude: number;
  accuracyMeters: number;
  capturedAt: number;
}

export interface GeofenceEvaluation {
  nearestWorkplace: Workplace | null;
  matchedWorkplace: Workplace | null;
  distanceMeters: number | null;
  isWithinFence: boolean;
  canRegister: boolean;
  statusMessage: string;
}

export interface DailySummary {
  date: string;
  entries: TimeEntry[];
  clockIn: TimeEntry | null;
  breakStart: TimeEntry | null;
  breakEnd: TimeEntry | null;
  clockOut: TimeEntry | null;
  workedMinutes: number;
  breakMinutes: number;
  expectedMinutes: number;
  balanceMinutes: number;
  geoVerifiedCount: number;
  totalPunches: number;
  workplaceNames: string[];
  isActiveShift: boolean;
  isOnBreak: boolean;
  holiday?: Holiday | null;
}
