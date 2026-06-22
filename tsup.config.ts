import { defineConfig } from "tsup";

// The node-free library surface. Built on the neutral platform so the bundles
// carry no Node assumptions and run unchanged in Node, edge runtimes, and the
// browser. The `node` entry lives here too, so its declaration files generate
// alongside the rest; it is the single Node-touching entry but ships as a
// neutral bundle that imports node:fs and node:path lazily.
const libraryEntries = [
  "src/index.ts",
  "src/beta/index.ts",
  "src/normal/index.ts",
  "src/adapter/index.ts",
  "src/calculator/index.ts",
  "src/registry/index.ts",
  "src/store/index.ts",
  "src/sampler/index.ts",
  "src/bestarm/index.ts",
  "src/promotion/index.ts",
  "src/sequential/index.ts",
  "src/evaluator/index.ts",
  "src/decay/index.ts",
  "src/audit/index.ts",
  "src/node/index.ts",
  "src/edge/index.ts",
];

export default defineConfig([
  {
    entry: libraryEntries,
    format: ["esm", "cjs"],
    outDir: "dist",
    platform: "neutral",
    target: "es2023",
    dts: true,
    sourcemap: true,
    treeshake: true,
    clean: true,
    splitting: false,
    outExtension: ({ format }) => ({ js: format === "cjs" ? ".cjs" : ".js" }),
  },
  {
    // The CLI is a separate Node pass with a shebang banner. Its declaration is
    // not emitted (dts:false) because it imports package.json with a JSON
    // assertion, which the dts builder cannot resolve under NodeNext.
    entry: ["src/cli/index.ts"],
    format: ["esm"],
    outDir: "dist/cli",
    platform: "node",
    target: "es2023",
    dts: false,
    sourcemap: true,
    treeshake: true,
    clean: false,
    splitting: false,
    banner: { js: "#!/usr/bin/env node" },
  },
]);
