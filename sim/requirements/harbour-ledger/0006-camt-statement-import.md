# REQ-0006 — End-of-day bank statements are imported from CAMT.053 files

- **Status:** accepted
- **Asked by:** controller
- **Date:** 2026-10-12
- **Supersedes:** 0005

## Why

The bank now sends a CAMT.053 file every evening. Typing the lines in by hand was slow and every
month-end found two or three typing mistakes.

## What must be true

- [ ] a valid CAMT.053 file creates one statement line per entry
- [ ] a file already imported is refused by its message id

## Out of scope

- other statement formats

## Affects

- `src/ledger/statements.py`

## Answered questions

- Is a file imported when its opening balance is not the last closing balance? — answered on 2026-10-28: see the decision register

## Decisions taken during execution

| date | decision | who decided, and where |
|---|---|---|
| 2026-10-28 | the whole file is refused, naming both balances | controller, in the product room |
| 2026-11-04 | an entry in a foreign currency keeps the bank's own rate | finance-lead, on the card |
