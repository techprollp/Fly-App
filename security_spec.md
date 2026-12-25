# FlyBook Firestore Security Specification

## 1. Data Invariants
1. Every document lives strictly under `/users/{userId}/...` where `userId == request.auth.uid` and `request.auth.token.email_verified == true`.
2. Every document stores an immutable `ownerId` equal to `request.auth.uid` and immutable `createdAt` equal to `request.time` on creation.
3. All `updatedAt` timestamps must strictly equal `request.time` on create and update.
4. No arbitrary/shadow fields are allowed (`hasAll` + `hasOnly` on create; `affectedKeys().hasOnly(...)` on update).
5. All string fields enforce explicit `.size()` bounds matching `firebase-blueprint.json`.
6. All document IDs (`userId`, `docId`, `billId`, `coinId`, `noteId`, `dateKey`) enforce `isValidId()` on single-document operations (`get`, `create`, `update`, `delete`). Date-keyed collections (`denominations`, `dayStates`) additionally require `dateKey` to match `YYYY-MM-DD` and equal `data.date`.
7. PII (`email`) in `/users/{userId}/profile/info` is strictly readable and writable only by the verified owner.
8. Default-deny catch-all closes all unlisted paths.

## 2. The "Dirty Dozen" Adversarial Payloads
1. Unauthenticated read of `/users/u1/bills/b1` -> `PERMISSION_DENIED`.
2. Cross-user read: `u2` reading `/users/u1/bills/b1` -> `PERMISSION_DENIED`.
3. Unverified email write: `email_verified: false` creating `/users/u1/bills/b1` -> `PERMISSION_DENIED`.
4. Identity spoofing: `u1` creating `/users/u1/bills/b1` with `ownerId: "u2"` -> `PERMISSION_DENIED`.
5. Shadow field injection on create: bill containing extra key `isAdmin: true` -> `PERMISSION_DENIED`.
6. Shadow field injection on update: updating bill with extra key `verified: true` -> `PERMISSION_DENIED`.
7. Negative / zero bill amount: `amount: -50` or `amount: 0` -> `PERMISSION_DENIED`.
8. Client-spoofed timestamp: `createdAt` != `request.time` -> `PERMISSION_DENIED`.
9. Oversized string poisoning: `title` > 160 chars or `note` > 500 chars -> `PERMISSION_DENIED`.
10. ID poisoning: `billId` containing `$` or length > 128 -> `PERMISSION_DENIED`.
11. Immutable field tampering: updating `ownerId` or `createdAt` -> `PERMISSION_DENIED`.
12. Denomination key mismatch: `/users/u1/denominations/2026-12-25` with `date: "2026-12-24"` -> `PERMISSION_DENIED`.
