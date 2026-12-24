"""Unit tests of the scripted harness's own logic, run in the stage's venv (`scripts/stage.bash unit`).

They need the core installed (the harness imports its result type) and nothing else: no engine, no
model, no network. The end-to-end specs prove the harness drives a job; these prove the parts a
spec would only notice by failing late: a run count that miscounts, a tech-lead take that
recommends nothing because the prompt changed shape.
"""
import json
import os
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

import beeverforge_scripted as scripted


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
        for name in ("delivers", "decides", "pauses", "holds", "hangs"):
            self.assertIn(name, scripted.OUTCOMES)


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
