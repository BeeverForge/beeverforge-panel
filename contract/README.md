# The core's API contract, as this panel reads it

The panel is built against one commit of the core, [BeeverForge/beeverforge-oss](https://github.com/BeeverForge/beeverforge-oss),
named in `core-ref`. The files here are that commit's own, copied byte for byte, except the guards
of `panel.html` in `names/test_*.py`: the core removed them with its old tests, so they stay as at
`b860aed7`, the last commit pulled here that had them (`scripts/pull-contract.mjs`).

| file | in the core |
|---|---|
| `openapi.json` | `docs/reference/openapi.json`: every route, its parameters and its answer |
| `events.schema.json` | `docs/reference/events.schema.json`: every frame the streams send |
| `vocabulary.json` | `docs/reference/vocabulary.json`: the words the server owns, as `/api/v1/vocabulary` answers them but for the panel's name |
| `names/*.py` | seven guards from `tests/` and `beeverforge/deprecations.py`: the names the core refuses, the old ones it still reads until a release, and the Portuguese words the page may not show |
| `product/addressing.py` | `beeverforge/product/addressing.py`: the handles the core reads as naming the product role in a room, which the product room writes in front of a room message |

The panel reads the words from the running server, never from this copy. The copy is what
`scripts/server-words.test.ts` holds the source to: no list the core owns is spelled in `src/`.
`scripts/names.ts` reads its rules out of the guards in `names/`, and `scripts/one-language.ts` its
word list, so they are the core's, never retyped here. `e2e/stage/product-chat.spec.ts` reads the role's
handles out of `product/addressing.py`.

`src/api/generated/` is generated from them (`npm run gen:types`), and the rig installs the core at
the same commit (`npm run rig:install`), so the types, the rig and the contract always come from
one version of the core.

To move to a newer core:

```bash
npm run contract:pull -- <commit, tag or branch of the core>   # rewrites the files and core-ref
npm run gen:types
npm run rig:install     # the rig's core, at the new core-ref
npm run typecheck
```

Edit nothing here by hand: a change to the contract is made in the core, then pulled.
