import { load, save, nonce, directory } from "./oauth.js";
const project = process.argv[2];
if (!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project || ""))
  throw Error("Usage: node setup.js PROJECT_ID");
const current = await load("google");
if (current && project !== current.project)
  throw Error("Project mismatch. Use a separate data directory.");
if (!current)
  await save("google", { project, agent: nonce(), secret: nonce() });
console.log(
  "Google client ID is eight-home. Find the secret in google.json under",
  directory,
  "Run deploy/pair when the Google Home pairing screen is open.",
);
