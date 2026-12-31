import { createInterface } from "node:readline";
import { Writable } from "node:stream";

/** Pregunta en la terminal. Con hidden, no muestra lo que se escribe. */
export function ask(question, { hidden = false } = {}) {
  if (!process.stdin.isTTY) {
    throw new Error("Ejecuta este comando en una terminal normal para responder las preguntas.");
  }
  if (hidden) process.stdout.write(question);
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  const rl = createInterface({
    input: process.stdin,
    output: hidden ? silent : process.stdout,
    terminal: true,
  });
  return new Promise((resolve, reject) => {
    rl.on("SIGINT", () => {
      rl.close();
      reject(new Error("Cancelado."));
    });
    rl.question(hidden ? "" : question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer);
    });
  });
}
