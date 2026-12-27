"""Unit tests of the scripted harness's own logic, run in the stage's venv (`scripts/stage.bash unit`).

They need the core installed (the harness imports its result type) and nothing else: no engine, no
model, no network. The end-to-end specs prove the harness drives a job; these prove the parts a
spec would only notice by failing late: a run count that miscounts, a tech-lead take that
recommends nothing because the prompt changed shape.
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import beeverforge_scripted as scripted
from beeverforge.adapters.agent import live
from beeverforge.contracts.handover import parse_proven_by
from beeverforge.contracts.refinement import parse_missing_material
from beeverforge.contracts.review import ReviewResult
from beeverforge.product.role import taken_notices
from beeverforge.review import settles
from beeverforge.techlead.conversation import extract_suggestion
from beeverforge_scripted import talk


class RunCounting(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        old = os.environ.get("SCRIPTED_STATE_DIR")
        os.environ["SCRIPTED_STATE_DIR"] = self.dir.name
        self.addCleanup(lambda: os.environ.pop("SCRIPTED_STATE_DIR") if old is None else os.environ.update(SCRIPTED_STATE_DIR=old))

    def test_a_card_with_no_run_has_counted_none(self) -> None:
        self.assertEqual(scripted.attempts_so_far("#1"), 0)

    def test_each_run_counts_one_more(self) -> None:
        self.assertEqual([scripted.count_attempt("#1") for _ in range(3)], [1, 2, 3])
        self.assertEqual(scripted.attempts_so_far("#1"), 3)

    def test_reading_the_count_does_not_count(self) -> None:
        scripted.count_attempt("#1")
        scripted.attempts_so_far("#1")
        scripted.attempts_so_far("#1")
        self.assertEqual(scripted.attempts_so_far("#1"), 1)

    def test_cards_do_not_share_a_count(self) -> None:
        scripted.count_attempt("#1")
        scripted.count_attempt("#1")
        self.assertEqual(scripted.count_attempt("#2"), 1)
        self.assertEqual(scripted.attempts_so_far("#1"), 2)

    def test_a_card_name_cannot_leave_the_state_directory(self) -> None:
        scripted.count_attempt("../../escape/#9")
        kept = list(Path(self.dir.name).iterdir())
        self.assertEqual(len(kept), 1)
        self.assertEqual(kept[0].parent, Path(self.dir.name))


def take_of(result) -> dict:
    text = result.summary
    return json.loads(text.split("```json\n", 1)[1].rsplit("\n```", 1)[0])


class AdviceFor(unittest.TestCase):
    OPTIONS = "- A: red (the marker names red)\n- B: blue (the marker names blue)"

    def test_it_recommends_the_option_the_situation_marks(self) -> None:
        situation = "Options:\n- A: red\n- B: blue (mechanically recommended)\n"
        self.assertEqual(take_of(scripted.advice_for(situation))["recommend"], "B")

    def test_it_recommends_the_first_option_when_none_is_marked(self) -> None:
        self.assertEqual(take_of(scripted.advice_for(f"Options:\n{self.OPTIONS}\n"))["recommend"], "A")

    def test_it_reads_keys_with_digits_dashes_and_underscores(self) -> None:
        self.assertEqual(take_of(scripted.advice_for("- opt_1-x: one\n- opt_2: two\n"))["recommend"], "opt_1-x")

    def test_a_prompt_with_no_option_lines_recommends_nothing_and_says_nothing_else_is_wrong(self) -> None:
        # The case the end-to-end spec cannot name: the core's prompt stopped using `- KEY:` lines.
        # The take is still valid and carries an empty recommendation, which is what a spec's
        # `sent.advice.recommend` check then fails on, so the break is caught there and understood here.
        take = take_of(scripted.advice_for("Options: A (red), B (blue)\n"))
        self.assertEqual(take["recommend"], "")
        self.assertTrue(take["summary"])

    def test_a_marker_on_an_indented_line_is_not_a_recommendation(self) -> None:
        take = take_of(scripted.advice_for("- A: red\n  - B: blue (mechanically recommended)\n"))
        self.assertEqual(take["recommend"], "A")


class OutcomeLine(unittest.TestCase):
    def test_no_line_is_the_default(self) -> None:
        self.assertEqual(scripted.outcome_of("just a card"), "delivers")

    def test_the_line_names_the_outcome(self) -> None:
        self.assertEqual(scripted.outcome_of("## Objective\nx\nscripted-outcome: holds\n"), "holds")

    def test_every_named_outcome_is_in_the_table(self) -> None:
        for name in ("delivers", "flags", "rejects", "decides", "pauses", "holds", "fails", "refines", "hangs"):
            self.assertIn(name, scripted.OUTCOMES)


class Shell:
    """A box that runs the harness's command in a real repository of its own."""

    def __init__(self, at: str) -> None:
        self.at = at

    def run(self, *, workspace, command, timeout):
        done = subprocess.run(["sh", "-c", command], cwd=self.at, capture_output=True, text=True, timeout=timeout)
        return done.returncode, done.stdout + done.stderr


class InARepository(unittest.TestCase):
    def setUp(self) -> None:
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.repo = Path(self.dir.name, "quarry-api")
        self.repo.mkdir()
        self.box = Shell(str(self.repo))
        self.box.run(workspace=None, command="git init -q -b main", timeout=60)

    def run_of(self, ticket: str = "#7", attempt: int = 1, decision: str = "") -> scripted.Run:
        card = SimpleNamespace(id=ticket, acceptance_criteria=["the marker names the card", "a test covers it"])
        return scripted.Run(self.box, None, SimpleNamespace(ticket=card, decision=decision), attempt)

    def check(self) -> tuple[int, str]:
        """The project's own check, as `make_a_project` in scripts/stage.bash declares it."""
        return self.box.run(workspace=None, timeout=60,
                            command="for t in tests/*.sh; do test ! -f $t || sh $t || exit 1; done")


class Delivered(InARepository):
    def test_each_criterion_is_given_the_test_the_change_adds_and_the_check_passes(self) -> None:
        said = scripted.OUTCOMES["delivers"].execute(self.run_of())
        self.assertTrue(said.ok)
        self.assertEqual(parse_proven_by(said.raw_output), {1: ["tests/card-7.sh"], 2: ["tests/card-7.sh"]})
        _, held = self.box.run(workspace=None, command="git ls-tree -r --name-only HEAD", timeout=60)
        self.assertEqual(held.split(), ["scripted/card-7.txt", "tests/card-7.sh"])
        self.assertEqual(self.check(), (0, ""))

    def test_two_cards_change_no_file_in_common(self) -> None:
        self.assertNotEqual(scripted.changed_file("#7"), scripted.changed_file("#8"))
        self.assertNotEqual(scripted.test_file("#7"), scripted.test_file("#8"))

    def test_the_answer_a_person_gave_is_in_the_change(self) -> None:
        scripted.OUTCOMES["decides"].execute(self.run_of(decision="DECISION B"))
        self.assertIn("DECISION B", (self.repo / "scripted/card-7.txt").read_text())


class FailsTheCheck(InARepository):
    def test_the_first_run_fails_the_check_and_prints_why(self) -> None:
        scripted.OUTCOMES["fails"].execute(self.run_of())
        code, said = self.check()
        self.assertEqual(code, 1)
        self.assertIn(f"FAILED tests/card-7.sh - {scripted.FAILED_WHY}", said)

    def test_a_run_after_a_retry_passes_it_on_the_same_branch(self) -> None:
        scripted.OUTCOMES["fails"].execute(self.run_of())
        scripted.OUTCOMES["fails"].execute(self.run_of(attempt=2))
        self.assertEqual(self.check(), (0, ""))


class CardOf(InARepository):
    def test_two_projects_with_one_card_number_are_two_cards(self) -> None:
        context = SimpleNamespace(ticket=SimpleNamespace(id="#7"))
        self.assertEqual(scripted.card_of(self.box, None, context), "quarry-api#7")

    def test_a_box_that_answers_nothing_is_a_card_of_no_project(self) -> None:
        silent = SimpleNamespace(run=lambda **_: (0, ""))
        self.assertEqual(scripted.card_of(silent, None, SimpleNamespace(ticket=SimpleNamespace(id="#7"))), "#7")


CARD = "## Acceptance criteria\n- the marker names the card\n- a test covers it\n"


def review_of(outcome: str) -> ReviewResult:
    return ReviewResult(**json.loads(scripted.OUTCOMES[outcome].review(CARD).raw_output))


class Reviews(unittest.TestCase):
    def sent_back(self, review: ReviewResult):
        """What the core would send back to the builder for this review, by its own rule."""
        return settles.by_a_pass(SimpleNamespace(
            review=review, protected_hits=[], floor_unreadable=False, diff_unreadable=False, proofs=[],
            criteria=["the marker names the card", "a test covers it"], files_limited=False, named_tests=[]))

    def test_every_criterion_is_answered(self) -> None:
        for name in ("delivers", "flags", "rejects"):
            self.assertEqual([a.criterion for a in review_of(name).acceptance],
                             ["the marker names the card", "a test covers it"], name)

    def test_flags_approves_with_findings_and_rejects_does_not(self) -> None:
        flags, rejects = review_of("flags"), review_of("rejects")
        self.assertEqual((flags.decision, rejects.decision), ("approved_with_findings", "rejected"))
        self.assertEqual({f.severity for f in flags.findings}, {"low", "medium", "high"})
        self.assertEqual([a.status for a in rejects.acceptance], ["failed", "passed"])

    def test_the_core_sends_nothing_back_so_the_review_stands_at_the_gate(self) -> None:
        # A pass sent for a finding pushes a new head, and the review of the one before it is then
        # "out of date": the state these two outcomes exist to show would never be seen.
        for name in ("flags", "rejects"):
            self.assertIsNone(self.sent_back(review_of(name)), name)


class Collides(unittest.TestCase):
    """On a real repository: the pass runs in a worktree of the project's checkout, as the core's does."""

    def git(self, *args: str, at: Path) -> subprocess.CompletedProcess:
        return subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t.invalid", *args], cwd=at,
                              capture_output=True, text=True)

    def setUp(self) -> None:
        home = tempfile.TemporaryDirectory()
        self.addCleanup(home.cleanup)
        self.base, self.work = Path(home.name, "quarry-api"), Path(home.name, "work")
        self.base.mkdir()
        self.git("init", "-q", "-b", "main", at=self.base)
        self.git("commit", "-q", "--allow-empty", "-m", "start", at=self.base)
        self.git("worktree", "add", "-q", "-b", "card", str(self.work), at=self.base)

        def run(*, workspace, command, timeout):
            done = subprocess.run(["sh", "-c", command], cwd=workspace, capture_output=True, text=True, timeout=timeout)
            return done.returncode, done.stdout + done.stderr

        ticket = SimpleNamespace(id="#7", acceptance_criteria=["the marker names the card"])
        self.run = scripted.Run(SimpleNamespace(run=run), self.work, SimpleNamespace(ticket=ticket), 1)

    def commits_on_the_base(self) -> int:
        return int(self.git("rev-list", "--count", "main", at=self.base).stdout)

    def test_the_change_and_the_base_no_longer_merge_and_the_base_is_left_clean(self) -> None:
        self.assertTrue(scripted.OUTCOMES["collides"].execute(self.run).ok)
        self.assertEqual(self.git("status", "--porcelain", at=self.base).stdout, "")
        self.assertNotEqual(self.git("merge", "--no-commit", "card", at=self.base).returncode, 0)

    def test_a_pass_on_the_open_pull_request_leaves_the_base_alone(self) -> None:
        scripted.OUTCOMES["collides"].execute(self.run)
        before = self.commits_on_the_base()
        self.assertTrue(scripted.OUTCOMES["collides"].repair(self.run).ok)
        self.assertEqual(self.commits_on_the_base(), before)


class Refines(unittest.TestCase):
    def test_the_core_reads_what_the_card_lacks(self) -> None:
        said = scripted.OUTCOMES["refines"].execute(SimpleNamespace())
        self.assertEqual(parse_missing_material(said.raw_output).needed, "the list of colours the marker may name")


class Talks(unittest.TestCase):
    HANDED = ("[2026-12-24 10:00, ana writes.]\nPropose it.\nscripted-outcome: proposes\n\n"
              "[2026-12-24 10:05, ana writes.]\n{}")

    def test_the_latest_words_choose_the_answer(self) -> None:
        self.assertEqual(talk.talk_of(self.HANDED.format("Slowly.\nscripted-outcome: streams")), "streams")

    def test_a_line_in_an_earlier_message_chooses_nothing(self) -> None:
        self.assertEqual(talk.talk_of(self.HANDED.format("How is it going?")), "answers")

    def test_the_answer_quotes_the_words_and_not_the_line(self) -> None:
        self.assertEqual(talk.words_of(self.HANDED.format("How is\nit going?\nscripted-outcome: answers")), "How is it going?")

    def turn(self, message: str, **more) -> SimpleNamespace:
        home = tempfile.TemporaryDirectory()
        self.addCleanup(home.cleanup)
        return SimpleNamespace(message=message, home=home.name, session="s1", **more)

    def test_a_session_answered_once_is_remembered(self) -> None:
        harness, turn = scripted.build(), self.turn("Hello")
        self.assertFalse(harness.remembers(home=Path(turn.home), session="s1"))
        self.assertEqual(harness.converse(turn, sandbox=None, workspace=None).summary, "Scripted answer to: Hello")
        self.assertTrue(harness.remembers(home=Path(turn.home), session="s1"))

    def test_a_name_nobody_defined_fails_the_turn_and_says_which_there_are(self) -> None:
        said = scripted.build().converse(self.turn("x\nscripted-outcome: nonsense"), sandbox=None, workspace=None)
        self.assertFalse(said.ok)
        self.assertIn("answers, proposes, streams", said.summary)

    def streamed(self, stop_after: int | None = None) -> tuple[str, list[str]]:
        """What `streams` answered, and each text it told on the way, when a person's Stop comes
        after the `stop_after`-th one (None: nobody stops it)."""
        self.addCleanup(setattr, talk, "PAUSE", talk.PAUSE)
        talk.PAUSE = 0
        stop, told = SimpleNamespace(requested=False), []

        def hear(so_far: str) -> None:
            told.append(so_far)
            stop.requested = len(told) == stop_after

        with live.listening(live.Live(text=hear, stop=stop)):
            said = scripted.build().converse(self.turn("Slowly.\nscripted-outcome: streams"), sandbox=None, workspace=None)
        self.assertTrue(said.ok, said.summary)
        return said.summary, told

    def test_a_slow_answer_is_told_whole_each_time_and_ends_with_its_last_sentence(self) -> None:
        said, told = self.streamed()
        self.assertEqual(len(told), len(talk.SENTENCES) + 1)
        self.assertTrue(all(after.startswith(before) for before, after in zip(told, told[1:])))
        self.assertEqual(said, told[-1])
        self.assertTrue(said.endswith(talk.SENTENCES[-1]))

    def test_a_stop_ends_the_slow_answer_where_it_is(self) -> None:
        said, told = self.streamed(stop_after=3)
        self.assertEqual(len(told), 3, "it went on after the person stopped it")
        self.assertEqual(said, told[-1])
        self.assertNotIn(talk.SENTENCES[2], said)

    def server(self, answer: str) -> tuple[str, ...]:
        """A tool server that keeps what it is asked beside it, and answers every call with `answer`."""
        home = tempfile.TemporaryDirectory()
        self.addCleanup(home.cleanup)
        self.asked = Path(home.name, "asked")
        return (sys.executable, "-I", "-c", (
            "import json, sys\n"
            "for line in sys.stdin:\n"
            "    ask = json.loads(line)\n"
            f"    open({str(self.asked)!r}, 'a').write(line)\n"
            f"    result = {answer} if ask['method'] == 'tools/call' else {{}}\n"
            "    print(json.dumps({'jsonrpc': '2.0', 'id': ask['id'], 'result': result}), flush=True)\n"))

    def test_a_proposal_is_kept_through_the_platforms_tool(self) -> None:
        tools = self.server("{'content': [{'type': 'text', 'text': 'kept as S1'}]}")
        said = scripted.build().converse(self.turn("x\nscripted-outcome: proposes", tools=tools), sandbox=None, workspace=None)
        self.assertTrue(said.ok, said.summary)
        call = json.loads(self.asked.read_text().splitlines()[-1])["params"]
        self.assertEqual((call["name"], call["arguments"]["do"], call["arguments"]["title"]),
                         ("requirement", "propose", talk.PROPOSED["title"]))

    def test_a_tool_that_refuses_fails_the_turn_in_its_own_words(self) -> None:
        tools = self.server("{'isError': True, 'content': [{'type': 'text', 'text': 'not now'}]}")
        said = scripted.build().converse(self.turn("x\nscripted-outcome: proposes", tools=tools), sandbox=None, workspace=None)
        self.assertFalse(said.ok)
        self.assertIn("not now", said.summary)


class TechLeadAsked(unittest.TestCase):
    #: As the core lays a question out (`adapters/agent/techlead.py`), with an earlier one in the facts.
    PROMPT = ("You are the tech lead.\n\n## Question\n{}\n\n## Current factory state\n"
              "ana asked: What of #3?\nscripted-outcome: suggests\n")

    def asked(self, question: str):
        return scripted.build().ask(sandbox=None, workspace=None, prompt=self.PROMPT.format(question), phase="chat")

    def test_the_core_reads_the_proposal_for_the_card_the_question_names(self) -> None:
        said, proposed = extract_suggestion(self.asked("What of #12?\nscripted-outcome: suggests").summary)
        self.assertEqual(proposed, ("resume", "12"))
        self.assertNotIn("[[", said)

    def test_the_core_reads_what_the_operators_are_told(self) -> None:
        notices, said = taken_notices(self.asked("Nobody can sign in to the registry\nscripted-outcome: notifies").summary)
        self.assertEqual(notices, [{"seen": "Nobody can sign in to the registry", "card": ""}])
        self.assertNotIn("[[", said)

    def test_a_question_with_no_line_is_answered_plainly_whatever_was_asked_before(self) -> None:
        self.assertIsNone(talk.asked(self.PROMPT.format("How is it going?")))

    def test_a_name_nobody_defined_fails_the_answer_and_says_which_there_are(self) -> None:
        said = self.asked("x\nscripted-outcome: nonsense")
        self.assertFalse(said.ok)
        self.assertIn("notifies, suggests", said.summary)


class Hangs(unittest.TestCase):
    def test_the_pass_waits_in_a_process_of_the_box(self) -> None:
        # What the core can end: a harness that slept in its own process would outlive a Stop.
        asked = []

        class Box:
            def run(self, *, workspace, command, timeout):
                asked.append((workspace, command, timeout))
                return 137, "killed"

        result = scripted.OUTCOMES["hangs"].execute(SimpleNamespace(sandbox=Box(), workspace="work"))
        self.assertEqual(asked, [("work", f"sleep {scripted.HANG_SECONDS}", scripted.HANG_SECONDS)])
        self.assertFalse(result.ok)


if __name__ == "__main__":
    unittest.main()
