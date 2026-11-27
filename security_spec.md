# Firestore Security Specification

## Data Invariants
1. Public visitors can only read non-sensitive event catalog records in `/events/{eventId}`. Internal webhook URLs are isolated in `/eventConfigs/{eventId}` (admin-only).
2. Student registrations in `/registrations/{regId}` contain PII (`name`, `email`, `phone`) and can ONLY be read, listed, updated, or deleted by verified admins (`isAdmin()`).
3. A registration in `/registrations/{regId}` MUST reference an existing `/events/{eventId}` parent document, carry a valid `eventName`, have no extra shadow keys, and default to `emailSent == false` and `sheetSynced == false` unless written by an admin.
4. Deleting an event in `/events/{eventId}` requires verified admin privileges and permanently removes it from Firestore; `/appConfig/{configId}` ensures initial sample data is never re-seeded after deletion.
5. Admin lookup checks `request.auth != null && request.auth.token.email_verified == true` against either the bootstrapped owner email or an existing `/admins/{normalizedEmailId}` document.

## Dirty Dozen Test Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read of `/registrations/reg-1001` (PII leak).
2. Unauthenticated list of `/registrations` (PII scraping).
3. Signed-in user with `email_verified: false` matching owner email reading `/registrations` (Email spoofing).
4. Unauthenticated create of `/events/evt-hack` (Unauthorized event creation).
5. Unauthenticated delete of `/events/evt-1` (Unauthorized event deletion).
6. Unauthenticated read of `/eventConfigs/evt-1` (Webhook config leak).
7. Public registration create with shadow key `isAdmin: true` (Shadow update).
8. Public registration create with `emailSent: true` or `sheetSynced: true` (Admin flag spoofing).
9. Public registration create referencing a nonexistent `eventId` (Orphaned registration).
10. Public registration create with invalid `events` array `[123]` or > 10 items (Array poisoning).
11. Document create with >128-char ID or invalid characters like `evt/../../hack` (ID poisoning).
12. Signed-in non-admin user adding themselves to `/admins/{id}` (Privilege escalation).
