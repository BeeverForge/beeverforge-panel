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

THE OUTCOMES. Part 1 of #22 needs one, `delivers`: the card is sized as fit, the change is made and
the review approves it, so the job waits at the merge gate. The table below is where the next
ones go (a parked decision, a usage-limit pause, a held card): an outcome is a function of what the
pass is, so adding one adds a row and no branch to the passes.
"""

from __future__ import annotations

import json
import re
import sys
from collections.abc import Callable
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


def _delivered(sandbox: Any, workspace: Any, ticket_id: str) -> AgentRunResult:
    # One file, written and committed inside the box, as a person's own commit would be. The
    # platform publishes the branch and opens the pull request itself.
    directory, _, _name = CHANGED_FILE.rpartition("/")
    script = (
        f"mkdir -p {directory} && echo 'scripted change for {ticket_id}' > {CHANGED_FILE} "
        f"&& git add -A {directory} "
        f"&& git -c user.name=scripted -c user.email=scripted@stage.invalid "
        f"commit -q -m 'scripted: {ticket_id}'"
    )
    code, out = sandbox.run(workspace=workspace, command=script, timeout=60)
    if code != 0:
        return AgentRunResult(ok=False, summary=f"the scripted change could not be committed: {out}",
                              raw_output=out, model="scripted", harness="scripted")
    return _said("scripted change delivered", actions=[f"Write {CHANGED_FILE}"])


class Outcome:
    """What one outcome does on each pass. A pass an outcome leaves as `None` is answered as
    `delivers` answers it: an outcome names where a card differs, not every step of the way."""

    def __init__(self, *, size: Callable[[str], AgentRunResult] | None = None,
                 review: Callable[[str], AgentRunResult] | None = None,
                 execute: Callable[[Any, Any, str], AgentRunResult] | None = None) -> None:
        self.size, self.review, self.execute = size, review, execute


OUTCOMES: dict[str, Outcome] = {
    "delivers": Outcome(size=_sized_fit, review=_reviewed_approved, execute=_delivered),
}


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
        return (outcome.execute or _delivered)(sandbox, workspace, t.id)

    def repair(self, *, sandbox: Any, workspace: Any, context: Any, failure_log: str,
               instruction: str = "") -> AgentRunResult:
        return self.execute(sandbox=sandbox, workspace=workspace, context=context)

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
        # `prove`, `advise`, `diagnose`, `chat`: a sentence that says where it came from.
        return _said(f"scripted answer for {phase}")


def build(**_kw: Any) -> ScriptedHarness:
    return ScriptedHarness()


def cli() -> None:
    """The binary `doctor` and `box prove` look for: `scripted --version`."""
    print("scripted 0.0.1 (no model)")
    sys.exit(0)
