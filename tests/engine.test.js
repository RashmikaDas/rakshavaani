const test = require("node:test");
const assert = require("node:assert");
const E = require("../public/js/engine.js");
const data = require("../public/data/cases.json");

const run = (inputs, lang = "en") => {
  let s = E.createSession(lang), t = 1000;
  for (const i of inputs) s = E.step(s, data, i, (t += 1000));
  return s;
};
const say = (text) => ({ text, confidence: 0.9 });
const tap = (choice) => ({ choice });
const next = tap("next");

test("Hindi, Hinglish and English sentences open the right case", () => {
  const cases = [
    ["बच्चे पर गरम चाय गिर गई", "burn"], ["bachche pe garam chai gir gayi, burn ho gaya", "burn"],
    ["my son spilled hot tea on his arm", "burn"], ["my finger got cut with a knife", "cut"], ["उँगली कट गई", "cut"],
    ["naak se khoon aa raha hai", "nosebleed"], ["नाक से खून आ रहा है", "nosebleed"], ["he has a nosebleed", "nosebleed"],
    ["dadu behosh ho gaye", "cardiac_drowning"], ["वह साँस नहीं ले रहा", "cardiac_drowning"],
    ["he is choking on a peanut", "choking"], ["garm chai gir gayi", "burn"],
    ["moch aa gayi", "sprain"], ["he twisted his ankle", "sprain"], ["a bee stung me", "sting"],
    ["मधुमक्खी ने काट लिया", "sting"], ["kaanta chubh gaya", "splinter"], ["a splinter in my finger", "splinter"],
    ["snake bite on his leg", "snake_scorpion"], ["बिच्छू ने काट लिया", "snake_scorpion"]
  ];
  for (const [text, id] of cases) assert.strictEqual(E.matchCase(text, data).id, id, text);
});

test("serious always beats minor", () => {
  assert.strictEqual(E.matchCase("it is a cut but he is bleeding heavily", data).id, "severe_bleeding");
  assert.strictEqual(E.matchCase("burn and he is not breathing", data).id, "cardiac_drowning");
  assert.strictEqual(E.matchCase("बहुत खून बह रहा है कट गया", data).tier, "serious");
});

test("short or unrelated words do not match", () => {
  assert.strictEqual(E.matchCase("the cat sat", data), null);
  assert.strictEqual(E.matchCase("hello how are you", data), null);
  assert.strictEqual(E.matchCase("he swallowed some blood", data), null); // not poisoning
});

test("commands in Hindi and English", () => {
  const exp = { "haan": "yes", "हाँ": "yes", "yes please": "yes", "nahi": "no", "नहीं": "no", "ho gaya": "next", "हो गया": "next",
    "done": "next", "dobara": "repeat", "दोबारा": "repeat", "ruko": "pause", "रुको": "pause", "dheere": "slower", "धीरे": "slower", "112": "emergency", "call ambulance": "emergency" };
  for (const [text, c] of Object.entries(exp)) assert.strictEqual(E.command(text), c, text);
  assert.strictEqual(E.command("ghee laga du"), null);
});

test("first aid starts at once: no confirmation, no questions before the first step", () => {
  const s = run([say("garam chai gir gayi")]);
  assert.strictEqual(s.phase, "steps");
  const v = E.view(s, data);
  assert.strictEqual(v.ask, false);
  assert.match(v.prompt, /Move away from the heat/);
});

test("no minor case asks more than 2 quick checks, and never first", () => {
  for (const c of data.minor) {
    assert.ok(!c.steps[0].ask, c.id + " must start with an action");
    assert.ok(c.steps.filter((s) => s.ask).length <= 2, c.id + " has too many questions");
  }
});

test("burn: cooling starts first, one quick check, then the rest; 20 minute timer", () => {
  let s = run([say("garam chai gir gayi"), next]);       // step 0 done
  let v = E.view(s, data);
  assert.strictEqual(v.timer, 1200);
  s = E.step(s, data, next, 9000);                          // cooling step done -> the quick check
  v = E.view(s, data);
  assert.strictEqual(v.ask, true);
  s = E.step(s, data, tap("no"), 10000);
  for (let i = 0; i < 4; i++) s = E.step(s, data, next, 11000 + i);
  assert.strictEqual(s.phase, "summary");
  const sum = E.view(s, data).summary;
  assert.strictEqual(sum.stepsDone.length, 6);
  assert.strictEqual(sum.emergencyOffered, false);
});

test("burn red flag adds the hospital banner and the steps carry on", () => {
  const s = run([say("burn"), next, next, tap("yes")]);
  assert.strictEqual(s.phase, "steps");
  const v = E.view(s, data);
  assert.ok(v.banner && v.refer.length === 1);
  assert.match(v.prompt, /take off rings/);
});

test("cut: heavy bleeding answer escalates; deep wound answer refers", () => {
  let s = run([say("kat gaya"), next, tap("yes")]);
  assert.strictEqual(s.phase, "emergency");
  assert.strictEqual(s.caseId, "severe_bleeding");
  s = run([say("kat gaya"), next, tap("no"), next, tap("yes")]);
  assert.strictEqual(s.phase, "steps");
  assert.ok(E.view(s, data).banner);
});

test("serious phrase goes straight to the call screen, with the call line spoken first", () => {
  const s = run([say("he is choking")]);
  assert.strictEqual(s.phase, "emergency");
  const v = E.view(s, data);
  assert.strictEqual(v.lines.length, 2);
  assert.match(v.prompt, /^Call 108 or 112 now\./);
});

test("a serious phrase in the middle of first aid jumps to the call screen", () => {
  const s = run([say("garam chai gir gayi"), next, say("he is not breathing")]);
  assert.strictEqual(s.phase, "emergency");
  assert.strictEqual(s.caseId, "cardiac_drowning");
});

test("swallowing blood during a nosebleed does not trigger poisoning", () => {
  const s = run([say("naak se khoon"), say("he swallowed some blood")]);
  assert.strictEqual(s.phase, "steps");
});

test("low confidence or no match twice shows the icon grid; an icon tap starts the steps", () => {
  let s = run([{ text: "garam chai", confidence: 0.3 }]);
  assert.strictEqual(s.phase, "start");
  assert.strictEqual(E.view(s, data).retry, true);
  s = E.step(s, data, say("blah blah"), 5000);
  assert.strictEqual(s.phase, "unsure");
  const v = E.view(s, data);
  assert.ok(v.choices.includes("burn") && v.choices.includes("other"));
  assert.strictEqual(E.step(s, data, tap("case:burn"), 6000).phase, "steps");
  assert.strictEqual(E.step(s, data, tap("case:other"), 6000).phase, "emergency");
});

test("ghee warning appears during steps, and 'hot oil' alone does not warn", () => {
  let s = run([say("garam chai gir gayi")]);
  s = E.step(s, data, say("ghee laga du?"), 9000);
  assert.match(E.view(s, data).warning, /No\./);
  assert.strictEqual(s.phase, "steps");
  assert.strictEqual(E.view(run([say("hot oil spilled on his hand")]), data).warning, null);
  assert.ok(E.view(run([say("घी लगा दूँ")], "hi"), data).warning.includes("नहीं"));
});

test("slower, repeat and pause", () => {
  let s = run([say("garam chai gir gayi")]);
  s = E.step(s, data, say("dheere"), 9000); assert.strictEqual(s.rate, 0.7);
  s = E.step(s, data, say("dobara"), 9500); assert.strictEqual(s.step, 0);
  s = E.step(s, data, say("ruko"), 9800); assert.strictEqual(s.paused, true);
});

test("sprain, sting and splinter checks", () => {
  let s = run([say("he twisted his ankle"), next]);
  assert.strictEqual(E.view(s, data).ask, true);
  s = E.step(s, data, tap("no"), 9000);
  assert.strictEqual(E.view(s, data).timer, 1200);
  s = run([say("a bee stung me"), next, tap("yes")]);
  assert.strictEqual(s.caseId, "allergic");
  s = run([say("a splinter in my finger"), next, tap("yes")]);
  assert.ok(E.view(s, data).banner);
});

test("natural answers work: extra words are fine and the first command wins", () => {
  const atCheck = () => run([say("garam chai gir gayi"), next, next]);
  assert.strictEqual(E.view(atCheck(), data).ask, true);
  for (const yes of ["yes it's done", "Yes, it is", "haan ji", "yeah right", "यस इट्स डन", "हाँ जी"]) {
    const s = E.step(atCheck(), data, say(yes), 9000);
    assert.strictEqual(s.refer.length, 1, "yes: " + yes);
  }
  for (const no of ["no", "no, none of those", "nahi", "नहीं है", "no yes"]) {
    const s = E.step(atCheck(), data, say(no), 9000);
    assert.strictEqual(s.refer.length, 0, "no: " + no);
    assert.strictEqual(s.step, 3, "moved on: " + no);
  }
  const stay = E.step(atCheck(), data, say("done"), 9000);   // 'done' is not an answer to a yes/no question
  assert.strictEqual(stay.step, 2); assert.strictEqual(stay.retry, true);
  for (const ok of ["yes it's done", "okay", "ho gaya theek hai", "हो गया ठीक है", "done"]) {
    const s = E.step(run([say("garam chai gir gayi")]), data, say(ok), 9000);
    assert.strictEqual(s.step, 1, "next: " + ok);
  }
});

test("the burn quick check is a short list with a hint, spoken in full", () => {
  const v = E.view(run([say("garam chai gir gayi"), next, next]), data);
  assert.strictEqual(v.items.length, 5);
  assert.match(v.speech, /bigger than the person's hand/);
  assert.match(v.hint, /yes, no, or repeat/);
  assert.match(E.view(run([say("garam chai gir gayi")]), data).hint, /done/);
  assert.match(E.view(E.createSession("en"), data).hint, /spilled hot tea/);
});

test("echo filter: ignores the app's own sentences, never a natural answer", () => {
  const spoken = E.view(run([say("garam chai gir gayi"), next, next]), data).speech + " Say yes, no, or repeat.";
  for (const echo of ["is any of these true say yes if any no if none", "it is deep white black or leathery skin", "say yes no or repeat", "the burn is bigger than the person's hand"])
    assert.strictEqual(E.looksLikeEcho(echo, spoken), true, echo);
  for (const ok of ["yes", "no", "yes it's done", "yes it is", "no none of those", "haan ji", "yes yes", "repeat please", "वह छोटा बच्चा है"])
    assert.strictEqual(E.looksLikeEcho(ok, spoken), false, ok);
});

test("data integrity: every string has English and Hindi; every target exists", () => {
  const has = (o, where) => assert.ok(o && o.en && o.hi, "missing en/hi at " + where);
  for (const [k, v] of Object.entries(data.ui)) has(v, "ui." + k);
  for (const c of data.serious) {
    has(c.title, c.id + ".title");
    assert.ok(c.hold.en.length > 0 && c.hold.en.length === c.hold.hi.length, c.id + " hold lengths");
    if (c.id !== "other") assert.ok(c.keywords.length > 0, c.id + " keywords");
  }
  for (const c of data.minor) {
    has(c.title, c.id + ".title"); has(c.doctor, c.id + ".doctor");
    assert.ok(c.keywords.length > 0 && c.steps.length > 0, c.id);
    c.steps.forEach((st, i) => {
      if (st.ask) {
        has(st.ask.q, c.id + ".ask" + i);
        if (st.ask.items) assert.strictEqual(st.ask.items.en.length, st.ask.items.hi.length, c.id + " items");
        if (st.ask.yes.escalate) assert.ok(data.serious.some((x) => x.id === st.ask.yes.escalate), "bad escalate target");
        if (st.ask.yes.refer) has(st.ask.yes.refer, c.id + ".refer" + i);
      } else has(st.text, c.id + ".step" + i);
      if (st.timer) assert.ok(Number.isInteger(st.timer) && st.timer > 0);
    });
    if (c.myths) has(c.myths.reply, c.id + ".myths");
  }
});

test("every serious screen shows a call prompt in both languages", () => {
  for (const lang of ["en", "hi"]) for (const c of data.serious) {
    const v = E.view(run([tap("case:" + c.id)], lang), data);
    assert.strictEqual(v.phase, "emergency");
    assert.ok(v.banner && v.lines.length > 0, c.id + " " + lang);
  }
});
