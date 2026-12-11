// Copies only the web app's public files into site/dist for kernelreads.com.
// An explicit list, so nothing private (the beta server, invite codes, git) can ever be uploaded.
// Run from the site folder:  node build.mjs && npx.cmd --prefix ../worker wrangler deploy
import { cpSync, rmSync, mkdirSync, existsSync } from "node:fs";
const FILES = ["index.html", "welcome.html", "privacy.html", "app.css", "app.js", "sw.js", "manifest.webmanifest"];
const DIRS = ["icons", "library"];
rmSync("dist", { recursive: true, force: true });
mkdirSync("dist");
for (const f of FILES) if (existsSync("../" + f)) cpSync("../" + f, "dist/" + f);
for (const d of DIRS) cpSync("../" + d, "dist/" + d, { recursive: true });
console.log("Built site/dist");
