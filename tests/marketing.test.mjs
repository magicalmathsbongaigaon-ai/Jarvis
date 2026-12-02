import { test } from "node:test";
import assert from "node:assert/strict";
import { harness } from "./harness.mjs";

function setup({ failedPublish = false, scopes = ["instagram_business_basic", "instagram_business_content_publish", "instagram_business_manage_messages"] } = {}) {
  let generation = 0, containers = 0, publishes = 0, reads = 0;
  const h = harness({ modules: { "./gemini": { generateGamezonePost: async () => { generation++; return { title: "YOUR SQUAD. YOUR SESSION.", subtitle: "Bring your friends. Plan your next PS5 session.", caption: "Ready for your next session? Book online. #Bongaigaon #PSGameZone" }; } } }, fetch: async (url, init) => {
    assert.equal(init.headers.Authorization, "Bearer private-ig-token");
    assert.equal(new URL(url).hostname, "graph.instagram.com");
    assert.equal(new URL(url).searchParams.has("access_token"), false);
    if (String(url).endsWith("/123/media")) { containers++; const body = new URLSearchParams(init.body); assert.match(body.get("image_url"), /^https:\/\/jarvis-yyuy.vercel.app\/api\/instagram\/media\?token=/); return Response.json({ id: "456" }); }
    if (String(url).endsWith("/123/media_publish")) { publishes++; return failedPublish ? Response.json({ error: { code: 2 } }, { status: 503 }) : Response.json({ id: "789" }); }
    if (String(url).includes("/123/conversations")) { reads++; assert.equal(init.method, "GET"); return Response.json({ data: [{ id: "conversation", messages: { data: [{ id: "m1", message: "How do I book?", from: { id: "customer", username: "gamer" } }] } }] }); }
    return Response.json({ status_code: "FINISHED" });
  } });
  const marketing = h.load("src/lib/marketing.ts"), instagram = h.load("src/lib/instagram.ts"), actions = h.load("src/lib/actions.ts");
  return { ...h, marketing, instagram, actions, connect: () => instagram.saveInstagramConnection({ token: "private-ig-token", accountId: "123", username: "ps_gamezonee", expires: Date.now() + 40 * 86400000, refreshedAt: Date.now(), scopes }), get counts() { return { generation, containers, publishes, reads }; } };
}
test("daily preparation is opt-in, creates one draft per IST day, and never posts", async () => {
  const app = setup(); assert.equal((await app.marketing.prepareMarketingDraft(true)).skipped, true);
  const store = app.load("src/lib/durable-store.ts"); await store.atomicDocument("marketing", app.marketing.emptyMarketing, (state) => { state.dailyEnabled = true; });
  await Promise.allSettled([app.marketing.prepareMarketingDraft(true), app.marketing.prepareMarketingDraft(true)]);
  await app.marketing.prepareMarketingDraft(true);
  assert.equal((await app.marketing.readMarketing()).drafts.length, 1);
  assert.deepEqual(app.counts, { generation: 1, containers: 0, publishes: 0, reads: 0 });
});
test("edited previews invalidate old image tickets and publishing approvals", async () => {
  const app = setup(); await app.connect(); const { draft } = await app.marketing.prepareMarketingDraft();
  const token = await app.actions.proposeAction({ kind: "instagram", args: { id: draft.id, revision: 1, accountId: "123" } });
  const ticket = new URL(app.marketing.marketingMediaUrl(draft, "https://jarvis.test", "owner@test.invalid")).searchParams.get("token");
  assert.equal((await app.marketing.mediaDraft(ticket)).id, draft.id);
  await app.load("src/lib/durable-store.ts").atomicDocument("marketing", app.marketing.emptyMarketing, (state) => app.marketing.editDraft(state, draft.id, 1, { ...draft, caption: "An updated caption" }));
  await assert.rejects(app.marketing.mediaDraft(ticket), /changed/);
  await assert.rejects(app.actions.executeApproved(token), /changed/);
  assert.equal(app.counts.publishes, 0); assert.equal(app.counts.containers, 0);
});
test("parallel approvals with different tokens publish a draft only once", async () => {
  const app = setup(); await app.connect(); const { draft } = await app.marketing.prepareMarketingDraft();
  const first = await app.actions.proposeAction({ kind: "instagram", args: { id: draft.id, revision: 1, accountId: "123" } });
  const second = await app.actions.proposeAction({ kind: "instagram", args: { id: draft.id, revision: 1, accountId: "123" } });
  assert.equal(app.counts.containers, 0);
  const results = await Promise.allSettled([app.actions.executeApproved(first), app.actions.executeApproved(second)]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1, results.map((result) => result.reason?.message).join("; "));
  assert.equal(app.counts.containers, 1); assert.equal(app.counts.publishes, 1);
  assert.equal((await app.marketing.readMarketing()).drafts[0].status, "published");
});
test("an uncertain publish is never automatically retried", async () => {
  const app = setup({ failedPublish: true }); await app.connect(); const { draft } = await app.marketing.prepareMarketingDraft();
  for (let attempt = 0; attempt < 2; attempt++) { const token = await app.actions.proposeAction({ kind: "instagram", args: { id: draft.id, revision: 1, accountId: "123" } }); await assert.rejects(app.actions.executeApproved(token)); }
  assert.equal(app.counts.publishes, 1); assert.equal((await app.marketing.readMarketing()).drafts[0].status, "uncertain");
});
test("Instagram tokens are encrypted at rest, absent from dashboard responses and DM reads never write", async () => {
  const app = setup(); await app.connect(); assert.equal([...app.state.values.values()].some((value) => String(value).includes("private-ig-token")), false);
  const route = app.load("src/app/api/instagram/route.ts"); const response = await route.GET({ nextUrl: new URL("https://jarvis.test/api/instagram") }); assert.equal(response.status, 200); assert.equal((await response.text()).includes("private-ig-token"), false);
  assert.equal((await app.instagram.readInstagramInbox())[0].messages.data[0].message, "How do I book?");
  assert.equal(app.counts.containers + app.counts.publishes, 0);
});
test("missing message permission and anonymous scheduler calls fail before external calls", async () => {
  const app = setup({ scopes: ["instagram_business_basic"] }); await app.connect(); await assert.rejects(app.instagram.readInstagramInbox(), /permission/); assert.equal(app.counts.reads, 0);
  const route = app.load("src/app/api/instagram/run/route.ts"); assert.equal((await route.GET({ headers: { get: () => "" } })).status, 401);
  app.state.session = null; const api = app.load("src/app/api/instagram/route.ts"); assert.equal((await api.GET({ nextUrl: new URL("https://jarvis.test/api/instagram") })).status, 401);
});
test("another signed-in user cannot read or approve the owner's marketing drafts", async () => {
  const app = setup(); await app.connect(); const { draft } = await app.marketing.prepareMarketingDraft();
  app.state.session = { ...app.state.session, email: "friend@example.com" };
  assert.equal((await app.marketing.readMarketing()).drafts.length, 0);
  const route = app.load("src/app/api/instagram/route.ts");
  const request = new Request("https://jarvis.test/api/instagram", { method: "POST", body: JSON.stringify({ mode: "proposal", id: draft.id, revision: 1 }) });
  assert.equal((await route.POST(request)).status, 401);
  assert.equal(app.counts.publishes, 0);
});
test("changing the connected Instagram account invalidates an already reviewed publishing target", async () => {
  const app = setup(); await app.connect(); const { draft } = await app.marketing.prepareMarketingDraft();
  const token = await app.actions.proposeAction({ kind: "instagram", args: { id: draft.id, revision: 1, accountId: "123" } });
  await app.instagram.saveInstagramConnection({ token: "replacement-token", accountId: "999", username: "ps_gamezonee", expires: Date.now() + 40 * 86400000, refreshedAt: Date.now(), scopes: ["instagram_business_content_publish"] });
  await assert.rejects(app.actions.executeApproved(token), /account changed/); assert.equal(app.counts.containers, 0);
});
test("post image is a valid Instagram-compatible JPEG and user text cannot inject SVG markup", async () => {
  const h = harness(), marketing = h.load("src/lib/marketing.ts"), renderer = h.load("src/lib/marketing-image.ts");
  const draft = { brand: marketing.defaultBrand(), title: '<script>test</script>', subtitle: 'Book & play "today"', caption: "Caption" };
  const svg = renderer.marketingSvg(draft); assert.equal(svg.includes("<script>"), false); assert.match(svg, /&amp;/);
  const buffer = await renderer.renderMarketingImage(draft), sharp = (await import("sharp")).default;
  const info = await sharp(buffer).metadata(); assert.equal(info.format, "jpeg"); assert.equal(info.width, 1080); assert.equal(info.height, 1080);
});
