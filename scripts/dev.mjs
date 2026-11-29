// Sobe a API (porta 3000) e o Vite (porta 5173) juntos.
import { spawn } from "node:child_process";

const run = (script) =>
  spawn("npm", ["run", script], { stdio: "inherit", shell: true });

const procs = [run("dev:server"), run("dev:web")];
const stop = () => procs.forEach((p) => p.kill());
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
