// A release is the version the package declares: the tag `v0.1.0-rc.1` publishes only when
// package.json says `0.1.0-rc.1`. A release tag cannot be moved or deleted, so run this before
// creating one (docs/RELEASING.md); the release workflow runs it before publishing anything.
//
//   node scripts/release-version.mjs <tag> [path of a package.json]
import { readFileSync } from "node:fs";

const [tag = "", file = new URL("../package.json", import.meta.url)] = process.argv.slice(2);
const number = "(0|[1-9]\\d*)";
const release = new RegExp(`^v(${number}\\.${number}\\.${number}(-rc\\.${number})?)$`).exec(tag)?.[1];

function refuse(why) {
  console.error(why);
  process.exit(1);
}

if (!release) refuse(`'${tag}' is not a release tag: it is vX.Y.Z, or vX.Y.Z-rc.N for a candidate`);
const declared = JSON.parse(readFileSync(file, "utf8")).version;
if (declared !== release) {
  refuse(
    `the tag ${tag} is for version ${release}, and package.json declares ${declared}. ` +
      `Declare the version (npm version ${release} --no-git-tag-version), merge that, and tag the merged commit. ` +
      `A release tag already pushed stays where it is: choose the next version then.`,
  );
}
console.log(`${tag} is the version the package declares`);
