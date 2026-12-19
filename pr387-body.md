Closes #97

## What this changes

- Each reply of the role reads Pending (the agenda), Cards and the conversation list again. The history read as a conversation opens, and a line the page drew itself, are not replies.
- A refused read says the server's sentence: the status (Requirements view), Pending ("For you"), and the list of conversations (head of the rail).
- The reports of "Triage the board" and "What is waiting on me" are lines of the open conversation, labelled "Triage" or "Waiting on you", and stay with the thread; they were toasts gone after about five seconds. A failed read is still an alarm toast.

#371 (a view opened again is read again) is its own pull request and not part of this one.

## Why

The room went stale after a reply, drew a failed read as empty or said nothing, and lost its reports (rows E18, E31, E32, E48, E62 of `docs/PARITY.md`, updated here).

## How it is proven

- `src/features/product/ProductPage.test.tsx`: a reply refreshes the three reads; the history read and a local line do not; each refused read shows its sentence; a report reaches the thread as a labelled line. Each fails without its code: refresh removed, each sentence removed, report sent to a toast, and a local line counted as a reply, each turned one test red, then restored.
- `e2e/product-side.spec.ts`: a refused list of conversations says its sentence; the reading-buttons test now expects the report as a line of the conversation that is still there after another view is opened (it expected a toast).
- Ran: `npm run typecheck`, `npm run lint` (0 errors, 11 existing warnings), `npm run build`: pass. `npm test --testTimeout=120000`: 1638 passed, 2 failed in `sim/server.contract.test.ts` (timeouts, that file took 31 s under load); that file passes alone (49/49).
- **Not run:** the browser suite (`npm run e2e`); CI runs it on Linux and Windows. The new and changed e2e tests have not run anywhere yet.

## New runtime dependencies

None.

## Anything a reviewer should look at first

- `reports.ts`: a small store that carries a report from the Cards view to the conversation. A line is delivered once, to the conversation open when it lands; moving to another conversation before then, or after, does not keep it (the history merge keeps lines the page drew itself while the same conversation stays open).
- The reply detection in `Conversation` (`ProductPage.tsx`): it follows the newest non-local turn of the role once the history is in.
- This touches `ProductPage.tsx` outside the Requirements list; #376 and #382 change other parts of the file and may need a trivial rebase.


## Review follow-up

- Cards: the server's sentence was already drawn by Cards; a test now refuses product_board and fails without it (shown red).
- Disclosed, kept: a report is not kept when the person moves to another conversation (E48 says so).
- PARITY: the Summary's E and All rows now match the rows, and the private-chat row has its closing bar again. The other areas' Summary counts were already out of step with their rows before this PR and are left to their own issues.

