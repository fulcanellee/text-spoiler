import {
    copyFileSync,
    mkdirSync,
    readdirSync,
    rmSync,
    writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { build } from "esbuild";

if (process.argv[2] === "clean") {
    rmSync("dist", { recursive: true, force: true });
    process.exit(0);
}

const listJsFiles = (dir) =>
    readdirSync(dir, { recursive: true })
        .filter((file) => file.endsWith(".js"))
        .map((file) => join(dir, file));

for (const [dir, format] of [
    ["dist/esm", "esm"],
    ["dist/cjs", "cjs"],
]) {
    mkdirSync(dir, { recursive: true });
    copyFileSync(
        "src/text-spoiler/text-spoiler.module.css",
        `${dir}/text-spoiler.module.css`,
    );
    await build({
        entryPoints: listJsFiles(dir),
        outdir: dir,
        outbase: dir,
        allowOverwrite: true,
        format,
        target: "es2018",
        minify: true,
    });
}

writeFileSync(
    "dist/esm/package.json",
    JSON.stringify({ type: "module" }, null, 2),
);
writeFileSync(
    "dist/cjs/package.json",
    JSON.stringify({ type: "commonjs" }, null, 2),
);
