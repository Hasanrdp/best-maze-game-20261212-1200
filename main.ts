// Sawah Pulang hand-in program.
// Copies game/ and screenshots/ into the output directory and writes the
// dossier with the kit library, byte for byte as the scorer rebuilds it.
import { cpSync, mkdirSync, rmSync, writeFileSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { buildDossier } from "./vendor/makefun-game.ts";

const here = import.meta.dirname;
const out = process.env.MAKEFUN_OUTPUT_DIR || "/output";

mkdirSync(out, { recursive: true });
// Empty the output without removing the directory itself: the grader
// mounts it, and removing a mount point fails the run.
for (const name of readdirSync(out)) {
  rmSync(join(out, name), { recursive: true, force: true });
}

for (const part of ["game", "screenshots"]) {
  const src = join(here, part);
  if (!existsSync(src)) throw new Error("missing " + part + "/ beside main.ts");
  cpSync(src, join(out, part), { recursive: true });
}

const dossier = buildDossier(out, {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
});
writeFileSync(join(out, "dossier.json"), dossier);
console.log("sawah-pulang: game/, screenshots/ and dossier.json written to " + out);
