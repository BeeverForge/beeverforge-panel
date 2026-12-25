"""Puts the synthetic world (stage/world/world.json) on a stage that is up, through the public API
alone: the calls a person makes from the panel (BeeverForge/beeverforge-panel#22).

    python -I stage/world/seed.py http://127.0.0.1:18787     (scripts/stage.bash up runs it)

PICKUP IS OFF ON THESE LINES, before their first card exists. The worker would otherwise take a
card of TO-DO at the poller's next tick, up to three minutes later and in the middle of whichever
spec was running. A spec that wants a run starts its own card by name (`act start`), which needs no
pickup; the projects `stage` and `release` keep theirs on, and `scan` takes their cards.

A CARD OF THE WORLD'S DONE IS DELIVERED, NOT PLACED THERE: nobody may move a card to Done, so its
job runs, stops at the merge gate and is merged, like any other. It is the scripted harness's
default outcome, so the card's text says nothing of a test. The projects deliver at the same time
and each one its own cards in turn, as a lane of one card has them.
"""

from __future__ import annotations

import json
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

#: How long one card may take to reach a state. The slowest seen here took six seconds.
PATIENCE = 90


class Refused(Exception):
    """The core's own answer to a request it did not take, with its code (`conflict`, …)."""

    def __init__(self, said: str, code: str) -> None:
        super().__init__(said)
        self.code = code


def ask(api: str, path: str, payload: dict | None = None) -> object:
    request = urllib.request.Request(
        api + path, method="GET" if payload is None else "POST",
        data=None if payload is None else json.dumps(payload).encode(),
        headers={"content-type": "application/json"})
    try:
        with urllib.request.urlopen(request, timeout=60) as answer:
            return json.load(answer)
    except urllib.error.HTTPError as answer:
        said = answer.read().decode()
        try:
            code = str(json.loads(said).get("code") or "")
        except ValueError:
            code = ""
        raise Refused(f"{path} answered {answer.code}: {said[:400]}", code) from None


def act(api: str, name: str, **params: object) -> dict:
    said = ask(api, f"/api/act/{name}", {"params": params})
    if not said.get("ok"):
        raise Refused(f"{name}: {said.get('message')}", str(said.get("code") or ""))
    return said


def state_of(api: str, project: str, issue: str) -> str:
    # `jobs` is null when the engine did not answer in time: not read, so asked again by the caller.
    jobs = ask(api, "/api/v1/temporal/jobs")["jobs"] or []
    return next((j["state"] for j in jobs if j["project"] == project and j["issue"] == issue), "")


def reaches(api: str, project: str, issue: str, wanted: str) -> None:
    until, state = time.monotonic() + PATIENCE, ""
    while time.monotonic() < until:
        state = state_of(api, project, issue)
        if state == wanted:
            return
        time.sleep(0.25)
    raise TimeoutError(f"#{issue} is {state or 'not running'} after {PATIENCE} s, not {wanted}")


def once_it_may(api: str, name: str, **params: object) -> None:
    """The act, asked again while the core answers `conflict`: a card merged a moment ago holds the
    project's lane until its job has ended, and a gate is not heard while a pass works behind it."""
    until = time.monotonic() + PATIENCE
    while True:
        try:
            act(api, name, **params)
            return
        except Refused as why:
            if why.code != "conflict" or time.monotonic() > until:
                raise
        time.sleep(0.5)


def deliver(api: str, project: str, issue: str) -> None:
    once_it_may(api, "start", project=project, issue=issue, durable=True)
    reaches(api, project, issue, "awaiting_your_merge")
    once_it_may(api, "merge", project=project, issue=issue)
    reaches(api, project, issue, "merged")


def seed(api: str, project: dict) -> None:
    name = project["name"]
    ask(api, f"/api/projects/{urllib.parse.quote(name)}/enabled", {"enabled": False})
    for card in project["cards"]:
        done = card["column"] == "Done"
        made = act(api, "card_create", project=name, title=card["title"], body="\n".join(card["body"]),
                   column="Backlog" if done else card["column"])
        issue = str(made["data"]["issue"]).lstrip("#")
        if card.get("comment"):
            act(api, "card_comment", project=name, issue=issue, message=card["comment"])
        if done:
            deliver(api, name, issue)


def main(api: str) -> int:
    world = json.loads(Path(__file__).with_name("world.json").read_text(encoding="utf-8"))["projects"]
    began, failed = time.monotonic(), []

    def one(project: dict) -> None:
        try:
            seed(api, project)
        except Exception as why:  # noqa: BLE001 — said below by name, whatever a thread met
            failed.append(f"seed: {project['name']}: {why}")

    threads = [threading.Thread(target=one, args=(p,)) for p in world]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    for why in failed:
        print(why, file=sys.stderr)
    if not failed:
        cards = sum(len(p["cards"]) for p in world)
        print(f"seeded {len(world)} projects and {cards} cards in {time.monotonic() - began:.0f} s")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1].rstrip("/")))
