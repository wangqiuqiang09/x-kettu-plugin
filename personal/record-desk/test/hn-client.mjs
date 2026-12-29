import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

export function hnClient(t) {
  const child = spawn("python", ["test/hn_http.py"], {
    stdio: ["pipe", "pipe", "inherit"],
  });
  const pending = new Map();
  let next = 0;
  const lines = createInterface({ input: child.stdout });
  lines.on("line", (line) => {
    const response = JSON.parse(line);
    const { resolve, reject } = pending.get(response.id);
    pending.delete(response.id);
    if (response.error) reject(new Error(response.error));
    else resolve(response);
  });
  child.on("exit", () => {
    for (const job of pending.values())
      job.reject(Error("HTTPS client exited"));
  });
  t.after(() => child.stdin.end());
  return (url, offline) =>
    new Promise((resolve, reject) => {
      const id = ++next;
      pending.set(id, { resolve, reject });
      child.stdin.write(JSON.stringify({ id, url, offline }) + "\n");
    });
}
