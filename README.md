<div align="center">

<a href="https://beeverforge.com">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/logo-dark.svg">
    <img src="docs/assets/logo-light.svg" alt="BeeverForge" width="340">
  </picture>
</a>

<h1>BeeverForge Panel</h1>

<p><b>The control room for your software factory.</b></p>

<p>
Coding agents turn the cards on your board into reviewed pull requests.<br>
This is the screen where you watch it happen, and step in when it asks.
</p>

<p>
  <a href="https://github.com/BeeverForge/beeverforge-panel/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/tag/BeeverForge/beeverforge-panel?sort=semver&label=release&labelColor=1F1F24&color=D4A24C"></a>
  <a href="LICENSE"><img alt="Apache-2.0 licence" src="https://img.shields.io/badge/license-Apache--2.0-D4A24C?labelColor=1F1F24"></a>
  <a href="#turn-it-on"><img alt="Docker image for amd64 and arm64" src="https://img.shields.io/badge/docker-amd64%20%7C%20arm64-D4A24C?labelColor=1F1F24&logo=docker&logoColor=FAF9F6"></a>
  <a href="CONTRIBUTING.md"><img alt="Pull requests welcome" src="https://img.shields.io/badge/PRs-welcome-D4A24C?labelColor=1F1F24"></a>
  <a href="https://github.com/BeeverForge/beeverforge-oss"><img alt="The factory: beeverforge-oss" src="https://img.shields.io/badge/the%20factory-beeverforge--oss-D4A24C?labelColor=1F1F24&logo=github&logoColor=FAF9F6"></a>
</p>

<p>
  <a href="#what-you-get">What you get</a> ·
  <a href="#how-it-fits-together">How it works</a> ·
  <a href="#turn-it-on">Turn it on</a> ·
  <a href="#try-it-with-a-pretend-factory">Try it</a> ·
  <a href="#documentation">Docs</a> ·
  <a href="https://github.com/BeeverForge/beeverforge-oss"><b>Get the factory</b></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screens/floor-dark.gif">
  <img src="docs/screens/floor-light.gif" alt="Four production lines working on one screen. One stops with a question and three possible answers; a click answers it and the line carries on. Another finishes, and its pull request is merged from the same screen." width="100%">
</picture>

<sub>The real panel, running on invented projects.</sub>

</div>

<br>

> [!NOTE]
> **This repository is the screen. The factory behind it is [BeeverForge Community](https://github.com/BeeverForge/beeverforge-oss)** (`beeverforge-oss`): it picks up the cards, runs the coding agents, tests and reviews their work, and opens the pull requests. It is open source, runs on your own machines, and works with the agent you already use: Claude Code, Codex, Kimi or OpenCode. New here? [Start there](https://github.com/BeeverForge/beeverforge-oss#readme).

## Why it exists

Many AI coding tools stop at every step to ask whether they may go on. You end up babysitting the thing that was meant to save you time.

BeeverForge works the other way round. You set the policy once and the factory does the work. It comes back to you only for what a machine should not settle alone: a card that can be read two ways, a pull request to merge, a release to approve.

The panel puts all of that on one screen you can leave open all day. Here is the whole tour, in under two minutes and without sound:

https://github.com/user-attachments/assets/1d5ae31b-72ee-411b-b60a-fe7e51ce0899

## What you get

### Questions that arrive with their answers

When a line needs you, its card turns red. You see what is being asked, where each answer leads and what the factory's tech lead recommends, and you answer right there. No log to dig through first.

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screens/ask-decision-dark.webp">
        <img src="docs/screens/ask-decision-light.webp" alt="A card asking how long downloaded data should stay on the visitor's phone, with the tech lead's recommendation and two answers to choose from">
      </picture>
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screens/ask-merge-dark.webp">
        <img src="docs/screens/ask-merge-light.webp" alt="A pull request waiting to be merged: the independent review rejected it, and its three findings are listed above the Merge, Re-review, Adjust and Discard buttons">
      </picture>
    </td>
  </tr>
  <tr>
    <td align="center"><b>A choice the agent would not make for you</b></td>
    <td align="center"><b>A pull request, with the review's findings beside Merge</b></td>
  </tr>
</table>

### Every step, while it happens

Open a line to see where its card is, how long each station took, what it has cost so far, and the log as it is being written. There is nothing to refresh: the server pushes every change.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screens/line-dark.webp">
  <img src="docs/screens/line-light.webp" alt="One line's page: seven stations from Spec to Merge with the time each took, the pull request waiting for an answer, the live log, and the tech lead's messages" width="100%">
</picture>

### Cards the factory can actually build

As you write a card, the panel tells you whether the factory would pick it up. If something is missing, you find out before the card joins the queue, not after.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screens/card-dark.webp">
  <img src="docs/screens/card-light.webp" alt="Writing a new card over the board: title, objective and one acceptance criterion, with the line: Pickup would take this card, 1 criterion read" width="100%">
</picture>

### Room for everyone else

<table>
  <tr>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screens/product-dark.webp">
        <img src="docs/screens/product-light.webp" alt="The product room: a person asks for a change in plain words, and the product role answers with a drafted requirement to confirm">
      </picture>
    </td>
    <td width="50%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screens/costs-dark.webp">
        <img src="docs/screens/costs-light.webp" alt="The costs page: total spend, cost and time per task, spend per day, and spend by model and by harness">
      </picture>
    </td>
  </tr>
  <tr>
    <td valign="top"><b>For whoever asked for the feature.</b> They say what they need in plain words and get back a written requirement. Nothing is recorded until they confirm it.</td>
    <td valign="top"><b>For whoever pays for it.</b> What was spent per day, per task and per model, and how much of the work went through without a person.</td>
  </tr>
</table>

### Small things you notice later

<table>
  <tr>
    <td width="34%" valign="top">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="docs/screens/phone-dark.webp">
        <img src="docs/screens/phone-light.webp" alt="The panel on a phone: what needs you comes first, with its answers">
      </picture>
    </td>
    <td valign="top">
      <p><b>It fits your phone.</b> What needs you comes first, with the same answers. Merge from the sofa.</p>
      <p><b>It never pretends.</b> If the connection drops, the floor says <i>Not live — last read 1 min ago</i>. It does not go on looking calm.</p>
      <p><b>It stays on your network.</b> Fonts, icons and charts come from your own deployment. The page asks nothing of any other host.</p>
      <p><b>It is quiet.</b> A floor at rest makes about two API requests a minute.</p>
      <p><b>It is quick to get around.</b> <kbd>Ctrl</kbd> <kbd>K</kbd> or <kbd>⌘</kbd> <kbd>K</kbd> finds any card, line or action.</p>
      <p><b>It is built for everyone.</b> It works from the keyboard and respects reduced motion, and accessibility checks run on every pull request.</p>
      <p><b>It comes in dark and light.</b> The pictures on this page follow your GitHub theme, so switch it and look again.</p>
    </td>
  </tr>
</table>

## How it fits together

A card travels through the same stations every time. Most of the way it needs nobody.

```mermaid
flowchart LR
    todo["Your card"]:::card --> spec(Spec) --> prep(Prep) --> code(Code) --> test(Test) --> review(Review) --> pr(PR) --> merge(Merge) --> done["Done"]:::done
    you(["You"]):::you -. "answer a question" .-> code
    you -. "make the call" .-> merge

    classDef card fill:#FAF9F6,stroke:#1F1F24,color:#1F1F24
    classDef done fill:#17713F,stroke:#17713F,color:#FAF9F6
    classDef you fill:#C2372D,stroke:#C2372D,color:#FAF9F6
    classDef default fill:#D4A24C,stroke:#8A6420,color:#1F1F24
```

The panel does not run any of it. It draws what the core says and sends back what you answer:

```mermaid
flowchart LR
    agents["Coding agents"]:::card <--> core["<b>The factory</b><br/>beeverforge-oss"]
    forge["Your board,<br/>code and CI"]:::card <--> core
    core <-- "public API,<br/>live streams" --> panel["<b>The panel</b><br/>this repository"]
    panel <--> browser(["You"]):::you

    classDef card fill:#FAF9F6,stroke:#1F1F24,color:#1F1F24
    classDef you fill:#C2372D,stroke:#C2372D,color:#FAF9F6
    classDef default fill:#D4A24C,stroke:#8A6420,color:#1F1F24
```

> [!TIP]
> The panel uses nothing but the core's [public front-end API](https://github.com/BeeverForge/beeverforge-oss/blob/main/docs/reference/the-front-end-api.md), so anything you see here you could build yourself. The core has [a guide with a working example](https://github.com/BeeverForge/beeverforge-oss/blob/main/docs/reference/building-a-front-end.md).

## Turn it on

You need Docker. This installs BeeverForge in `./beeverforge` and starts it:

```bash
curl -fsSL https://beeverforge.com/install.sh | sh
```

Then open <http://localhost:8787>.

> [!IMPORTANT]
> **This panel is what opens there from the first core release after `v0.3.16`.** On `v0.3.16` or older, BeeverForge opens its classic page until you add these three lines to `.env.compose`; a newer release needs none of them, and works with them too.
>
> ```bash
> BEEVERFORGE_PANEL_REPLICAS=1     # start the panel
> BEEVERFORGE_PANEL_PULL=missing   # let compose download its image
> BEEVERFORGE_CORE_PORT=8786       # the core moves here; the port must be free
> ```
>
> Then start it again, from the folder it is installed in:
>
> ```bash
> cd beeverforge
> docker compose --env-file .env.compose up -d
> ```

For one release you can go back to the classic page: [the core's guide](https://github.com/BeeverForge/beeverforge-oss/blob/main/docs/ONBOARDING.md#the-new-panel) has the four lines that do it.

The core chooses which panel release it ships, after testing the two together, so yours can be older than [the newest one](https://github.com/BeeverForge/beeverforge-panel/releases/latest) and than the pictures here.

Running the image by hand, its settings and what it serves are in [docs/IMAGE.md](docs/IMAGE.md).

## Try it with a pretend factory

Want to click around first? The repository comes with a stage: a real BeeverForge core and its engine on your machine, four invented projects, and an agent that follows a script. No model is called and no token is spent.

You need Linux, or Windows with WSL, and Node 24, npm 11.17 or later, Python 3.12 or later, Git and curl. On Windows, the stage runs inside WSL and the panel beside it.

```bash
git clone https://github.com/BeeverForge/beeverforge-panel.git
cd beeverforge-panel
npm run setup
bash scripts/stage.bash up      # a minute or more; on Windows: wsl bash scripts/stage.bash up
npm run dev                     # the panel, in front of it
```

Open <http://127.0.0.1:5173/>. Nothing moves until you give it work: on the board of the line `stage`, create a card in the queue with `scripted-outcome: decides` on a line of its own in the objective, then press **Pick up the next card now** on the line's page. A few seconds later it needs you. [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md#the-stage) has the other outcomes. `bash scripts/stage.bash down` stops everything and deletes it.

## Where it stands

| | Today |
|:---:|---|
| ✅ | **It does everything the classic page does.** More than 360 capabilities were compared one by one and none is missing ([the audit](docs/PARITY.md)). |
| ✅ | **It has run on a real deployment**, scenario by scenario ([#19](https://github.com/BeeverForge/beeverforge-panel/issues/19)). |
| ✅ | **It is released every night** that something changed, as an image with an SBOM and a build attestation. |
| 🚧 | **Two scenarios are still to be run on a real deployment:** addressing review comments ([#471](https://github.com/BeeverForge/beeverforge-panel/issues/471)) and a production release ([#472](https://github.com/BeeverForge/beeverforge-panel/issues/472)). |
| 🚧 | **It is what BeeverForge opens from the next core release on.** The change is merged; `v0.3.16`, the one the installer gives today, still opens the classic page ([#20](https://github.com/BeeverForge/beeverforge-panel/issues/20)). |

What is proven, what is not, and how it measures against the classic page: [docs/STATUS.md](docs/STATUS.md).

## Documentation

| Read this | When you want to |
|---|---|
| [beeverforge-oss](https://github.com/BeeverForge/beeverforge-oss#readme) | install the factory and give it a first card |
| [docs/IMAGE.md](docs/IMAGE.md) | deploy the panel: its settings, its routes and its security policy |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | run it from source, put cards on the stage, run the checks |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | understand how it stays live, and what it takes from the core |
| [docs/STATUS.md](docs/STATUS.md) | know its limits before you depend on it |
| [PRODUCT.md](PRODUCT.md) and [DESIGN.md](DESIGN.md) | see who it is for, and why it looks the way it does |
| [docs/RELEASING.md](docs/RELEASING.md) | cut a release |

## Contributing

Bug reports, ideas and pull requests are all welcome. [CONTRIBUTING.md](CONTRIBUTING.md) takes you from a clone to a green test suite, and the [open issues](https://github.com/BeeverForge/beeverforge-panel/issues) carry a priority from `p0` to `p5`, so you can see what matters most. There is no contributor agreement to sign.

Something wrong with the factory itself, not the screen? That belongs in [beeverforge-oss](https://github.com/BeeverForge/beeverforge-oss/issues). To report a vulnerability, follow the core's [security policy](https://github.com/BeeverForge/beeverforge-oss/blob/main/SECURITY.md).

Built with React 19, TypeScript, Vite, TanStack Query and Router, and Radix.

## License

[Apache-2.0](LICENSE), like the core. See [NOTICE](NOTICE) for the BeeverForge name and logo; the licences of bundled packages travel [inside the image](docs/IMAGE.md).

<div align="center">
<br>
<sub>The machine works. The screen asks.</sub>
</div>
