# REQ-0005 — Bank statements are keyed in by hand from the bank's PDF

- **Status:** superseded-by 0006
- **Asked by:** controller
- **Date:** 2026-09-15
- **Supersedes:** —

## Why

The bank sent statements only as PDF files, so a clerk typed each line into the ledger.

## What must be true

- [ ] a clerk can enter a statement line with its date, amount and reference

## Out of scope

- reading the PDF automatically

## Affects

- `src/ledger/statements.py`

## Open questions

## Decisions taken during execution

| date | decision | who decided, and where |
|---|---|---|
