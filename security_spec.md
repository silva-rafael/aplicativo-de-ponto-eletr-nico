# Security Specification — CronoPonto

## 1. Data Invariants
1. A `TimeEntry` cannot exist without an authenticated, email-verified `userId == request.auth.uid` and an existing, active `workplaceId` in `/workplaces/{workplaceId}`.
2. If the referenced workplace has `allowRemoteException == false`, a `TimeEntry` must have `geoVerified == true`.
3. Every `TimeEntry` must enforce `timestamp == request.time` and `createdAt == request.time` so employees cannot forge timestamps.
4. Employees cannot self-assign `role: 'admin'` on `/users/{userId}` creation or escalate their `role`, `dailyTargetMinutes`, or `uid` during profile updates.
5. Employees cannot modify or delete committed `TimeEntry` documents; only verified administrators can adjust or remove entries.
6. PII (`email`, employee lists) is strictly restricted to the owning user (`uid == request.auth.uid`) or verified administrators (`isAdmin()` / `isBootstrapAdmin()`).
7. Every `allow list` rule evaluates `resource.data` or verified token claims without performing `get()`/`exists()` reads.

## 2. Dirty Dozen Adversarial Payloads
1. **Unverified Email Spoof**: User sends `timeEntries` create with `email_verified: false` pretending to be admin email -> `PERMISSION_DENIED`.
2. **Self-Assigned Admin Role**: Employee creates `/users/{uid}` with `role: "admin"` -> `PERMISSION_DENIED`.
3. **Role Escalation Update**: Employee updates own `/users/{uid}` changing `role` from `"employee"` to `"admin"` -> `PERMISSION_DENIED`.
4. **Shadow Ghost Field**: User includes `isBypassed: true` on `timeEntries` create -> `PERMISSION_DENIED`.
5. **Client Timestamp Forgery**: Employee sets `timestamp` to yesterday instead of `request.time` -> `PERMISSION_DENIED`.
6. **Impersonated Punch**: Employee sets `userId` to another employee's UID -> `PERMISSION_DENIED`.
7. **Orphan Workplace Punch**: Employee submits `workplaceId: "non_existent_office"` -> `PERMISSION_DENIED`.
8. **Geofence Bypass**: Employee submits `geoVerified: false` for a strict workplace (`allowRemoteException == false`) -> `PERMISSION_DENIED`.
9. **Punch Tampering**: Employee tries to `update` or `delete` their existing `timeEntries/{entryId}` -> `PERMISSION_DENIED`.
10. **PII Scraping**: Employee tries to `get` `/users/{otherUid}` or `list` `/users` without owning them -> `PERMISSION_DENIED`.
11. **Oversized ID Poisoning**: Attacker writes to `/workplaces/<200-char-invalid-id>` -> `PERMISSION_DENIED`.
12. **Oversized Notes Payload**: User sends 50KB string in `timeEntries.notes` -> `PERMISSION_DENIED`.
