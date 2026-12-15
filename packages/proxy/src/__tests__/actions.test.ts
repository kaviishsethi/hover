import { Hono } from "hono";
import { expect, it } from "vitest";
import { registerActions } from "../routes/actions.js";
import type { CutService } from "../services/pumpfun.js";
import type { JupiterClient } from "../services/jupiter.js";
import type { Resolver } from "../services/resolver.js";

type CutData = { isPumpFun: boolean; verdictLabel: string; summary: string };
const PUMP_MINT = "59nYYr112HXsjrS1qm4Y8Rj7UJYLeaT5P9YR7e4fpump";

function appWith(cut: Partial<CutData>) {
  const app = new Hono<{ Bindings: object }>();
  const resolver = { resolveLookup: async () => ({ token: { address: PUMP_MINT, symbol: "smpl", imageUrl: null },
    verdictTitle: "New and risky", verdictSubtitle: "Under a week old." }) } as unknown as Resolver;
  const cutService = { getCut: async () => cut } as unknown as CutService;
  registerActions(app, () => ({ resolver, jupiter: {} as JupiterClient, cut: cutService }));
  return app;
}

it("leads a pump.fun coin's Blink with The Cut, as the card does", async () => {
  const app = appWith({ isPumpFun: true, verdictLabel: "Cashed out as it fell", summary: "Dev cashed out $4.5K · −93% from peak" });
  const body = await (await app.request(`/api/actions/buy/${PUMP_MINT}`)).json();
  expect(body.description).toMatch(/^The Cut: Cashed out as it fell\. Dev cashed out \$4\.5K · −93% from peak\. Data by CoinGecko API/);
});

it("falls back to the token verdict when there is no Cut", async () => {
  const app = appWith({ isPumpFun: false, verdictLabel: "Too early", summary: "" });
  const body = await (await app.request(`/api/actions/buy/${PUMP_MINT}`)).json();
  expect(body.description).toMatch(/^New and risky\. Under a week old\./);
});
