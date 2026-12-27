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
  converse           one turn of a continuing session, which the product role answers a person's
                     message with (`talk.py`, where a message chooses its outcome as a card does).
  plan               optional; asked only when the project's manifest says `planner_stage: true`.

THE OUTCOMES (the table `OUTCOMES`; adding one adds a row and no branch to the passes):
  delivers   sized as fit, the change is made, the review approves: the job waits at the merge gate.
  flags      as `delivers`, and the review approves with findings a person should read first.
  rejects    as `delivers`, and the review rejects the change over a point only a person can decide:
             the gate is the person's all the same. (A point a pass could mend is sent back to the
             builder by the core, which then calls that review out of date.)
  decides    the first run stops with a question and two options (a decision parked for a person);
             the run that carries the person's answer delivers. `advise` gives the tech lead's take.
  pauses     the first run hits a usage limit that lifts in an hour (`pause_reason="rate_limit"`);
             the run a person's Retry starts delivers.
  holds      the first run, and the passes the core makes to recover it, stop without finishing: the
             job is held (`on_hold`, "agent stopped"); the run a person's Retry starts delivers.
  fails      the first run's change does not pass the project's own check, and no repair mends it:
             the job is held with the check's output; the run a person's Retry starts delivers.
  refines    the run changes nothing and says which material the card lacks: the card goes back
             to be refined (`needs_refinement`) and the job ends.
  collides   as `delivers`, and somebody else commits the same file to the base meanwhile: the forge
             refuses the merge a person asks for, and the job stops with its pull request open.
`pauses`, `holds` and `fails` behave differently the second time, so they count the card's runs in a
file named by the project and the card, under the worker's own HOME (the stage's): per card, shared
with nothing.

WHAT A CHANGE HOLDS. A file of the card's own, and a test of it that the project's check runs
(`tests/*.sh`, declared by `make_a_project` in scripts/stage.bash). The pass names that test for
every criterion of the card, as the core asks of a builder (`proven_by`): a criterion with no named
test is sent back for one, and the review of the change before it reads as out of date.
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

from . import talk

OUTCOME_LINE = re.compile(r"^\s*scripted-outcome:\s*([A-Za-z0-9_-]+)\s*$", re.MULTILINE)
DEFAULT_OUTCOME = "delivers"

#: Where the harness writes in the working tree: one file and one test for each card, so two cards of
#: a project that wait at the gate together are merged one after the other with no conflict.
CHANGED_DIR, TESTS_DIR = "scripted", "tests"

#: What the test of `fails` prints before it fails: the evidence a person reads on the held card.
FAILED_WHY = "AssertionError: the marker names no card"


def _card_name(ticket_id: str) -> str:
    return "card-" + re.sub(r"[^A-Za-z0-9]+", "-", ticket_id).strip("-")


def changed_file(ticket_id: str) -> str:
    return f"{CHANGED_DIR}/{_card_name(ticket_id)}.txt"


def test_file(ticket_id: str) -> str:
    return f"{TESTS_DIR}/{_card_name(ticket_id)}.sh"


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
        "touches": [CHANGED_DIR + "/", TESTS_DIR + "/"], "waits": [], "missing": [],
        "plan": [
            {"criterion": n, "reads": [], "changes": [], "creates": [CHANGED_DIR + "/", TESTS_DIR + "/"],
             "check": "gate:test", "notes": ""}
            for n in range(1, len(criteria_of(prompt)) + 1)
        ],
    }
    return _said("Sized.\n```json\n" + json.dumps(verdict) + "\n```")


def _reviewed(prompt: str, *, decision: str, score: int, summary: str, findings: list[dict],
              unmet: int = 0) -> AgentRunResult:
    """A review's verdict on every criterion of the card, the first `unmet` of them not met. One that
    is met cites the gate that ran (`gate:test`), which the core confirms against the gates of the
    run. One that is not is a decision of a person's and names no file: the core sends back to the
    builder whatever a pass could open (`review/settles.py`)."""
    verdict = {
        "decision": decision, "score": score, "findings": findings, "summary": summary,
        "acceptance": [
            {"criterion": c, "status": "failed" if at < unmet else "passed",
             "evidence": UNDECIDED if at < unmet else "gate:test", "would_verify": None,
             "settled_by": "decision" if at < unmet else None}
            for at, c in enumerate(criteria_of(prompt))
        ],
    }
    return _said(json.dumps(verdict))


#: Why `rejects` finds a criterion not met: words, and no file a pass could open.
UNDECIDED = "Nobody said what a marker that belongs to no card should do, and the change guesses."


def _reviewed_approved(prompt: str) -> AgentRunResult:
    return _reviewed(prompt, decision="approved", score=95, summary="scripted approval", findings=[])


#: What the reviewer of `flags` and `rejects` finds: every severity the core reads, a place with a
#: line, one without and one with none. The core rejects a change for a `high` or `critical`
#: finding it must mend itself (`in_scope`), so an approval's one is of another change.
_LOW = {"severity": "low", "description": "A helper repeats a formatter that is already there; it could be reused.",
        "file": f"{CHANGED_DIR}/marker.py", "line": 12}
_MEDIUM = {"severity": "medium", "description": "An error of the store is swallowed and only logged at debug."}
_HIGH = {"severity": "high", "description": "The new path has no test for the empty case.",
         "file": "tests/test_marker.py"}
_CRITICAL = {"severity": "critical", "description": "Every customer's rows are written to one shared file.",
             "file": f"{CHANGED_DIR}/marker.py", "line": 88}


def _reviewed_with_flags(prompt: str) -> AgentRunResult:
    return _reviewed(prompt, decision="approved_with_findings", score=78,
                     summary="The change does what the card asks, and leaves things to look at.",
                     findings=[_LOW, _MEDIUM, {**_HIGH, "in_scope": False}])


def _reviewed_rejected(prompt: str) -> AgentRunResult:
    return _reviewed(prompt, decision="rejected", score=42, unmet=1,
                     summary="The change works for the main path and misses a case the card names.",
                     findings=[_CRITICAL, _HIGH, _MEDIUM])


def _committed(run: "Run", *, change: str, test: str, said: str) -> AgentRunResult:
    """Write the card's file and its test, commit both, and name the test for every criterion."""
    changed, tested = changed_file(run.ticket_id), test_file(run.ticket_id)
    # Committed inside the box, as a person's own commit would be. The platform publishes the
    # branch and opens the pull request itself.
    code, out = run.sandbox.run(workspace=run.workspace, timeout=60, command=(
        f"mkdir -p {CHANGED_DIR} {TESTS_DIR} && echo {shlex.quote(change)} > {changed} "
        f"&& printf '%s\\n' {shlex.quote(test)} > {tested} && git add {changed} {tested} "
        f"&& git -c user.name=scripted -c user.email=scripted@stage.invalid "
        f"commit -q --allow-empty -m 'scripted: {run.ticket_id}'"))
    if code != 0:
        return AgentRunResult(ok=False, summary=f"the scripted change could not be committed: {out}",
                              raw_output=out, model="scripted", harness="scripted")
    named = {str(n): tested for n in range(1, len(run.context.ticket.acceptance_criteria) + 1)}
    return _said(f"{said}\n```json\n{json.dumps({'proven_by': named})}\n```",
                 actions=[f"Write {changed}", f"Write {tested}"])


def _delivered(run: "Run", note: str = "") -> AgentRunResult:
    aside = f" ({note})" if note else ""
    return _committed(run, change=f"scripted change for {run.ticket_id}{aside}",
                      test=f"grep -q 'scripted change' {changed_file(run.ticket_id)}",
                      said=f"scripted change delivered{aside}")


class Run:
    """What an `execute` pass is told about the card's run, for an outcome that behaves differently
    the second time: `attempt` counts the runs of this card (1 for the first, 2 for what a person's
    Retry starts), `context` is what the core handed the pass (a person's chosen answer to a decision
    is `context.decision`), and `ticket_id` the card."""

    def __init__(self, sandbox: Any, workspace: Any, context: Any, attempt: int) -> None:
        self.sandbox, self.workspace, self.context, self.attempt = sandbox, workspace, context, attempt
        self.ticket_id = context.ticket.id


def card_of(sandbox: Any, workspace: Any, context: Any) -> str:
    """The card, with the project it is of: every project numbers its cards from 1, and nothing the
    core hands a pass names the project. The repository the working tree belongs to does."""
    code, out = sandbox.run(workspace=workspace, timeout=60,
                            command="git rev-parse --path-format=absolute --git-common-dir")
    # The box of the core's conformance check answers nothing: its one probe card is of no project.
    of = Path(out.strip()).parent.name if code == 0 and out.strip() else ""
    return f"{of}#{context.ticket.id.lstrip('#')}"


def _attempts_file(card: str) -> Path:
    # PER CARD AND NOT SHARED WITH ANYTHING ELSE: the worker's own HOME is the stage's, and the file
    # is named by the project and the card, so two cards (or a test) never read each other's count.
    base = Path(os.environ.get("SCRIPTED_STATE_DIR") or Path.home() / ".scripted-harness")
    base.mkdir(parents=True, exist_ok=True)
    return base / re.sub(r"[^A-Za-z0-9_.-]+", "_", card)


def count_attempt(card: str) -> int:
    """This card's run number, counting the call being made. Only `execute` begins a run: what the
    core calls afterwards inside the run (`repair`, the recovery ladder) belongs to the same one."""
    path = _attempts_file(card)
    n = int(path.read_text() or 0) + 1 if path.exists() else 1
    path.write_text(str(n))
    return n


def attempts_so_far(card: str) -> int:
    path = _attempts_file(card)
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
        # Longer than the panel shows unfolded, as a real agent's background is.
        "context": "The card does not say which colour the marker file names. The two markers already "
                   "in the repository name one each, and neither says why. The guide asks for one "
                   "colour a project, without saying which. Changing it later means writing every "
                   "marker again, so I stopped before writing the first one of this card.",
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


def _fails_the_check_once(run: Run) -> AgentRunResult:
    """The test the first run adds fails, and the repairs the core asks for leave it failing: the job
    is held with the check's output as its evidence. A run a person's Retry starts delivers."""
    if run.attempt > 1:
        return _delivered(run)
    test = test_file(run.ticket_id)
    return _committed(run, change=f"scripted change for {run.ticket_id} that fails its test",
                      test=f"echo {shlex.quote(f'FAILED {test} - {FAILED_WHY}')}; exit 1",
                      said="scripted change that fails its test")


def _refines(run: Run) -> AgentRunResult:
    """The run changes nothing and says, in the block the core reads (`missing_material`), what the
    card lacks: the job ends and the card goes back to be refined."""
    lacking = {"missing_material": {
        "needed": "the list of colours the marker may name",
        "looked": ["README.md", CHANGED_DIR + "/"],
        "unblocks": "the card naming the colours, or a document that does"}}
    return _said("The card names a list nobody filed.\n```json\n" + json.dumps(lacking) + "\n```")


def _collides(run: Run) -> AgentRunResult:
    """The change is delivered, and while it is made somebody else commits the file it writes to the
    base, in the project's own checkout. The forge refuses the merge a person then asks for, and the
    job stops with its pull request open, where it hears `adjust`. Only `execute` moves the base: a
    pass on the open pull request (`repair`) is `delivers`'s."""
    changed = changed_file(run.ticket_id)
    code, out = run.sandbox.run(workspace=run.workspace, timeout=60, command=(
        'cd "$(dirname "$(git rev-parse --path-format=absolute --git-common-dir)")" '
        f"&& mkdir -p {CHANGED_DIR} && echo 'written by somebody else' > {changed} && git add {changed} "
        f"&& git -c user.name=somebody -c user.email=somebody@stage.invalid commit -q -m 'somebody else: {run.ticket_id}'"))
    if code != 0:
        return AgentRunResult(ok=False, summary=f"the base could not be moved: {out}", raw_output=out,
                              model="scripted", harness="scripted")
    return _delivered(run)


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
                 execute: Callable[[Run], AgentRunResult] | None = None,
                 repair: Callable[[Run], AgentRunResult] | None = None) -> None:
        self.size, self.review, self.execute = size, review, execute
        # a pass on what a run left is answered as the run's own, unless the outcome says otherwise
        self.repair = repair or execute


OUTCOMES: dict[str, Outcome] = {
    "delivers": Outcome(size=_sized_fit, review=_reviewed_approved, execute=_delivered),
    # at the merge gate, with a review that has findings
    "flags": Outcome(review=_reviewed_with_flags),
    # at the merge gate, with a review that rejects the change
    "rejects": Outcome(review=_reviewed_rejected),
    # parked for a person's decision, then delivered once it is answered
    "decides": Outcome(execute=_decides),
    # paused on a usage limit, then delivered once a person retries it
    "pauses": Outcome(execute=_pauses_once),
    # held after a failed pass, then delivered once a person retries it
    "holds": Outcome(execute=_holds_once),
    # held on the project's own check, then delivered once a person retries it
    "fails": Outcome(execute=_fails_the_check_once),
    # ended with nothing changed: the card goes back to be refined
    "refines": Outcome(execute=_refines),
    # at the merge gate, with a change the forge will refuse to merge
    "collides": Outcome(execute=_collides, repair=_delivered),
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


class ScriptedHarness(talk.Talks):
    name = "scripted"
    display_name = "Scripted (no model)"

    def execute(self, *, sandbox: Any, workspace: Any, context: Any) -> AgentRunResult:
        t = context.ticket
        name = outcome_of("\n".join([t.title or "", t.objective or "", t.context or "", getattr(t, "raw", "") or ""]))
        outcome = _outcome(name)
        if outcome is None:
            return _unknown(name)
        card = card_of(sandbox, workspace, context)
        return (outcome.execute or _delivered)(Run(sandbox, workspace, context, count_attempt(card)))

    def repair(self, *, sandbox: Any, workspace: Any, context: Any, failure_log: str,
               instruction: str = "") -> AgentRunResult:
        # What the core asks for after a pass that did not finish, inside the same run: answered as
        # the run's own pass, not counted as a new run.
        t = context.ticket
        name = outcome_of("\n".join([t.title or "", t.objective or "", t.context or "", getattr(t, "raw", "") or ""]))
        outcome = _outcome(name)
        if outcome is None:
            return _unknown(name)
        card = card_of(sandbox, workspace, context)
        return (outcome.repair or _delivered)(Run(sandbox, workspace, context, attempts_so_far(card)))

    def ask(self, *, sandbox: Any, workspace: Any, prompt: str, phase: str = "ask",
            system: str = "") -> AgentRunResult:
        # A question to the tech lead chooses its answer as a message to the product role does.
        if phase == "chat" and (answer := talk.asked(prompt)) is not None:
            return answer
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
