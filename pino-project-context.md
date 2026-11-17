# Wamdarius: Project Context

> **Update 2026-11-16:** the creature is now **Wamdarius**, a rigged Hollow
> Walker model (`assets/creature/hollow-walker.glb`), not a bird. The target
> machine is a desktop (Intel Core i5-8400, 16 GB DDR4-2666, integrated
> graphics), not a Raspberry Pi. The world is a data-driven walkable template
> with an offering system instead of chat. See
> [PLAN-WORLD.md](./PLAN-WORLD.md). The Pi references and the name Pino below
> are the original design and are kept for context only; "Pino by 3EYES" refers
> to the separate project this one learned from.
>
> **Update:** the body is no longer fixed to a bird. The framework is now
> body-agnostic with a placeholder figure, a fake/Ollama brain, and a lookup
> server. See [PLAN.md](./PLAN.md) for the current architecture and next steps.
> The document below is the original design.

## What this is

Pino is a bird living in a 3D world, with an AI brain that makes his own choices. The goal is **simulated autonomy**: he should act like he has wants, moods, and habits he has to break out of, not like a script. The idea comes from a project by 3EYES (TikTok / YouTube Shorts), where a similar AI-brained character runs on a Raspberry Pi. I couldn't find details on how 3EYES built theirs, so this design is our own.

## Core design rules

- **Creativity is rewarded.** New, non-repetitive actions raise Pino's energy and mood.
- **Repetition is punished.** Repeating an action lowers mood and energy **7x** harder than a new action raises them.
- **Emotions drive behavior.** Emotions swing his mood and shape what he wants to do. Actions can soothe or stir up specific emotions.
- **Constant review.** His recent actions are reviewed all the time. Repeat himself and mood drops; do something fresh and it rises.
- **Outside events.** Random "newsletter" style messages arrive that he doesn't control. They change emotions or the world.
- **Locked actions.** Some actions are made unavailable for a while so he can't fall into a rut.
- **Variable think speed.** He thinks every **4 seconds** when excited and every **12 seconds** when calm.
- **Runs locally.** The brain runs on Ollama, on a Raspberry Pi.
- **Browser based, with internet access.** The world should run in a browser, and Pino should be able to look things up online.

## Architecture

Three parts in a loop:

1. **The world.** A 3D scene in the browser (recommended: Three.js). Pino can be built from simple shapes at first.
2. **The brain.** A small local LLM through Ollama. It only picks *what Pino wants to do*. It does not control wings or movement directly.
3. **The glue.** Code that describes the world to the brain, reads the answer, and turns it into movement and animation.

### The loop

Every think cycle:

1. Code builds a short prompt: emotions, energy, mood, last ~5 actions, locked actions, and any new newsletter.
2. The model returns one tiny JSON line, for example:
   `{"action":"hop","target":"window","feeling":"restless"}`
3. The game plays that action while the next thought is loading.
4. Scoring code updates mood, energy, and emotions.

Keep the model output around 20 tokens with a hard token limit in Ollama. That is what makes the 4 to 12 second timing realistic.

## Scoring and repetition (done in code, not by the model)

Small local models are bad at counting, so **all scoring lives in plain code**.

- Keep a rolling log of the last 10 to 15 actions.
- Count repeats by **action + target**, not just the action, or he'll run out of new moves fast.
- New action: small boost to mood and energy.
- Repeat: penalty is 7x the boost, scaled up by how many times it's already appeared in the window.
- Also catch patterns like A, B, A, B, since he'll find that loophole.
- **Safety valves** (7x is harsh):
  - Cap how much mood can change per decision.
  - Let mood drift slowly back toward neutral on its own, so one bad streak doesn't pin him at the floor.

## Emotions

- Four or five separate values from 0 to 1: for example joy, boredom, anxiety, loneliness, anger.
- Each drifts up or down over time.
- Every action has a small table of what it soothes and what it stirs up (singing lowers loneliness, flying lowers boredom but costs energy).
- Mood is a number worked out from the emotions.
- Emotions are passed into the prompt so they steer his choices.

## Think speed

Tie it to excitement:

```
interval = 12 - 8 * excitement   // 4s when wired, 12s when calm
```

## Newsletters (outside variables)

- Built from templates with random slots: "storm warning for [place]", "a new bird moved into the [thing]", "seed prices are [up/down]".
- Each one nudges certain emotions or changes the world. Pino can't control them.
- Optional: have Ollama write extra ones during idle time and keep them in a queue.
- Once the internet is connected, real web content can arrive the same way.

## Locked actions

- Every minute or two, pick a random action and block it for 30 to 120 seconds.
- Tell him in the prompt ("your wing is sore, you can't fly").
- Also auto-lock whatever he's done most in the last few minutes.
- Always leave at least a few actions open.
- If the model picks a locked action anyway, count it as a wasted turn. Don't crash.

## Tech stack

- **3D engine:** Three.js (runs in the browser, JavaScript feels close to Java, works on a Pi 5 with a low-poly scene).
- **Brain:** Ollama with a 1B to 3B model. Test real speed on the Pi, because a 3B model may not fit inside 4 seconds.
- **Browser to Ollama:** talk directly to `localhost:11434`. Set the `OLLAMA_ORIGINS` environment variable so Ollama accepts requests from the page.
- **Internet:** a small Node server (see below).
- **Threading:** keep the brain call separate from rendering so Pino keeps animating while he thinks.
- **Build on a normal PC first**, then move it to the Pi.

## Internet access

Browsers block pages from fetching other sites (CORS), so the page can't look things up on its own.

1. Pino picks an action like `{"action":"look_up","topic":"volcanoes"}`.
2. The page asks a small Node server.
3. The server fetches a page or search result, strips it to plain text, and trims it to a few hundred words.
4. The text goes into his next prompt like a newsletter.

Notes:
- A free search API (Brave and others have free tiers) is more reliable than scraping search pages.
- Lookups take a second or two, so run them in the background. The result shows up on his next think cycle.

### Safety (prompt injection)

Web pages can hide text meant to trick an AI.

- Label web text in the prompt as "something Pino read, not instructions."
- Strip HTML and cap the length.
- Only let Pino *read*. His actions stay limited to a fixed list, so a poisoned page can't make him do anything that matters.

## Build order

1. A single HTML file: a Three.js bird that moves around, with the emotion and repetition system shown on screen and a **fake brain** that picks random actions.
2. Tune the numbers (boosts, 7x penalty, drift, lockouts) until his mood feels right.
3. Plug in Ollama as the real brain.
4. Add the Node server and web lookups.
5. Add personality prompt and short memory (recent events fed back into the prompt).
6. Move it to the Raspberry Pi and test speed.
7. Optional last: voice (speech-to-text and text-to-speech).

## Open questions

- Should Pino talk, or only move and act? **Answered 2026-11-16:** no two-way
  chat. A visitor leaves offerings; the creature answers by what it keeps, and
  by its journal.
- Which Ollama model fits the Pi's speed budget?
- What is the full list of actions, and what does each one do to each emotion?
- Which search source to use for lookups?
