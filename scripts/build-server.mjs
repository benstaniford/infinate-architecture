// Bundle the server into dist/server/cli.js. Dependencies stay external and load from node_modules.
import { build } from "esbuild";

await build({
  entryPoints: ["src/server/cli.ts"],
  outfile: "dist/server/cli.js",
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node20",
  packages: "external",
  sourcemap: true,
});
console.log("built dist/server/cli.js");
