// Generate the app's artwork with the krea2-image skill (Krea 2 Turbo on a local ComfyUI server).
// The images are committed, so this only needs running when the artwork changes.
//
// Usage: node scripts/generate-art.mjs [name ...] [-- extra krea2 arguments]
//   node scripts/generate-art.mjs                       everything
//   node scripts/generate-art.mjs database logo         just those
//   node scripts/generate-art.mjs queue -- --seed 42    pass arguments through to the krea2 script
//
// Output goes to src/web/public under the current directory, so it can be run on any machine
// that can reach the ComfyUI server and the results copied back. It needs python3 with Pillow,
// and normalise_art.py next to this file.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const normaliser = path.join(here, "normalise_art.py");
const script =
  process.env.KREA2_SCRIPT ?? path.join(os.homedir(), ".claude/skills/krea2-image/scripts/krea2_generate.py");
const publicDir = path.resolve("src/web/public");

// One shared style so the set reads as a family. The background matches --tile in styles.css,
// because the model cannot produce transparency: each symbol is a tile on the block's own surface.
// Colour comes from the block outline, so the artwork itself stays neutral.
const symbolStyle = (subject) =>
  `A minimalist flat vector icon of ${subject}, a single isolated symbol made of a few simple bold geometric shapes, clean pale ice-blue and white line art with a soft glow, centred on a plain solid very dark navy background, the rest of the image completely empty, high contrast, crisp edges`;

const symbols = {
  service: "a server rack of three stacked units with small indicator lights",
  module: "an isometric cube assembled from smaller building blocks",
  library: "three upright books of different heights standing side by side, each with two bands across its spine, the last one leaning",
  database: "a database cylinder made of three stacked discs",
  cache: "one bold lightning bolt",
  queue: "three identical rounded squares in a horizontal row followed by an arrowhead pointing right",
  storage: "an open folder with two sheets of paper inside",
  external: "one cloud outline with a globe grid inside it",
  actor: "a person shown as a simple head and shoulders silhouette",
  ui: "a browser window with a header bar and three layout panels",
  api: "an electrical plug connecting into a matching socket",
  process: "two interlocking gears, one large and one small",
  scheduler: "a round clock face with two hands",
  file: "a single sheet of paper with a folded corner and four horizontal lines",
  decision: "a diamond shape with two arrows branching from it to the left and right",
};

const art = {
  // The mark is cropped tight, since it is shown at 28px in the header and 64px as the favicon.
  logo: {
    size: "768x768",
    file: "art/logo.png",
    normalise: { size: 512, fill: 0.84 },
    prompt:
      "A minimalist flat vector app logo of nested rounded squares receding into the centre like a tunnel of infinite zoom, each square smaller and brighter than the last, glowing cyan to violet gradient lines, simple bold shapes, centred on a plain solid very dark navy background, generous padding, crisp edges",
  },
  loading: {
    size: "900x600",
    file: "art/loading.png",
    prompt:
      "A minimalist flat vector illustration of an architecture diagram being drawn, outlined rounded blocks connected by thin arrows, the blocks on the left solid and glowing, the blocks on the right still dashed and unfinished, a small magnifying glass hovering over one block, cyan and violet line art on a plain solid very dark navy background, calm and spacious composition, soft glow, crisp edges",
  },
  empty: {
    size: "900x600",
    file: "art/empty.png",
    prompt:
      "A minimalist flat vector illustration drawn only in thin glowing outlines with no filled areas, a blank blueprint sheet seen from above with one empty dashed rectangle in its middle and a pencil lying beside it, muted cyan and violet line art on a plain solid very dark navy background, calm and spacious composition, soft glow, crisp edges",
  },
};

const jobs = [
  ...Object.entries(symbols).map(([kind, subject]) => ({
    name: kind,
    // Generated large, then cropped to the subject and reduced, so every tile is equally sharp.
    size: "768x768",
    file: `symbols/${kind}.png`,
    normalise: { size: 256, fill: 0.62 },
    prompt: symbolStyle(subject),
  })),
  ...Object.entries(art).map(([name, job]) => ({ name, ...job })),
];

const args = process.argv.slice(2);
const split = args.indexOf("--");
const wanted = split === -1 ? args : args.slice(0, split);
const extra = split === -1 ? [] : args.slice(split + 1);

const unknown = wanted.filter((name) => !jobs.some((job) => job.name === name));
if (unknown.length) {
  console.error(`Unknown artwork: ${unknown.join(", ")}\nKnown: ${jobs.map((job) => job.name).join(", ")}`);
  process.exit(1);
}
for (const [what, file] of [["krea2-image script", script], ["normalise_art.py", normaliser]]) {
  if (!fs.existsSync(file)) {
    console.error(`${what} not found at ${file}.${what.startsWith("krea2") ? " Set KREA2_SCRIPT to its path." : ""}`);
    process.exit(1);
  }
}

for (const job of jobs.filter((j) => wanted.length === 0 || wanted.includes(j.name))) {
  const out = path.join(publicDir, job.file);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  console.log(`\n== ${job.name} -> ${path.relative(process.cwd(), out)}`);
  execFileSync("python3", [script, job.prompt, "--size", job.size, "-o", out, ...extra], { stdio: "inherit" });
  if (job.normalise) {
    const { size, fill } = job.normalise;
    execFileSync("python3", [normaliser, out, out, "--size", String(size), "--fill", String(fill)], { stdio: "inherit" });
  }
  if (job.name === "logo") {
    const favicon = path.join(publicDir, "art/favicon.png");
    execFileSync("python3", [normaliser, out, favicon, "--size", "64", "--fill", "0.9"], { stdio: "inherit" });
    console.log(`   favicon -> ${path.relative(process.cwd(), favicon)}`);
  }
}
console.log("\nDone. Look at every image before committing it; regenerate any that are off with a name argument.");
