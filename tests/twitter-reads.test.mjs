import { registerHooks } from "node:module";
import assert from "node:assert/strict";
import test from "node:test";

const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === "next/server") {
      return { shortCircuit: true, url: "data:text/javascript,export const NextResponse = Response, NextRequest = Request" };
    }
    if (name === "@/lib/twitter-read") {
      return { shortCircuit: true, url: new URL("../src/lib/twitter-read.ts", import.meta.url).href };
    }
    return next(name, context);
  },
});
const { GET } = await import("../src/app/api/twitter/proxy/route.ts");
const { updateTrendscreenStats } = await import("../src/lib/updateStats.ts");
hooks.deregister();

const id = "1890000000000000011";
const post = "https://x.com/example/status/" + id;
const proxy = (value) => GET({
  headers: new Headers(),
  nextUrl: new URL("https://app.example/api/twitter/proxy?tweet_id=" + encodeURIComponent(value)),
});

function fixture(t, tweets, key = "new") {
  const original = process.env;
  process.env = { ...original, X_POST_ORIGIN: "https://read.example/", X_POST_KEY: key,
    NEXT_PUBLIC_TWITTERAPI_BEARER_TOKEN: "legacy", INTERNAL_API_TOKEN: "fake" };
  t.after(() => { process.env = original; });
  return t.mock.method(globalThis, "fetch", async (_url, init) =>
    Response.json(init.method === "POST" ? {} : { tweets })
  );
}

test("both readers select the requested ID rather than the first or the sum", async t => {
  const request = fixture(t, [{ id: "99", likeCount: 100 }, { id, likeCount: 5 }]);
  const result = await proxy(id);
  assert.deepEqual((await result.json()).tweets, [{ id, likeCount: 5 }]);
  await updateTrendscreenStats("screen", [post]);
  assert.equal(request.mock.callCount(), 3);
  for (const call of request.mock.calls.slice(0, 2)) {
    const [url, init] = call.arguments;
    assert.equal(String(url), "https://read.example/twitter/tweets?tweet_ids=" + id);
    assert.equal(new Headers(init.headers).get("X-API-Key"), "new");
    assert.equal(init.redirect, "error");
  }
  const body = JSON.parse(request.mock.calls[2].arguments[1].body);
  assert.equal(body.stats[0].likes, 5);
});

test("a missing ID triggers client fallback and no zero-valued update", async t => {
  const request = fixture(t, []);
  assert.equal((await proxy(id)).status, 404);
  await updateTrendscreenStats("screen", [post]);
  assert.equal(request.mock.callCount(), 2);
});

test("a partial pair and multiple IDs cannot trigger a paid lookup", async t => {
  const request = fixture(t, [], "");
  assert.equal((await proxy(id)).status, 503);
  await updateTrendscreenStats("screen", [post]);
  process.env.X_POST_KEY = "new";
  assert.equal((await proxy("42,43")).status, 400);
  assert.equal(request.mock.callCount(), 0);
});

test("legacy 410 need not have a JSON body", async t => {
  const request = fixture(t, [], "");
  process.env.X_POST_ORIGIN = "";
  request.mock.mockImplementation(async () => new Response("Gone", { status: 410 }));
  assert.equal((await proxy(id)).status, 410);
  assert.equal(new URL(request.mock.calls[0].arguments[0]).origin, "https://api.twitterapi.io");
});
