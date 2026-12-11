import { test } from "node:test";
import assert from "node:assert/strict";
import { handleDelete, type DeleteDeps } from "./handler.ts";

function deps() {
  const done: string[] = [];
  const d: DeleteDeps = {
    async authUser(t) { return t === "tok" ? "auth-1" : null; },
    async userForAuth(a) { return a === "auth-1" ? "user-1" : null; },
    async deleteUserRow(id) { done.push(`row:${id}`); },
    async deleteAuthUser(id) { done.push(`auth:${id}`); },
  };
  return { d, done };
}
const req = (body: unknown, token: string | null = "tok") =>
  new Request("http://x", { method: "POST", headers: token ? { authorization: `Bearer ${token}` } : {}, body: JSON.stringify(body) });

test("deletes the Sola row first, then the sign-in account", async () => {
  const { d, done } = deps();
  const res = await handleDelete(req({ confirm: "DELETE" }), d);
  assert.equal(res.status, 200);
  assert.deepEqual(done, ["row:user-1", "auth:auth-1"]);
});

test("does nothing without the exact confirmation or a valid sign-in", async () => {
  for (const [body, token] of [[{}, "tok"], [{ confirm: "delete" }, "tok"], [{ confirm: "DELETE" }, null], [{ confirm: "DELETE" }, "bad"]] as const) {
    const { d, done } = deps();
    const res = await handleDelete(req(body, token), d);
    assert.ok(res.status === 400 || res.status === 401);
    assert.deepEqual(done, []);
  }
});
