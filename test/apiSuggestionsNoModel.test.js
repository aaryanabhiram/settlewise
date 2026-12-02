// The suggestion routes on a server started WITHOUT a language model (no OLLAMA_URL): the
// application must work exactly the same, with the plain rules answering.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";

import { startApiTest, stopApiTest, createGroupViaApi } from "./apiHarness.js";

let running;

before(async () => {
  running = await startApiTest(); // no aiClient
}, { timeout: 600000 });

after(async () => {
  await stopApiTest(running);
});

test("without a model, category suggestions come from the keyword rules and say so", async () => {
  const { group } = await createGroupViaApi(running.call, "Trip", ["Bela"]);
  const path = `/groups/${group.id}/suggestions/category`;
  const cases = [
    ["Dinner at Zomato", "Food"],
    ["Uber to airport", "Travel"],
    ["Hotel", "Stay"],
    ["something unusual", "Other"],
  ];
  for (const [description, expected] of cases) {
    const response = await running.call("POST", path, { description });
    assert.equal(response.status, 200, response.text);
    assert.deepEqual(response.body, { category: expected, source: "fallback" }, description);
  }
});

test("without a model, a sentence is drafted by the plain parser, and the draft can be turned into an expense the server accepts", async () => {
  const { group, ids } = await createGroupViaApi(running.call, "Trip", ["Bela", "Chirag"]);
  const response = await running.call("POST", `/groups/${group.id}/suggestions/draft`, { text: "Hotel 3,000 with Bela" });
  assert.equal(response.status, 200, response.text);
  const draft = response.body;
  assert.equal(draft.source, "fallback");
  assert.equal(draft.amountText, "3000");
  assert.equal(draft.category, "Stay");
  assert.deepEqual(draft.participantIds, [ids[0], ids[1]]);

  // what the form would send after the person presses "Add expense": an equal split of the draft
  const created = await running.call("POST", `/groups/${group.id}/expenses`, {
    description: draft.description,
    payerId: draft.payerId,
    totalPaise: 300000,
    shares: [{ memberId: ids[0], amountPaise: 150000 }, { memberId: ids[1], amountPaise: 150000 }],
    category: draft.category,
  });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.body.category, "Stay");
});
