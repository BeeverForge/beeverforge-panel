# Releasing the panel

A release publishes the panel's image, `ghcr.io/beeverforge/beeverforge-panel`, for `linux/amd64`
and `linux/arm64`, with an SBOM and a build-provenance attestation. Nothing else publishes it: not
a merge, not a pull request. The core's compose file is to name a release by its tag and digest, and
the core's maintainers decide which (the core's ADR-0059 D4).

Only an admin of this repository can create a `v*` tag, and nobody can move or delete one. **A
mistake uses up the version**, and the fix is the next one.

1. Choose the version: `X.Y.Z`, or `X.Y.Z-rc.N` for a candidate.
2. Declare it, in a pull request of its own:

   ```bash
   npm version <version> --no-git-tag-version
   ```

3. When it has merged and the checks of the merged commit have passed, ask whether the tag you are
   about to create would be accepted:

   ```bash
   git fetch origin
   git switch --detach origin/main
   node scripts/release-version.mjs v<version>
   ```

4. Tag that commit and push the tag:

   ```bash
   git tag -a v<version> -m "BeeverForge panel <version>"
   git push origin v<version>
   ```

5. Watch the [`release` workflow](../.github/workflows/release.yml) to the end. It publishes nothing
   unless the tag matches the package and the image's tests pass.
6. A new package may be private, and then the last job fails: the first release is when that shows.
   In the organisation's packages, open `beeverforge-panel`, **Package settings**, **Change
   visibility**, **Public**, and re-run that job.
7. The run's summary has the reference for the core's compose file,
   `ghcr.io/beeverforge/beeverforge-panel:v<version>@sha256:<digest>`. To check the attestation:

   ```bash
   gh attestation verify oci://ghcr.io/beeverforge/beeverforge-panel:v<version> \
     --repo BeeverForge/beeverforge-panel
   ```

The image is tagged with the release's own tag. A final release also moves `X.Y` and `X`; a
candidate moves neither. Nothing is tagged `latest`.

**What a release does not check.** The tests run on an `amd64` image built before publishing, and
the published images are built again: the base images are named by version line, not by digest, so
the two builds can differ. The `arm64` image is not tested.
