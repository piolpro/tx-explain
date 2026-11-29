import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { CHAINS } from "../core/chains.js";
import { explainTransaction } from "../core/explain.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
function resolveWebHtmlPath(): string {
  const candidates = [
    path.resolve(__dirname, "../../web/index.html"),
    path.resolve(__dirname, "../../../web/index.html"),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return candidates[0];
}
const WEB_HTML_PATH = resolveWebHtmlPath();

export function createWebServer(): http.Server {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://localhost");

      if (url.pathname === "/" || url.pathname === "/index.html") {
        const html = fs.readFileSync(WEB_HTML_PATH, "utf8");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(html);
        return;
      }

      if (url.pathname === "/api/chains") {
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(
          JSON.stringify(
            CHAINS.map((c) => ({
              key: c.key,
              id: c.id,
              name: c.name,
              nativeSymbol: c.nativeSymbol,
            }))
          )
        );
        return;
      }

      if (url.pathname === "/api/explain") {
        const tx = url.searchParams.get("tx")?.trim();
        if (!tx) {
          res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
          res.end(JSON.stringify({ error: "Missing required ?tx= query parameter" }));
          return;
        }
        const chain = url.searchParams.get("chain")?.trim() || undefined;
        const rpcUrl = url.searchParams.get("rpc")?.trim() || undefined;
        const offline = url.searchParams.get("offline") === "1";

        const result = await explainTransaction(tx, { chain, rpcUrl, offline });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify(result));
        return;
      }

      res.writeHead(404, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: "Not found" }));
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: message }));
    }
  });
}

export function startWebServer(port = 3000): Promise<http.Server> {
  return new Promise((resolve) => {
    const server = createWebServer();
    server.listen(port, "127.0.0.1", () => {
      console.log(`tx-explain web UI running at http://127.0.0.1:${port}`);
      resolve(server);
    });
  });
}
