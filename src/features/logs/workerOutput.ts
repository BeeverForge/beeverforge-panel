// What a run's empty log says, and where the worker's own output is instead. The Logs page and a
// run's briefing both read the same log, so both say it from here. `backticks` mark the command, as
// `Said` draws them. The core's page words this itself (panel.html), so it is the panel's text.
export const WORKER_OUTPUT = "The worker's own output is in `docker compose logs -f worker`.";
export const NO_JOURNAL = `No journal for this run on this machine. ${WORKER_OUTPUT}`;
export const WAITING_FOR_LINE = `Waiting for this run's first line. ${WORKER_OUTPUT}`;
