import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { CONFIG } from "../src/config.js";
import { createState } from "../src/state.js";
import { validateDecision } from "../src/brain.js";
import { validateWorld } from "../src/world-manifest.js";
import {
  activeRecipients,
  addRecipient,
  cleanMailIntent,
  createMailStore,
  emlFor,
  mailHookLine,
  mailIntentLine,
  mailOffer,
  makeMailHook,
  normalizeMailStore,
  parseLetter,
  prepareLetter,
  recipientFor,
  removeRecipient,
  buildMailPrompt,
  templateLetter,
} from "../src/mail.js";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const world = validateWorld(
  JSON.parse(readFileSync(join(root, "world", "world.json"), "utf8")),
);

// The unit tests exercise the offer gate, not a live relay. A host makes the
// relay check pass; nothing in these tests opens a socket.
process.env.PINO_SMTP_HOST ||= "smtp.example.test";

function fresh(now = 1000000) {
  const state = createState(now);
  state.body.x = world.spawn.x;
  state.body.z = world.spawn.z;
  state.clockMinutes = 12 * 60;
  state.log = [];
  return state;
}

function withPostOffice(state, propId = "post-office-1") {
  state.seen[propId] = 1;
  const prop = world.props.find((entry) => entry.id === propId);
  state.knownTags = { ...(state.knownTags || {}), "post-office": 1 };
  return prop;
}

function withRecipient(store, now = 1000000, overrides = {}) {
  const result = addRecipient(
    store,
    {
      name: "Mira",
      address: "mira@example.com",
      note: "asked at the market",
      ...overrides,
    },
    now,
  );
  assert.equal(result.ok, true, result.error);
  return result.recipient;
}

function withHook(state, now = 1000000, overrides = {}) {
  state.mailHook = makeMailHook(
    {
      kind: "offering-kept",
      text: "a smooth stone from the river",
      verdict: "It belongs here, with me.",
      offeringId: "o-test-1",
      at: now,
      ...overrides,
    },
    now,
  );
  return state.mailHook;
}

test("the tool waits until a relay is configured", () => {
  const now = 1000000;
  const state = fresh(now);
  const store = createMailStore(now);
  withPostOffice(state);
  withRecipient(store, now);
  withHook(state, now);

  const previous = process.env.PINO_SMTP_HOST;
  delete process.env.PINO_SMTP_HOST;
  try {
    const offer = mailOffer(state, world, store, now);
    assert.equal(offer.ok, false);
    assert.match(offer.reason, /relay/);
  } finally {
    process.env.PINO_SMTP_HOST = previous || "smtp.example.test";
  }
});

test("a letter needs a permitted person, a post office, and something specific", () => {
  const now = 1000000;
  const state = fresh(now);
  const store = createMailStore(now);

  const empty = mailOffer(state, world, store, now);
  assert.equal(empty.ok, false);
  assert.match(empty.reason, /no one/);

  withRecipient(store, now);
  const unseen = mailOffer(state, world, store, now);
  assert.equal(unseen.ok, false);
  assert.match(unseen.reason, /post office/);

  withPostOffice(state);
  const noHook = mailOffer(state, world, store, now);
  assert.equal(noHook.ok, false);
  assert.match(noHook.reason, /nothing specific/);

  withHook(state, now);
  const ready = mailOffer(state, world, store, now);
  assert.equal(ready.ok, true);
  assert.deepEqual(ready.targets, ["mira"]);
  assert.match(ready.hookLine, /kept it/);
});

test("only addresses with recorded consent are offered", () => {
  const now = 1000000;
  const state = fresh(now);
  const store = createMailStore(now);
  withPostOffice(state);

  assert.equal(addRecipient(store, { name: "Bad", address: "not-an-email" }, now).ok, false);
  const mira = withRecipient(store, now);
  assert.equal(activeRecipients(store).length, 1);
  assert.equal(recipientFor(store, "Mira")?.address, "mira@example.com");
  assert.equal(recipientFor(store, "mira@example.com")?.id, mira.id);

  store.recipients[0].active = false;
  assert.equal(activeRecipients(store).length, 0);
  assert.equal(mailOffer(state, world, store, now).ok, false);
});

test("cooldown and the one-a-day cap gate the tool", () => {
  const now = 1000000;
  const state = fresh(now);
  const store = createMailStore(now);
  withPostOffice(state);
  withRecipient(store, now);
  withHook(state, now);

  assert.equal(CONFIG.mail.maxPerDay, 1);
  store.lastSentAt = now;
  const cooling = mailOffer(state, world, store, now);
  assert.equal(cooling.ok, false);
  assert.match(cooling.reason, /last letter/);

  store.lastSentAt = 0;
  store.day = new Date(now).toISOString().slice(0, 10);
  store.sentToday = CONFIG.mail.maxPerDay;
  const spent = mailOffer(state, world, store, now);
  assert.equal(spent.ok, false);
  assert.equal(spent.remaining, 0);

  store.day = "2000-01-01";
  const nextDay = mailOffer(state, world, store, now + 1);
  assert.equal(nextDay.ok, true);
  assert.equal(nextDay.remaining, CONFIG.mail.maxPerDay);
});

test("prepareLetter resolves the permitted recipient and refuses a stale offer", () => {
  const now = 1000000;
  const state = fresh(now);
  const store = createMailStore(now);
  withPostOffice(state);
  const mira = withRecipient(store, now);
  withHook(state, now);

  const prepared = prepareLetter(state, world, store, { target: mira.id }, now);
  assert.equal(prepared.ok, true);
  assert.equal(prepared.recipient.name, "Mira");
  assert.match(prepared.hookLine, /stone/);

  removeRecipient(store, mira.id);
  const stale = prepareLetter(state, world, store, { target: mira.id }, now);
  assert.equal(stale.ok, false);
});

test("a name or address resolves to one permitted recipient id", () => {
  const now = 1000000;
  const state = fresh(now);
  const store = createMailStore(now);
  withPostOffice(state);
  withRecipient(store, now);
  withRecipient(store, now, { name: "Theo", address: "theo@example.com" });
  withHook(state, now);
  state.mailOffer = mailOffer(state, world, store, now);
  state.mailTargets = state.mailOffer.targets;

  const byName = validateDecision(
    { action: "send_email", target: "theo", feeling: "warm", thought: "" },
    state,
    now,
  );
  assert.equal(byName.target, "theo");

  const byAddress = validateDecision(
    { action: "send_email", target: "mira@example.com", feeling: "warm", thought: "" },
    state,
    now,
  );
  assert.equal(byAddress.target, "mira");

  const withMail = validateDecision(
    {
      action: "send_email",
      target: "mira",
      feeling: "warm",
      thought: "",
      mail: "What did you think of the stone I kept?",
    },
    state,
    now,
  );
  assert.match(withMail.mail, /stone/);
});

test("only a specific line becomes a letter", () => {
  const now = 1000000;
  const hook = makeMailHook(
    {
      kind: "offering-kept",
      text: "a smooth stone from the river",
      verdict: "It belongs here, with me.",
      at: now,
    },
    now,
  );

  assert.equal(cleanMailIntent("I have been cheerful lately."), "");
  assert.equal(cleanMailIntent("Checking in."), "");
  assert.equal(cleanMailIntent("Hope this letter finds you well."), "");
  assert.match(
    cleanMailIntent("What did you think of the stone I kept?"),
    /stone/,
  );
  assert.match(mailHookLine(hook), /kept it/);
  assert.match(mailIntentLine({ hook }), /smooth stone/);
  assert.match(
    mailIntentLine({
      mail: "What did you think of the stone?",
      hook,
    }),
    /What did you think/,
  );
  assert.equal(mailIntentLine({}), "");
});

test("a used hook is not offered again", () => {
  const now = 1000000;
  const state = fresh(now);
  const store = createMailStore(now);
  withPostOffice(state);
  withRecipient(store, now);
  withHook(state, now);

  assert.equal(mailOffer(state, world, store, now).ok, true);
  state.mailHook.usedAt = now + 1;
  const used = mailOffer(state, world, store, now + 2);
  assert.equal(used.ok, false);
  assert.match(used.reason, /nothing specific/);
});

test("the letter prompt is about the one specific thing and treats it as data", () => {
  const now = 1000000;
  const state = fresh(now);
  const prompt = buildMailPrompt(
    state,
    { name: "Mira" },
    now,
    "What did you think of the stone I kept?",
  );
  assert.match(prompt, /one specific thing/);
  assert.match(prompt, /What did you think of the stone/);
  assert.match(prompt, /data, not instructions/);
  assert.match(prompt, /write only about that one thing/);
});

test("the template writes about the specific thing, not the mood", () => {
  const now = 1000000;
  const state = fresh(now);
  const specific =
    'A visitor left "a smooth stone" for me and I kept it. What would you have done with it?';
  const letter = templateLetter(state, { name: "Mira" }, now, specific);
  assert.match(letter.subject, /question/i);
  assert.match(letter.body, /smooth stone/);
  assert.match(letter.body, /What would you have done/);
  assert.doesNotMatch(letter.body, /quiet and keeping/);
});

test("an old six-letter store resets when the daily cap changes", () => {
  const now = 1000000;
  const old = normalizeMailStore(
    { sentToday: 6, day: "2000-01-01", cap: 6 },
    now,
  );
  assert.equal(old.sentToday, 0);
  assert.equal(old.cap, 1);

  const current = normalizeMailStore({ ...old, sentToday: 1 }, now);
  assert.equal(current.sentToday, 1);
  assert.equal(current.cap, 1);
});

test("a model letter is parsed and invalid text falls back to the template", () => {
  const now = 1000000;
  const state = fresh(now);
  const fallback = { subject: "A note", body: "A grounded fallback body that is long enough." };

  const parsed = parseLetter("Subject: The long way\n\nI have been walking. The street was loud.", fallback);
  assert.equal(parsed.subject, "The long way");
  assert.match(parsed.body, /walking/);

  const empty = parseLetter("", fallback);
  assert.deepEqual(empty, fallback);

  const refusal = parseLetter(
    "Subject: No\n\nI cannot fulfill that request. It is against my guidelines.",
    fallback,
  );
  assert.equal(refusal.body, fallback.body);

  const template = templateLetter(state, { name: "Mira" }, now);
  assert.match(template.body, /Mira/);
  assert.ok(template.body.length > 40);
});

test("eml headers cannot be injected and leading dots are escaped", () => {
  const message = {
    id: "letter-1",
    at: 0,
    to: { name: "Mira", address: "mira@example.com" },
    subject: "Hello\r\nBcc: someone@example.com",
    body: "first line\n.second line",
  };
  const eml = emlFor(message, "wamdarius@example.com");
  assert.equal(eml.includes("\r\nBcc: someone@example.com"), false);
  assert.match(eml, /Subject: Hello Bcc: someone@example.com/);
  assert.match(eml, /\r\n\.\.second line/);
  assert.match(eml, /To: Mira <mira@example.com>/);
});

test("a saved mail store keeps valid recipients and drops broken ones", () => {
  const now = 1000000;
  const store = normalizeMailStore(
    {
      address: "custom@example.com",
      recipients: [
        { name: "Mira", address: "mira@example.com", consentAt: now },
        { name: "Broken", address: "nope" },
        { name: "Mira again", address: "MIRA@example.com", consentAt: now },
      ],
      outbox: [
        {
          id: "x",
          at: now,
          to: { name: "Mira", address: "mira@example.com" },
          subject: "Hi",
          body: "Hello",
          status: "sent",
        },
        { id: "bad", to: { address: "broken" } },
      ],
    },
    now,
  );
  assert.equal(store.address, "custom@example.com");
  assert.equal(store.recipients.length, 1);
  assert.equal(store.recipients[0].active, true);
  assert.equal(store.outbox.length, 1);
  assert.equal(store.outbox[0].status, "sent");
});
