import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Hono } from "hono";

export interface DemoRouteOptions {
  sandboxDir: string;
  isLive: () => boolean;
}

export function registerDemoRoutes<E extends { Bindings: object }>(
  app: Hono<E>,
  { sandboxDir, isLive }: DemoRouteOptions,
): void {
  const readAsset = (file: string): string | null => {
    try {
      return readFileSync(resolve(sandboxDir, file), "utf8");
    } catch {
      return null;
    }
  };

  const serveIndex = () => {
    const html = readAsset("index.html");
    if (html === null) {
      return new Response(
        "Hover demo assets are not built yet. Run: npm run build:sandbox --workspace=@app/extension",
        { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } },
      );
    }
    const mode = isLive() ? "live" : "offline";
    const meta = `<meta name="hover-proxy-mode" content="${mode}">`;
    const body = html.includes("</head>") ? html.replace("</head>", `  ${meta}\n</head>`) : `${meta}\n${html}`;
    return new Response(body, {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-cache",
      },
    });
  };

  app.get("/", () => serveIndex());
  app.get("/index.html", () => serveIndex());
  app.get("/sandbox.js", () => {
    const js = readAsset("sandbox.js");
    if (js === null) return new Response("Not found", { status: 404 });
    return new Response(js, {
      headers: {
        "Content-Type": "text/javascript; charset=utf-8",
        "Cache-Control": "no-cache",
      },
    });
  });
}
