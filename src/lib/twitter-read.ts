// Server-side only. Both the proxy and the background refresh read one post.
export async function readTwitterPost(id: string): Promise<Response> {
  if (!/^\d+$/.test(id)) {
    return Response.json({ error: "Expected one numeric tweet_id" }, { status: 400 });
  }

  const origin = process.env.X_POST_ORIGIN?.trim();
  const key = process.env.X_POST_KEY?.trim();
  let base = "https://api.twitterapi.io";
  let apiKey = process.env.NEXT_PUBLIC_TWITTERAPI_BEARER_TOKEN;
  if (origin || key) {
    try {
      const url = new URL(origin || "");
      if (!key || url.protocol !== "https:" || url.username || url.password ||
          url.pathname !== "/" || url.search || url.hash) {
        throw new Error("Invalid post provider");
      }
      base = url.origin;
      apiKey = key;
    } catch {
      return Response.json({ error: "Invalid X post configuration" }, { status: 503 });
    }
  }
  if (!apiKey) {
    return Response.json({ error: "X post lookup not configured" }, { status: 503 });
  }

  try {
    const response = await fetch(`${base}/twitter/tweets?tweet_ids=${id}`, {
      headers: { "X-API-Key": apiKey },
      redirect: "error",
    });
    if (!response.ok) {
      const error = response.status === 410 ? "X post endpoint retired" : "X post lookup failed";
      return Response.json({ error }, { status: response.status });
    }
    const data = await response.json();
    const tweets = Array.isArray(data?.tweets) ? data.tweets : [data?.tweets];
    const tweet = tweets.find((entry: { id?: string }) => entry?.id === id);
    if (!tweet) {
      return Response.json({ error: "Post not found" }, { status: 404 });
    }
    return Response.json({ tweets: [tweet] });
  } catch {
    return Response.json({ error: "Invalid X post response" }, { status: 502 });
  }
}
