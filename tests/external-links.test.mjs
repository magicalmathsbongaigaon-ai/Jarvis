import { test } from "node:test";
import assert from "node:assert/strict";
import { getLaunchTarget, openWebsite } from "../src/lib/external-links.ts";

test("mobile app links contain a fixed Android package and a website fallback", () => {
  const target = getLaunchTarget("https://www.youtube.com/watch?v=test", "Android Chrome");
  assert.equal(target.appName, "YouTube");
  assert.match(target.appUrl, /^intent:\/\/www.youtube.com\/watch\?v=test#Intent;/);
  assert.ok(target.appUrl.includes("package=com.google.android.youtube;"));
  assert.ok(target.appUrl.includes("S.browser_fallback_url=" + encodeURIComponent(target.webUrl)));
});

test("iPhone uses universal links, desktop and generic sites use websites", () => {
  assert.equal(getLaunchTarget("https://www.instagram.com/", "iPhone Safari").appUrl, "https://www.instagram.com/");
  assert.equal(getLaunchTarget("https://www.instagram.com/", "Windows Chrome").appUrl, undefined);
  assert.equal(getLaunchTarget("https://psgamezonee.driveanywhere.in/", "Android").appUrl, undefined);
  assert.equal(getLaunchTarget("https://youtube.com.evil.test/", "Android").appUrl, undefined);
});

test("untrusted schemes, credentials, and fragment package injection are rejected or contained", () => {
  for (const url of ["javascript:alert(1)", "intent://evil", "data:text/html,hello", "https://user:secret@youtube.com/"]) {
    assert.equal(getLaunchTarget(url, "Android"), null);
  }
  const target = getLaunchTarget("https://youtube.com/#Intent;package=evil;end", "Android");
  assert.equal((target.appUrl.match(/#Intent;/g) || []).length, 1);
  assert.ok(!target.appUrl.includes("package=evil"));
});

test("Google search does not accidentally get a Maps launch intent", () => {
  assert.equal(getLaunchTarget("https://www.google.com/search?q=hello", "Android").appUrl, undefined);
  assert.equal(getLaunchTarget("https://www.google.com/maps/search/Bongaigaon", "Android").appName, "Google Maps");
});

test("installed/mobile Jarvis opens a website without any popup call", () => {
  let navigated;
  const mode = openWebsite("https://psgamezonee.driveanywhere.in/", {
    mobile: true,
    openBlank() { assert.fail("Mobile voice navigation cannot depend on popups"); },
    navigate(url) { navigated = url; },
  });
  assert.equal(mode, "same-window");
  assert.equal(navigated, "https://psgamezonee.driveanywhere.in/");
});

test("blocked desktop popups fall back to navigation", () => {
  let navigated;
  assert.equal(openWebsite("https://example.org", { mobile: false, openBlank: () => null, navigate: (url) => { navigated = url; } }), "same-window");
  assert.equal(navigated, "https://example.org/");
});

test("desktop popup loses opener before an external page loads", () => {
  const tab = { opener: {}, location: { replace(url) { assert.equal(tab.opener, null); assert.equal(url, "https://example.org/"); } }, close() {} };
  assert.equal(openWebsite("https://example.org", { mobile: false, openBlank: () => tab, navigate() { assert.fail("Opened tab should not trigger a duplicate navigation"); } }), "tab");
});
