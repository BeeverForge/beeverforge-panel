# REQ-0007 — A remittance advice that arrives by fax is attached to its payment

- **Status:** dropped
- **Dropped by:** finance-lead on 2026-11-18 — the last supplier that faxed moved to e-mail
- **Asked by:** finance-lead
- **Date:** 2026-09-02
- **Supersedes:** —

## Why

Two suppliers still faxed their remittance advice, and the clerk matched it to the payment by hand.

## What must be true

- [ ] a faxed remittance advice is attached to the payment it names

## Out of scope

- remittance advice by e-mail

## Affects

- `src/ledger/payments.py`

## Open questions

## Decisions taken during execution

| date | decision | who decided, and where |
|---|---|---|
