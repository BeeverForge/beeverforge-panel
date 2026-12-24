"""A coding agent that calls no model: it answers what the core asks of a harness with fixed,
valid answers, and which answer a card gets is written on the card.

WHY IT EXISTS (BeeverForge/beeverforge-panel#22). The panel's browser suite has to meet a real
core and a real engine in each state the panel answers, with no model called and nothing reaching
a real deployment. The core publishes a `harness` axis for any add-on, so this package is a plugin
on it, not a copy of the core's own test stand-ins.

HOW A CARD CHOOSES ITS OUTCOME. A line of the card's text reads `scripted-outcome: <name>`. The
core hands every pass the card's text (the objective, the context, the criteria), so the harness
finds the line in whatever it is given and no state is shared between cards, between processes or
with the test: two cards staged at once get two outcomes. A card with no such line gets
`delivers`. A name nobody here defined is answered as a failed pass that says which names exist,
never as a silent default: a test that misspells an outcome should fail by name.

WHAT THE CORE ASKS OF A HARNESS (read from the core at `contract/core-ref`):
  execute / repair   change the working tree, return an `AgentRunResult`. The platform commits,
                     publishes the branch and opens the pull request itself.
  ask                the read-only primitive the sizer, the reviewer, the tech lead and the chat
                     are built on. Its `phase` says who is asking; the two that parse what comes
                     back are `size` (a fenced JSON verdict) and `review` (a JSON object).
  plan               optional; asked only when the project's manifest says `planner_stage: true`.

THE OUTCOMES (the table `OUTCOMES`; adding one adds a row and no branch to the passes):
  delivers   sized as fit, the change is made, the review approves: the job waits at the merge gate.
  decides    the first run stops with a question and two options (a decision parked for a person);
             the run that carries the person's answer delivers. `advise` gives the tech lead's take.
  pauses     the first run hits a usage limit that lifts in an hour (`pause_reason="rate_limit"`);
             the run a person's Retry starts delivers.
  holds      the first run, and the passes the core makes to recover it, stop without finishing: the
             job is held (`on_hold`, "agent stopped"); the run a person's Retry starts delivers.
`pauses` and `holds` behave differently the second time, so they count the card's runs in a file
named by the card, under the worker's own HOME (the stage's): per card, shared with nothing.
"""

from __future__ import annotations

import json
import os
import re
import shlex
import sys
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from beeverforge.contracts import AgentRunResult

OUTCOME_LINE = re.compile(r"^\s*scripted-outcome:\s*([A-Za-z0-9_-]+)\s*$", re.MULTILINE)
DEFAULT_OUTCOME = "delivers"

#: The one file the harness writes in the working tree, and the commit it makes of it.
CHANGED_FILE = "scripted/out.txt"


def outcome_of(text: str) -> str:
    """The outcome a card's text names, or the default when it names none."""
    found = OUTCOME_LINE.search(text or "")
    return found.group(1) if found else DEFAULT_OUTCOME


def criteria_of(prompt: str) -> list[str]:
    """The acceptance criteria as a prompt lists them: bullets or numbers under an
    `Acceptance criteria` heading, up to the next heading. The sizer's plan has to cover every
    one of them and the reviewer's verdict has to answer each, so both read them from here."""
    found: list[str] = []
    reading = False
    for line in prompt.splitlines():
        if line.lstrip("#").strip().startswith("Acceptance criteria") and line.startswith("#"):
            reading = True
            continue
        if reading and line.startswith("#"):
            break
        if reading:
            item = re.match(r"\s*(?:[-*]|\d+[.)])\s+(.*)", line)
            if item:
                found.append(item.group(1).strip())
    return found


def _said(text: str, **more: Any) -> AgentRunResult:
    # The core reads a verdict from `raw_output` or from the whole `summary`; both carry it whole,
    # because `summary` is cut where a journal line is, and a cut verdict does not parse.
    return AgentRunResult(
        ok=True, summary=text, raw_output=text, model="scripted", harness="scripted",
        num_turns=1, cost_usd=0.0, **more,
    )


# ── what each pass answers, for the outcome `delivers` ──────────────────────────────────────────


def _sized_fit(prompt: str) -> AgentRunResult:
    verdict = {
        "verdict": "fit", "reasons": "one small testable change", "children": [], "questions": [],
        "touches": [CHANGED_FILE.split("/")[0] + "/"], "waits": [], "missing": [],
        "plan": [
            {"criterion": n, "reads": [], "changes": [], "creates": [CHANGED_FILE],
             "check": "manual-verify", "notes": ""}
            for n in range(1, len(criteria_of(prompt)) + 1)
        ],
    }
    return _said("Sized.\n```json\n" + json.dumps(verdict) + "\n```")


def _reviewed_approved(prompt: str) -> AgentRunResult:
    verdict = {
        "decision": "approved", "score": 95, "findings": [], "summary": "scripted approval",
        "acceptance": [
            {"criterion": c, "status": "passed", "evidence": CHANGED_FILE, "would_verify": None,
             "settled_by": None}
            for c in criteria_of(prompt)
        ],
    }
    return _said(json.dumps(verdict))


def _delivered(run: "Run", note: str = "") -> AgentRunResult:
    # One file, written and committed inside the box, as a person's own commit would be. The
    # platform publishes the branch and opens the pull request itself.
    directory, _, _name = CHANGED_FILE.rpartition("/")
    line = f"scripted change for {run.ticket_id}" + (f" ({note})" if note else "")
    script = (
        f"mkdir -p {directory} && echo {shlex.quote(line)} > {CHANGED_FILE} "
        f"&& git add -A {directory} "
        f"&& git -c user.name=scripted -c user.email=scripted@stage.invalid "
        f"commit -q -m 'scripted: {run.ticket_id}'"
    )
    code, out = run.sandbox.run(workspace=run.workspace, command=script, timeout=60)
    if code != 0:
        return AgentRunResult(ok=False, summary=f"the scripted change could not be committed: {out}",
                              raw_output=out, model="scripted", harness="scripted")
    return _said("scripted change delivered" + (f" ({note})" if note else ""), actions=[f"Write {CHANGED_FILE}"])


class Run:
    """What an `execute` pass is told about the card's run, for an outcome that behaves differently
    the second time: `attempt` counts the runs of this card (1 for the first, 2 for what a person's
    Retry starts), `context` is what the core handed the pass (a person's chosen answer to a decision
    is `context.decision`), and `ticket_id` the card."""

    def __init__(self, sandbox: Any, workspace: Any, context: Any, attempt: int) -> None:
        self.sandbox, self.workspace, self.context, self.attempt = sandbox, workspace, context, attempt
        self.ticket_id = context.ticket.id


def _attempts_file(ticket_id: str) -> Path:
    # PER CARD AND NOT SHARED WITH ANYTHING ELSE: the worker's own HOME is the stage's, and the file
    # is named by the card, so two cards (or a test) never read each other's count.
    base = Path(os.environ.get("SCRIPTED_STATE_DIR") or Path.home() / ".scripted-harness")
    base.mkdir(parents=True, exist_ok=True)
    return base / re.sub(r"[^A-Za-z0-9_.-]+", "_", ticket_id)


def count_attempt(ticket_id: str) -> int:
    """This card's run number, counting the call being made. Only `execute` begins a run: what the
    core calls afterwards inside the run (`repair`, the recovery ladder) belongs to the same one."""
    path = _attempts_file(ticket_id)
    n = int(path.read_text() or 0) + 1 if path.exists() else 1
    path.write_text(str(n))
    return n


def attempts_so_far(ticket_id: str) -> int:
    path = _attempts_file(ticket_id)
    return int(path.read_text() or 0) if path.exists() else 0


def _decides(run: Run) -> AgentRunResult:
    """The pass stops to ask a person which way to go. The core reads a stopped pass whose output
    holds a decision (`question` and two to four `options`) as a decision parked for a person, and
    carries the answer into the next run as `context.decision`: with one, the card is delivered."""
    if run.context.decision:
        # What the core carried in is written into the change, so a spec can tell the run took the
        # person's answer and not some other one.
        return _delivered(run, note=f"decision: {run.context.decision}")
    asked = {
        "stage": "execute", "question": "Which colour should the marker be?",
        "context": "The card does not say which colour the marker file names.",
        "options": [
            {"key": "A", "label": "red", "consequence": "the marker names red"},
            {"key": "B", "label": "blue", "consequence": "the marker names blue", "recommended": True},
        ],
        "default": "B",
    }
    text = "I cannot choose without you.\n```json\n" + json.dumps(asked) + "\n```"
    return AgentRunResult(ok=False, summary=text, raw_output=text, model="scripted", harness="scripted")


#: A usage limit that lifts by itself, in the far future: the pause is cleared by a person's Retry,
#: not by a timer, so a spec never waits for one.
PAUSE_SECONDS = 3600


def _pauses_once(run: Run) -> AgentRunResult:
    """The first run hits a usage limit (`pause_reason="rate_limit"`, which is what the core pauses a
    job on and retries by itself at `retry_at`); a run after a Retry delivers."""
    if run.attempt > 1:
        return _delivered(run)
    return AgentRunResult(
        ok=False, summary="usage limit reached", raw_output="usage limit reached",
        pause_reason="rate_limit", retry_at=str(int(time.time()) + PAUSE_SECONDS),
        model="scripted", harness="scripted",
    )


def _holds_once(run: Run) -> AgentRunResult:
    """The first run stops without finishing and without a question, and so do the passes the core
    makes to recover it: the job is held for a person (`on_hold`, "agent stopped"). A run a person's
    Retry starts delivers."""
    if run.attempt > 1:
        return _delivered(run)
    return AgentRunResult(ok=False, summary="the scripted agent stopped before it finished",
                          raw_output="the scripted agent stopped before it finished",
                          model="scripted", harness="scripted")


#: Longer than any spec waits, and ended long before it lifts: by the core when the job is stopped.
HANG_SECONDS = 1700


def _hangs(run: Run) -> AgentRunResult:
    """The pass starts and does not end, so the job runs at no gate until the core calls it stuck. It
    waits in a process of the box, which is what the core ends when a person stops the job."""
    code, out = run.sandbox.run(workspace=run.workspace, command=f"sleep {HANG_SECONDS}",
                                timeout=HANG_SECONDS)
    return AgentRunResult(ok=False, summary=f"the hanging pass ended ({code})", raw_output=out,
                          model="scripted", harness="scripted")


class Outcome:
    """What one outcome does on each pass. A pass an outcome leaves as `None` is answered as
    `delivers` answers it: an outcome names where a card differs, not every step of the way."""

    def __init__(self, *, size: Callable[[str], AgentRunResult] | None = None,
                 review: Callable[[str], AgentRunResult] | None = None,
                 execute: Callable[[Run], AgentRunResult] | None = None) -> None:
        self.size, self.review, self.execute = size, review, execute


OUTCOMES: dict[str, Outcome] = {
    "delivers": Outcome(size=_sized_fit, review=_reviewed_approved, execute=_delivered),
    # parked for a person's decision, then delivered once it is answered
    "decides": Outcome(execute=_decides),
    # paused on a usage limit, then delivered once a person retries it
    "pauses": Outcome(execute=_pauses_once),
    # held after a failed pass, then delivered once a person retries it
    "holds": Outcome(execute=_holds_once),
    # a pass that never ends: the job is stuck until a person stops it
    "hangs": Outcome(execute=_hangs),
}


def advice_for(situation: str) -> AgentRunResult:
    """The tech lead's take on a parked decision (`advise`): its summary, the option it would pick
    (the one the situation marks as recommended, else the first it lists), why, and what to watch."""
    keys = re.findall(r"^- ([A-Za-z0-9_-]+):", situation, re.MULTILINE)
    marked = re.search(r"^- ([A-Za-z0-9_-]+):.*\(mechanically recommended\)", situation, re.MULTILINE)
    recommend = marked.group(1) if marked else (keys[0] if keys else "")
    take = {
        "summary": "The card does not say which colour, so the job stopped to ask.",
        "recommend": recommend,
        "rationale": "Either colour satisfies the criteria; the recommended one is the cheaper to change later.",
        "watch_outs": "Nothing else on the card depends on the colour.",
    }
    return _said("```json\n" + json.dumps(take) + "\n```")


def _outcome(name: str) -> Outcome | None:
    return OUTCOMES.get(name)


def _unknown(name: str) -> AgentRunResult:
    return AgentRunResult(
        ok=False, model="scripted", harness="scripted",
        summary=f"the scripted harness has no outcome named {name!r}; it has: {', '.join(sorted(OUTCOMES))}",
    )


class ScriptedHarness:
    name = "scripted"
    display_name = "Scripted (no model)"

    def execute(self, *, sandbox: Any, workspace: Any, context: Any) -> AgentRunResult:
        t = context.ticket
        name = outcome_of("\n".join([t.title or "", t.objective or "", t.context or "", getattr(t, "raw", "") or ""]))
        outcome = _outcome(name)
        if outcome is None:
            return _unknown(name)
        return (outcome.execute or _delivered)(Run(sandbox, workspace, context, count_attempt(t.id)))

    def repair(self, *, sandbox: Any, workspace: Any, context: Any, failure_log: str,
               instruction: str = "") -> AgentRunResult:
        # What the core asks for after a pass that did not finish, inside the same run: answered as
        # the run's own pass, not counted as a new run.
        t = context.ticket
        name = outcome_of("\n".join([t.title or "", t.objective or "", t.context or "", getattr(t, "raw", "") or ""]))
        outcome = _outcome(name)
        if outcome is None:
            return _unknown(name)
        return (outcome.execute or _delivered)(Run(sandbox, workspace, context, attempts_so_far(t.id)))

    def ask(self, *, sandbox: Any, workspace: Any, prompt: str, phase: str = "ask",
            system: str = "") -> AgentRunResult:
        name = outcome_of(prompt)
        outcome = _outcome(name)
        if outcome is None:
            return _unknown(name)
        if phase == "size":
            return (outcome.size or _sized_fit)(prompt)
        if phase == "review":
            return (outcome.review or _reviewed_approved)(prompt)
        if phase == "advise":
            return advice_for(prompt)
        # `prove`, `diagnose`, `chat`: a sentence that says where it came from.
        return _said(f"scripted answer for {phase}")


def build(**_kw: Any) -> ScriptedHarness:
    return ScriptedHarness()


def cli() -> None:
    """The binary `doctor` and `box prove` look for: `scripted --version`."""
    print("scripted 0.0.1 (no model)")
    sys.exit(0)
