# Security Specification & Invariants

## 1. Data Invariants
1. **Strict Ownership Isolation**: Every document across `machines`, `partnerSettlements`, `accounts`, `transactions`, `taxPayments`, `checks`, `loans`, `loanInstallments`, `personnel`, `personnelTransactions`, `chartAccounts`, and `journalEntries` must carry `ownerId == request.auth.uid` (or an active verified sub-user grant) on creation, remain immutable (`incoming().ownerId == existing().ownerId`), and be readable/listed/deleted only by that verified workspace member (`request.auth.token.email_verified == true`).
2. **Relational Integrity (Anti-Orphan)**:
   - A `PartnerSettlement` cannot be created unless both the referenced `machineId` and `accountId` exist and belong to `ownerId`.
   - A `Transaction` cannot be created unless `accountId` exists and belongs to `ownerId` (and for `transfer`, `targetAccountId` exists and belongs to `ownerId`; if `machineId != ""`, the machine exists and belongs to `ownerId`).
   - A `TaxPayment` cannot be created unless `accountId` exists and belongs to `ownerId`.
   - A `LoanInstallment` cannot be created unless `loanId` exists (or is created atomically in the same batch via `existsAfter`) and belongs to `ownerId`.
   - `ChartAccount` documents lock `code` immutability on update and restrict soft-deletes (`isDeleted: true`) to delete-authorized roles.
   - `Machine` documents support `status in ['active', 'maintenance', 'idle', 'passive']`, optional classification/seed fields (`cins1`, `cins2`, `shareRate`, `seedKey`), and restrict soft-deletes (`isDeleted: true`) to delete-authorized roles.
   - `JournalEntry` documents require positive integer `entryNo >= 1`, `ba in ['Borç', 'Alacak']`, valid `date`, optional `dueDate`, and positive `totalAmount > 0`.
3. **Temporal & Schema Strictness**:
   - `createdAt` must equal `request.time` on create and remain immutable on update.
   - `updatedAt` must equal `request.time` on both create and update.
   - Every string field enforces strict `.size()` bounds; arrays (`partners`) enforce `size() >= 1 && size() <= 10`.
   - Update blocks use explicit action allowlists (`affectedKeys().hasOnly(...)`) wrapped by the entity's `isValid[Entity]()` validator.
4. **Terminal State Locking**:
   - Completed loans (`status == 'completed'`) and paid installments (`status == 'paid'`) or terminal checks (`collected`, `paid`, `endorsed`) cannot transition back or be mutated.

## 2. The "Dirty Dozen" Attack Payloads (Expected: PERMISSION_DENIED)
1. **Identity Spoofing on Create**: Creating a `Machine` with `ownerId: "victim_uid"` while signed in as `attacker_uid`.
2. **Unverified Email Bypass**: Attempting any write with `request.auth.token.email_verified: false`.
3. **Shadow Field Injection**: Updating an `Account` with `{ currentBalance: 50000, isAdmin: true }`.
4. **ID Poisoning (Denial of Wallet)**: Creating `/machines/aaaa...200chars...` exceeding 128 chars or containing invalid characters (`$`, `/`).
5. **Orphaned Transaction**: Creating a `Transaction` referencing a non-existent `accountId` or another user's `accountId`.
6. **Timestamp Spoofing**: Creating a `Transaction` with a client-forged `createdAt` in the past or future instead of `request.time`.
7. **Immutable Field Mutation**: Updating a `Transaction` to change `ownerId` or `createdAt`.
8. **Blanket List Scraping**: Listing `/transactions` without `where('ownerId', '==', uid)`.
9. **Terminal State Re-opening**: Updating a `LoanInstallment` whose `existing().status == 'paid'` back to `'pending'`.
10. **Array Exhaustion**: Creating a `Machine` with 25 partner objects in `partners` (> 10 max) or non-map elements.
11. **Negative/Zero Amount Injection**: Creating a `Transaction` or `CheckInstrument` with `amount: -500` or `grossAmount: 0`.
12. **Type Poisoning on Update**: Updating `CheckInstrument.status` to a boolean `true` or an invalid enum string `'hacked'`.
