"""What the scripted harness says in a conversation: the product role's answer to a person, and the
tech lead's.

THE CORE ASKS IT OF THE HARNESS AS A TURN OF A CONTINUING SESSION (`SessionTurn`, asked for with
`converses`): the message, the session's name and home, and the command of the platform's own tool
server. Whatever a role writes it writes through those tools, so a proposal made here is kept by the
core like any other, and nothing here touches a file of the product's.

A MESSAGE CHOOSES ITS ANSWER AS A CARD DOES, with a line `scripted-outcome: <name>`, and a message
with none is answered plainly. Only the person's latest words are read for it: a session that opens
is handed what was said before it too, lines of this kind included.

THE ANSWERS (the table `TALKS`; adding one adds a row):
  answers    one sentence that quotes the message.
  streams    the same after looking at the board, and written a sentence at a time over some eight
             seconds: what the core shows of an answer while it is written, and what Stop ends.
  proposes   a requirement kept for the person's yes (the tool `requirement`, `do: propose`).
A name that is not in the table fails the turn, and the core says it could not answer.

THE ANSWER TO A PROPOSAL IS NOT REACHED FROM HERE. The core takes a yes or a no from a person it can
name, and the stage's panel is open: whoever calls it is nobody, and is refused in a sentence.

THE TECH LEAD IS ASKED ANOTHER WAY: one read-only question (`ask`, phase `chat`) and prose back. What
it proposes, or has the operators told, it writes as a tag the core takes out of its answer
(`techlead/conversation.py`). A question chooses with the same line (the table `ASKED`):
  suggests   one action on the card the question names (`#12`): `resume`, which a held card takes.
  notifies   what the question says, told to the operators: a question the factory asks on the line,
             with two answers.
A question with no line is not answered here: the harness has a sentence for it.
"""

from __future__ import annotations

import json
import re
import subprocess
import time
from collections.abc import Callable
from pathlib import Path
from typing import Any

from beeverforge.adapters.agent import live
from beeverforge.adapters.agent.base import TOOL_SERVER
from beeverforge.contracts import AgentRunResult

OUTCOME_LINE = re.compile(r"^\s*scripted-outcome:\s*([A-Za-z0-9_-]+)\s*$", re.MULTILINE)
DEFAULT_TALK = "answers"

#: How the core heads the person's words in what it hands the session: `[<when>, <who> writes.]`.
WRITES = re.compile(r"^\[[^\]\n]* writes\.\]\n", re.MULTILINE)

#: Where the core puts a person's question in what it hands the tech lead. The facts of the factory
#: come after it, and can hold what was asked before.
QUESTION = re.compile(r"^## Question\n(.*?)(?=\n\n## Current factory state\n|\Z)", re.MULTILINE | re.DOTALL)

#: The sentences of `streams`, and how long passes before each.
SENTENCES = tuple(
    f"Sentence {n} of the scripted answer, written while the person watches." for n in range(1, 17))
PAUSE = 0.5

PROPOSED = {
    "title": "The marker says which card wrote it",
    "why": "People who find a marker cannot tell which card it came from, and ask around.",
    "must_be_true": ["The marker names the card that wrote it", "A marker with no card is refused"],
    "out_of_scope": ["Markers written before this requirement"],
    "decided_by_you": ["The card's number is enough; its title is not repeated"],
}


def _latest(message: str) -> str:
    """The person's latest words in what the session was handed: what follows the last heading."""
    return WRITES.split(message or "")[-1]


def talk_of(message: str) -> str:
    found = OUTCOME_LINE.search(_latest(message))
    return found.group(1) if found else DEFAULT_TALK


def words_of(message: str) -> str:
    """The person's latest words on one line, less the line that chooses the answer."""
    return " ".join(OUTCOME_LINE.sub("", _latest(message)).split())


class Tools:
    """The platform's tool server, spoken to as a harness does: JSON-RPC, a message per line."""

    def __init__(self, command: tuple[str, ...]) -> None:
        self._command, self._asked = command, 0

    def __enter__(self) -> Tools:
        self._process = subprocess.Popen(self._command, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                         text=True, encoding="utf-8", bufsize=1)
        self.ask("initialize", protocolVersion="2025-06-18", capabilities={},
                 clientInfo={"name": "scripted", "version": "1"})
        return self

    def __exit__(self, *_: object) -> None:
        self._process.stdin.close()
        try:
            self._process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            self._process.kill()
        self._process.stdout.close()

    def ask(self, method: str, **params: Any) -> dict:
        self._asked += 1
        self._process.stdin.write(json.dumps(
            {"jsonrpc": "2.0", "id": self._asked, "method": method, "params": params}) + "\n")
        said = json.loads(self._process.stdout.readline() or "{}")
        if "result" not in said:
            raise RuntimeError(f"the tool server answered {method} with {said.get('error') or 'nothing'}")
        return said["result"]

    def call(self, name: str, **arguments: Any) -> str:
        heard = live.current()
        if heard is not None and heard.tool is not None:
            heard.tool(f"mcp__{TOOL_SERVER}__{name}", "")
        answered = self.ask("tools/call", name=name, arguments=arguments)
        text = "".join(part.get("text", "") for part in answered.get("content", ()))
        if answered.get("isError"):
            raise RuntimeError(f"the tool {name} refused: {text}")
        return text


def _answers(turn: Any) -> str:
    return f"Scripted answer to: {words_of(turn.message) or 'an empty message'}"


def _streams(turn: Any) -> str:
    heard = live.current()
    said = ""
    if heard is not None and heard.tool is not None:
        heard.tool(f"mcp__{TOOL_SERVER}__look", "")
    for sentence in (_answers(turn) + ".", *SENTENCES):
        time.sleep(PAUSE)
        # A person's Stop ends the turn; a harness of one process has nothing else to end.
        if heard is not None and heard.stop is not None and heard.stop.requested:
            break
        said = f"{said} {sentence}".strip()
        if heard is not None and heard.text is not None:
            heard.text(said)
    return said


def _proposes(turn: Any) -> str:
    with Tools(turn.tools) as tools:
        tools.call("requirement", do="propose", **PROPOSED)
    return (f"I propose this requirement: {PROPOSED['title']}. "
            + " ".join(f"{n}. {one}." for n, one in enumerate(PROPOSED["must_be_true"], 1))
            + " Shall I write it down?")


def _suggests(question: str) -> str:
    card = re.search(r"#([A-Za-z0-9._-]*[A-Za-z0-9])", question)
    if card is None:
        raise ValueError("a question that asks for a proposal names the card, as #12")
    return (f"#{card[1]} is held, and the cause has passed: a fresh run would finish it. Shall I resume it?\n"
            f"[[SUGGEST resume #{card[1]}]]")


def _notifies(question: str) -> str:
    return f"That is for the operators to settle.\n[[AVISO_OPERADORES: {question}]]"


ASKED: dict[str, Callable[[str], str]] = {
    "suggests": _suggests,
    "notifies": _notifies,
}


def asked(prompt: str) -> AgentRunResult | None:
    """The tech lead's answer to a question that chooses one, or None for a question that does not."""
    question = QUESTION.search(prompt or "")
    found = OUTCOME_LINE.search(question[1]) if question else None
    if found is None:
        return None
    if found[1] not in ASKED:
        return _ran(False, f"the scripted tech lead has no answer named {found[1]!r}; it has: "
                           f"{', '.join(sorted(ASKED))}")
    return _ran(True, ASKED[found[1]](" ".join(OUTCOME_LINE.sub("", question[1]).split())))


TALKS: dict[str, Callable[[Any], str]] = {
    "answers": _answers,
    "streams": _streams,
    "proposes": _proposes,
}


def _ran(ok: bool, text: str) -> AgentRunResult:
    return AgentRunResult(ok=ok, summary=text, raw_output=text, model="scripted", harness="scripted",
                          num_turns=1, cost_usd=0.0)


class Talks:
    """The two methods that make a harness one the core can hold a session with (`converses`)."""

    def remembers(self, *, home: Path, session: str) -> bool:
        return (Path(home) / f"{session}.scripted").exists()

    def converse(self, turn: Any, *, sandbox: Any, workspace: Any) -> AgentRunResult:
        Path(turn.home, f"{turn.session}.scripted").touch()
        name = talk_of(turn.message)
        if name not in TALKS:
            return _ran(False, f"the scripted harness has no answer named {name!r}; it has: "
                               f"{', '.join(sorted(TALKS))}")
        try:
            return _ran(True, TALKS[name](turn))
        except (OSError, RuntimeError, ValueError) as why:
            # Said as a failed pass, which the core logs whole: a tool that refused is a test to mend.
            return _ran(False, str(why))
