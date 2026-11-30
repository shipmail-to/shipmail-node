import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export const SKILL_URL = "https://shipmail.to/skill.md";
const SKILL_TIMEOUT_MS = 30_000;

const SKILL_DIRECTORIES = [".claude/skills", ".agents/skills"] as const;

export type SkillInstallResult = {
  readonly path: string;
  readonly status: "installed" | "updated" | "unchanged";
};

async function readExisting(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if (error instanceof Error && "code" in error && error.code === "ENOENT") return undefined;
    throw error;
  }
}

export async function installSkills(params: {
  readonly root: string;
  readonly fetch: typeof fetch;
}): Promise<readonly SkillInstallResult[]> {
  const response = await params.fetch(SKILL_URL, {
    signal: AbortSignal.timeout(SKILL_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`Could not download ${SKILL_URL} (HTTP ${response.status}).`);
  }
  const content = await response.text();
  if (!/^---\r?\nname: shipmail\r?\n/.test(content)) {
    throw new Error(`${SKILL_URL} did not return the Shipmail skill.`);
  }

  const results: SkillInstallResult[] = [];
  for (const directory of SKILL_DIRECTORIES) {
    const skillDirectory = join(params.root, directory, "shipmail");
    const path = join(skillDirectory, "SKILL.md");
    const existing = await readExisting(path);
    if (existing === content) {
      results.push({ path, status: "unchanged" });
      continue;
    }
    await mkdir(skillDirectory, { recursive: true });
    await writeFile(path, content);
    results.push({ path, status: existing === undefined ? "installed" : "updated" });
  }
  return results;
}
