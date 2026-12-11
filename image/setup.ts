// One panel container in front of one stand-in core, for every test of the image. PANEL_IMAGE
// names an image already built; without it this checkout is built first.
import { execFileSync } from "node:child_process";
import type { TestProject } from "vitest/node";
import { ask, docker, dockerSays, logsOf, startCore, startPanel, until } from "./docker.ts";

declare module "vitest" {
  export interface ProvidedContext {
    image: string;
    network: string;
    core: string;
    panel: string;
    port: number;
  }
}

export default async function setup(project: TestProject) {
  let image = process.env.PANEL_IMAGE;
  if (!image) {
    image = "beeverforge-panel:test";
    execFileSync("docker", ["build", "-f", "docker/Dockerfile", "-t", image, "."], { stdio: "inherit" });
  }
  const run = `bf-panel-image-${process.pid}-${Date.now().toString(36)}`;
  const names = { network: run, core: `${run}-core`, panel: `${run}-panel` };
  const teardown = () => {
    dockerSays("rm", "-f", names.panel, names.core);
    dockerSays("network", "rm", names.network);
  };
  try {
    docker("network", "create", names.network);
    startCore(names.core, names.network);
    // No setting of the image is given: the tests meet its defaults, which name the core's compose
    // service, `core`. A default that names anything else stops here, before any test runs.
    const port = startPanel(names.panel, image, "--network", names.network);
    await until("the panel reaching the core", async () => (await ask(port, "/api/ready")).status === 200).catch((error) => {
      throw new Error(`${(error as Error).message}\n${logsOf(names.panel)}\n${logsOf(names.core)}`);
    });
    project.provide("image", image);
    project.provide("network", names.network);
    project.provide("core", names.core);
    project.provide("panel", names.panel);
    project.provide("port", port);
  } catch (error) {
    teardown();
    throw error;
  }
  return teardown;
}
