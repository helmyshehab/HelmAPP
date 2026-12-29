import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { loadAccountDeletion, submitAccountDeletion } from "../lib/api/account-deletion";
import { supportEmailHref } from "../lib/help/contact";
import { loginRedirectUrl, safeNextPath } from "../lib/auth/paths";

test("public support only links a configured email and encodes its subject", () => {
  assert.equal(
    supportEmailHref(" help@helm.example ", "Account deletion & access"),
    "mailto:help@helm.example?subject=Account%20deletion%20%26%20access",
  );
  assert.equal(supportEmailHref(undefined, "Support"), null);
  assert.equal(supportEmailHref("help@helm.example?bcc=other@example.net", "Support"), null);
});

test("web sign-in returns the traveler to the deletion request", () => {
  const login = new URL(loginRedirectUrl("/account-deletion/request"), "https://helm.example");
  assert.equal(login.pathname, "/login");
  assert.equal(safeNextPath(login.searchParams.get("next")), "/account-deletion/request");
});

test("account deletion reads state and requests review using only the session token", async (t) => {
  const token = "traveler-fixture-token";
  const request = { requestedAt: "2027-01-01T12:00:00.000Z", status: "pending" };
  const calls: Array<{ method?: string; path?: string; authorization?: string; body: string }> = [];
  let hasRequest = false;
  const api = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    calls.push({ method: req.method, path: req.url, authorization: req.headers.authorization, body });
    res.setHeader("Content-Type", "application/json");
    if (req.headers.authorization !== "Bearer " + token) {
      res.writeHead(401).end(JSON.stringify({ message: "internal error detail" }));
    } else if (req.method === "POST") {
      hasRequest = true;
      res.writeHead(202).end(JSON.stringify(request));
    } else {
      res.end(JSON.stringify({ request: hasRequest ? request : null }));
    }
  });
  await new Promise<void>((resolve) => api.listen(0, "127.0.0.1", resolve));
  t.after(() => { api.close(); });
  const address = api.address();
  assert.ok(address && typeof address !== "string");
  const previousApi = process.env.NEXT_PUBLIC_API_BASE_URL;
  process.env.NEXT_PUBLIC_API_BASE_URL = "http://127.0.0.1:" + address.port;
  t.after(() => {
    if (previousApi === undefined) delete process.env.NEXT_PUBLIC_API_BASE_URL;
    else process.env.NEXT_PUBLIC_API_BASE_URL = previousApi;
  });

  assert.equal(await loadAccountDeletion(token), null);
  assert.deepEqual(await submitAccountDeletion(token), request);
  assert.deepEqual(await submitAccountDeletion(token), request);
  assert.deepEqual(await loadAccountDeletion(token), request);
  await assert.rejects(submitAccountDeletion("another-session"), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.doesNotMatch(error.message, /internal error detail/);
    return true;
  });
  assert.deepEqual(calls.map(({ method }) => method), ["GET", "POST", "POST", "GET", "POST"]);
  assert.ok(calls.every(call => call.path === "/v1/customer/profile/deletion" && call.body === ""));
  assert.ok(calls.slice(0, 4).every(call => call.authorization === "Bearer " + token));
});
