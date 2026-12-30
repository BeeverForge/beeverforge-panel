// "How to change any of this" on a line's page (#100; B42, B43, B44). The panel edits nothing
// here: every setting names the command or the file that owns it, because that is where it is
// changed, reviewed and versioned. The words are the panel's own; the board names are the server's
// (`hosted_boards`), and a free way is always written before the cloud's. Where the people here cannot run a
// command (#364) what is left is the repository's own file, and the deployment's sentence for the rest.
import { useOffers } from "../../api/offers";
import s from "./line.module.css";

/** "A, B and C": the server's names, joined. */
const join = (names: string[]) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]);

export function HowToChange({ project, hostedBoards }: { project: string; hostedBoards?: string[] }) {
  const { shell } = useOffers();
  const boards = (hostedBoards ?? []).filter(Boolean);
  if (shell !== null)
    return (
      <details className={s.how}>
        <summary>How to change any of this</summary>
        <p>
          <strong>In the repository.</strong> How the project builds and checks itself, and what decides whether a person has to merge (<code>merge_policy:</code>), are in its
          own <code>.beeverforge/project.yaml</code>, committed on its base branch.
        </p>
        <p>
          <strong>On the server.</strong> The models, the agents and their credentials, the tracker, the forge, the board and the box image. {shell}
        </p>
      </details>
    );
  const compose = "docker compose --env-file .env.compose";
  return (
    <details className={s.how}>
      <summary>How to change any of this</summary>
      <p>
        <strong>Models.</strong> <code>beeverforge project set-model {project} &lt;model&gt;</code> sets one model for every role, and{" "}
        <code>--role executor|reviewer|techlead|product</code> sets it for one. The name goes to the agent&apos;s command line as written, so it is spelled the way that
        agent spells models. A role nobody chose a model for runs on the agent&apos;s own default. How the project builds and checks itself is its own{" "}
        <code>.beeverforge/project.yaml</code>, committed on its base branch.
      </p>
      <p>
        <strong>Review.</strong> Advisory review informs and never blocks. What decides whether a person has to merge is <code>merge_policy:</code> in the repository&apos;s
        own <code>.beeverforge/project.yaml</code>.
      </p>
      <p>
        <strong>The agents themselves.</strong> Each role&apos;s prompt is a file in the deployment&apos;s roles folder, <code>beeverforge/org_defaults/roles</code>:{" "}
        <code>executor</code>, <code>planner</code>, <code>sizer</code>, <code>techlead</code>, <code>coordinator</code>, <code>recovery</code> and <code>product</code>, each
        a <code>.md</code>. How the executor tests first, and the engineering standards it is held to, are in its file and handed to it on every job. The REVIEWER has no
        file on purpose: a deployment cannot soften the one voice that judges the work.
      </p>
      <p>
        The prompts are baked into the worker image, so editing one changes nothing until the image is replaced. An installation that runs published images pulls the new
        release: <code>{compose} pull</code>, then <code>{compose} up -d</code>. A checkout rebuilds from its own source: <code>{compose} --profile build up -d --build</code>.
      </p>
      <p>
        <strong>The agent and its credentials.</strong> The agent is the project&apos;s registry entry (<code>beeverforge project add … --harness</code>). The auth route,
        which credential pays and the size of the credential pool are the deployment&apos;s, from its environment (<code>.env.compose</code>), not the project&apos;s. A
        subscription and an API key are two different bills, and the &ldquo;Paid with&rdquo; row says which one is in use. A region shows only once the deployment runs in a cloud; a local one has none.
      </p>
      <p>
        <strong>Tracker, forge and board.</strong> They are the project&apos;s registry entry: <code>beeverforge project add</code> chose them and{" "}
        <code>beeverforge project update {project} …</code> changes them (<code>--board-number</code> for the board). This panel holds a board of its own, which needs no
        account anywhere
        {boards.length > 0 ? `; ${join(boards)} ${boards.length > 1 ? "are" : "is"} supported the same way` : ""}. The factory only reads the column work is picked up from
        and writes state back. Which column is which stage is the Board columns panel below, with its command.
      </p>
      <p>
        <strong>The box image.</strong> <code>beeverforge project set-box-image {project} &lt;image&gt;</code>; an empty image goes back to the deployment&apos;s default.
        Changing it marks the box&apos;s proof stale, so the next job, or <code>box prove</code> by hand, proves it in the new image. The image is kept in the deployment&apos;s
        registry, not in the repository: an agent that could name its own image would be choosing the machine that runs it.
      </p>
      <p>
        <strong>Logs.</strong> Every run writes a journal on this machine, free and with no account: the Logs page lists them all, including runs the engine has already
        forgotten, and the stack&apos;s own output is <code>{compose} logs -f worker</code>. Where boxes run in a cloud, a run&apos;s output goes to that cloud&apos;s log
        service instead, and the line's settings link to it where the server sends one.
      </p>
      <p>
        <strong>A paused run continuing.</strong> When the agent hits its usage limit the run pauses, and the resumed run continues the same session instead of planning
        again. The session is kept in <code>BEEVERFORGE_RESUME_DIR</code> on this machine and swept after a week. A deployment whose boxes run in a cloud sets{" "}
        <code>BEEVERFORGE_RESUME_BUCKET</code>, and the session crosses through there instead.
      </p>
      <p>
        <strong>Parameters and secrets.</strong> One file on this machine: <code>.env.compose</code>. Keep it <code>chmod 600</code>; it is git-ignored, and nothing is stored
        outside your machine. A cloud deployment reads its parameter store instead, and the line's settings link to it where the server sends one.
      </p>
      <p>
        <strong>Where the work runs.</strong> By default each job gets a throwaway container on this machine, <code>BEEVERFORGE_SANDBOX=container</code>; <code>docker ps</code>{" "}
        lists them. Setting it to <code>fargate</code> runs them in a cloud instead and changes nothing else about the factory; the line's settings link to where they run where the server sends one.
      </p>
      <p>
        The agents are walked through in <code>docs/ONBOARDING.md</code> §11, and the logs, secrets and boxes, each with its free answer, in §12.
      </p>
    </details>
  );
}
