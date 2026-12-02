import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { originalSettings } from "../src/lib/sandbox-loadouts.ts";
const origin = process.env.TEST_ORIGIN || "http://localhost:3000";
const endpoint = `${origin}/api/sandbox/notes`;
const cookie = (response) => response.headers.get("set-cookie")?.split(";")[0];

test("API isolates guests, rejects cross-origin writes, and allows owner review", async () => {
  const a = await fetch(endpoint);
  const aCookie = cookie(a);
  const b = await fetch(endpoint);
  const bCookie = cookie(b);
  assert.notEqual(aCookie, bCookie);
  assert.match(a.headers.get("cache-control"), /no-store/);
  const headers = {
    Origin: origin,
    Cookie: aCookie,
    "Content-Type": "application/json",
  };
  const payload = {
    project: "ttoa",
    version: "v1",
    text: "Automated privacy check",
    x: 0.1,
    y: 0.1,
  };
  const denied = await fetch(endpoint, {
    method: "POST",
    headers: { ...headers, Origin: "https://other.example" },
    body: JSON.stringify(payload),
  });
  assert.equal(denied.status, 403);
  const posted = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  assert.equal(posted.status, 201);
  const { note } = await posted.json();
  assert.equal(note.version, "v1");
  try {
    const own = await (
      await fetch(endpoint, { headers: { Cookie: aCookie } })
    ).json();
    assert.ok(own.notes.some((item) => item.id === note.id));
    const other = await (
      await fetch(endpoint, { headers: { Cookie: bCookie } })
    ).json();
    assert.ok(!other.notes.some((item) => item.id === note.id));
    const setVisibility = (visibility, cookieValue = aCookie) =>
      fetch(endpoint, {
        method: "PATCH",
        headers: { ...headers, Cookie: cookieValue },
        body: JSON.stringify({ id: note.id, visibility }),
      });
    assert.equal((await setVisibility("public", bCookie)).status, 404);
    assert.equal((await setVisibility("public")).status, 200);
    const publicRead = await (
      await fetch(endpoint, { headers: { Cookie: bCookie } })
    ).json();
    assert.equal(
      publicRead.notes.find((item) => item.id === note.id)?.visibility,
      "public",
    );
    const edit = (text, cookieValue = aCookie) =>
      fetch(endpoint, {
        method: "PATCH",
        headers: { ...headers, Cookie: cookieValue },
        body: JSON.stringify({ id: note.id, text }),
      });
    assert.equal((await edit("Someone else's edit", bCookie)).status, 404);
    assert.equal((await edit("界".repeat(1000))).status, 200);
    for (const text of ["   ", "x".repeat(1001), false])
      assert.equal((await edit(text)).status, 400);
    const edited = await edit("  Updated comment  ");
    assert.equal(edited.status, 200);
    const updatedNote = (await edited.json()).note;
    assert.equal(updatedNote.text, "Updated comment");
    assert.equal(updatedNote.version, "v1");
    assert.equal(updatedNote.visibility, "public");
    const afterEdit = await (
      await fetch(endpoint, { headers: { Cookie: bCookie } })
    ).json();
    assert.equal(
      afterEdit.notes.find((item) => item.id === note.id).text,
      "Updated comment",
    );
    assert.equal((await setVisibility("private", bCookie)).status, 404);
    const attach = {
      id: note.id,
      x: 0.4,
      y: 0.6,
      anchor: {
        space: "prototype",
        selector: "#target",
        offsetX: 0.5,
        offsetY: 0.25,
        documentX: 120,
        documentY: 500,
      },
    };
    assert.equal(
      (
        await fetch(endpoint, {
          method: "PATCH",
          headers: { ...headers, Cookie: bCookie },
          body: JSON.stringify(attach),
        })
      ).status,
      404,
    );
    assert.equal(
      (
        await fetch(endpoint, {
          method: "PATCH",
          headers,
          body: JSON.stringify(attach),
        })
      ).status,
      200,
    );
    const attachedRead = await (
      await fetch(endpoint, { headers: { Cookie: aCookie } })
    ).json();
    assert.deepEqual(
      attachedRead.notes.find((item) => item.id === note.id).anchor,
      attach.anchor,
    );
    assert.equal(
      (
        await fetch(endpoint, {
          method: "PATCH",
          headers,
          body: JSON.stringify({
            id: note.id,
            x: 0.2,
            y: 0.3,
            anchor: { space: "canvas" },
          }),
        })
      ).status,
      200,
    );
    assert.equal((await setVisibility("friends")).status, 400);
    assert.equal((await setVisibility("private")).status, 200);
    const privateRead = await (
      await fetch(endpoint, { headers: { Cookie: bCookie } })
    ).json();
    assert.ok(!privateRead.notes.some((item) => item.id === note.id));
    const update = { id: note.id, x: 0.6, y: 0.3 };
    const forbiddenMove = await fetch(endpoint, {
      method: "PATCH",
      headers: { ...headers, Cookie: bCookie },
      body: JSON.stringify(update),
    });
    assert.equal(forbiddenMove.status, 404);
    const moved = await fetch(endpoint, {
      method: "PATCH",
      headers,
      body: JSON.stringify(update),
    });
    assert.equal(moved.status, 200);
    const persisted = await (
      await fetch(endpoint, { headers: { Cookie: aCookie } })
    ).json();
    assert.equal(persisted.notes.find((item) => item.id === note.id).x, 0.6);
    assert.equal(persisted.notes.find((item) => item.id === note.id).y, 0.3);
    assert.deepEqual(
      persisted.notes.find((item) => item.id === note.id).anchor,
      { space: "canvas" },
    );
    const invalidMove = await fetch(endpoint, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ ...update, x: 2 }),
    });
    assert.equal(invalidMove.status, 400);
    const forbiddenDelete = await fetch(`${endpoint}?id=${note.id}`, {
      method: "DELETE",
      headers: { Origin: origin, Cookie: bCookie },
    });
    assert.equal(forbiddenDelete.status, 404);
    const environment = await readFile(
      new URL("../.env.local", import.meta.url),
      "utf8",
    );
    const key = environment.match(/^SANDBOX_OWNER_KEY=(.+)$/m)?.[1].trim();
    assert.ok(key, "Local owner key is configured");
    const login = await fetch(`${endpoint}/owner`, {
      method: "POST",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ key }),
    });
    assert.equal(login.status, 200);
    const ownerCookie = cookie(login);
    const review = await (
      await fetch(endpoint, {
        headers: { Cookie: `${bCookie}; ${ownerCookie}` },
      })
    ).json();
    assert.equal(review.owner, true);
    assert.ok(review.notes.some((item) => item.id === note.id));
    assert.ok(review.notes.every((item) => !("author" in item)));
    const forged = await (
      await fetch(endpoint, {
        headers: { Cookie: `${bCookie}; ${ownerCookie}x` },
      })
    ).json();
    assert.equal(forged.owner, false);
    assert.ok(!forged.notes.some((item) => item.id === note.id));
  } finally {
    const removed = await fetch(`${endpoint}?id=${note.id}`, {
      method: "DELETE",
      headers: { Origin: origin, Cookie: aCookie },
    });
    assert.equal(removed.status, 204);
  }
});

test("loadout suggestions retain their settings privately and reject invalid loadouts", async () => {
  const guest = await fetch(endpoint),
    guestCookie = cookie(guest);
  const headers = {
    Origin: origin,
    Cookie: guestCookie,
    "Content-Type": "application/json",
  };
  const payload = {
    project: "ttoa",
    version: "v1",
    text: "QA loadout suggestion",
    x: 0.5,
    y: 0.5,
    visibility: "private",
    context: { kind: "loadout-suggestion", settings: originalSettings },
  };
  const invalid = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify({
      ...payload,
      context: { kind: "loadout-suggestion", settings: {} },
    }),
  });
  assert.equal(invalid.status, 400);
  const result = await fetch(endpoint, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
  });
  assert.equal(result.status, 201);
  const { note } = await result.json();
  try {
    const own = await (
      await fetch(endpoint, { headers: { Cookie: guestCookie } })
    ).json();
    assert.deepEqual(
      own.notes.find((item) => item.id === note.id).context.settings,
      originalSettings,
    );
    const other = await (await fetch(endpoint)).json();
    assert.ok(!other.notes.some((item) => item.id === note.id));
  } finally {
    await fetch(`${endpoint}?id=${note.id}`, { method: "DELETE", headers });
  }
});
