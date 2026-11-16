import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { GAMES_DIR } from "./tools.ts";

const PREVIEW_PORT = 8612;

let serverStarted = false; 

async function handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
  try {

    const requested = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
    const target = path.resolve(GAMES_DIR, "." + requested);
    if (!target.startsWith(GAMES_DIR + path.sep) && target !== GAMES_DIR) {
      res.writeHead(403).end("Forbidden");
      return;
    }
    const body = await readFile(target);
    const isHtml = target.endsWith(".html");
    res.writeHead(200, { "Content-Type": isHtml ? "text/html; charset=utf-8" : "application/octet-stream" });
    res.end(body);
  } catch {
    res.writeHead(404).end("Not Found");
  }
}

export function startPreviewServer(): boolean {
  if (serverStarted) {
    return false;
  }
  const server = createServer((req, res) => {
    void handleRequest(req, res);
  });
  server.on("error", () => {
  });
  server.listen(PREVIEW_PORT, "127.0.0.1", () => {
    serverStarted = true;
  });
  return true;
}

export function previewBaseUrl(): string {
  return `http://127.0.0.1:${PREVIEW_PORT}`;
}

export function previewGameUrl(filename: string): string {
  return previewBaseUrl() + "/" + encodeURIComponent(filename);
}
