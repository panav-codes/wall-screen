<p align="center"><img src="docs/images/logo.svg" width="112" alt="Wall screen logo"></p>
<h1 align="center">Wall screen</h1>
<p align="center">Turn a spare iPad into an always-on calendar you can talk to.</p>

![The screen on a Wednesday morning, with a large clock, the current block and the whole week](docs/images/day.png)

I saw a wall calendar in a shop for more than $400. I went home without it, remembered I had an iPad nobody was using, and built this with Claude instead.

It shows your Google Calendar as a week drawn to scale, with a clock you can read from across the room. When the day changes, you say so: "I'm taking a two hour break", and the calendar moves.

## Try it in ten seconds

Download the repo and open `public/index.html` in a browser. It shows a made-up week, with nothing to install and no accounts. Tap the mark at the bottom left and type or say "taking a two hour break".

## What it does

- **Now, next and the week.** The current block is orange, and the solid part shrinks as time runs out. Grey blocks are your routine, black ones are what's different this week.
- **Changes by voice.** Tap the mark, or say "Hey Claude". Breaks, "I'm done early", "push focus to 3" and "undo" all work.
- **Asks before it disrupts anything.** If a change runs into another block, you get two or three ways to handle it. Nothing is saved until you pick.
- **Counts your hours.** Past blocks are what you did, so the calendar is also the timesheet. Tap a day, then Show hours.
- **Answers questions,** including ones that need a web search, such as the weather.
- **Goes dark at night.** The screen turns black and the microphone turns off, 10 pm to 5 am unless you change it.

| A change that runs into something | Held upright |
|---|---|
| ![Two choices for a break that overlaps a focus block](docs/images/choices.png) | ![The same screen in portrait](docs/images/upright.png) |

## What you need

| | Used for | Cost |
|---|---|---|
| A tablet | The screen. Built and used on an iPad | One you already have |
| Google account | Your calendar | Free |
| Cloudflare account | Hosting, speech to text, the spoken voice | The free plan is enough to start. Its daily AI allowance covers about 3,600 spoken characters, or 20 minutes of listening |
| Claude API key | Understanding what you said | Pay as you go: $4 per million tokens in, $20 out, and $10 per 1,000 web searches |

Prices were checked in December 2026. Look them up again before you rely on them: [Claude](https://platform.claude.com/docs/en/about-claude/pricing), [Cloudflare](https://developers.cloudflare.com/workers-ai/platform/pricing/). Without a Claude key, the calendar, breaks, "I'm done" and undo still work.

## Set it up

About half an hour, once. Follow **[docs/SETUP.md](docs/SETUP.md)**, and read **[docs/DOS-AND-DONTS.md](docs/DOS-AND-DONTS.md)** first. It's short, and it has what I learned building mine.

## How it works

```
 tablet (public/)  ──►  your Cloudflare Worker (src/worker.js)  ──►  Google Calendar
   clock, week,            sign-in, limits, safety rules         ──►  Claude
   microphone                                                    ──►  Workers AI: speech to text, voice
```

- Google Calendar is the only copy of your schedule. The screen reads it every minute and writes straight back to it.
- Claude only says which change you meant. Ordinary code in `public/app.js` works out what moves, so the result is predictable and can be undone.
- "Hey Claude" is recognised on the tablet itself.
- There's no build step and no framework. `public/config.js` is the one file you edit.

## Privacy and safety

**What leaves the tablet**
- Recordings go to Cloudflare to be turned into text, only after you tap or it hears "Hey Claude". It can mishear, and then a few seconds of sound go too. Recordings aren't saved by this app.
- When you ask for something it can't handle by itself, Claude gets your words, the titles and times of blocks from yesterday to a week ahead, your hour totals and the last few things said.
- Fonts load from Google Fonts.

**What is stored,** all in your own Cloudflare account: your Google sign-in token (encrypted), your Google account id, the voice you picked, daily counts, and a note of which features worked on the tablet. No event titles and no recordings.

**What it won't do**
- Let anyone in except the one address you set.
- Change an event that has other people on it, or a whole repeating series. The server checks this, not just the page.
- Send invitations or notifications.
- Spend without limit. There are daily caps on Claude, listening and speaking.

Anyone in the room can talk to it and read it. Treat it like a paper calendar on the wall.

## Status

A personal project, shared as it is. My own copy runs on one iPad. This public version is the same screen, tidied up so that others can use it: it passes its tests on a computer, but it hasn't been set up from scratch on a tablet yet. If a step in the guide is wrong, please open an issue.

Known limits: English only, one person, the primary calendar only, Monday to Friday in the week view, and the iPad asks for the microphone each time the page is opened.

Run the tests with `npm install`, `npx playwright install chromium`, then `npm test`. They use stand-ins for Google and Claude, so they cost nothing.

## Credits

- Built with [Claude](https://claude.com). This is an independent project, not made or endorsed by Anthropic. Claude is a trademark of Anthropic. The logo and the mark on the screen are original to this project.
- Wake word: [hey-claude](https://huggingface.co/gdiamos/hey-claude) (Apache 2.0) on [openWakeWord](https://github.com/dscripka/openWakeWord), through [openwakeword-wasm-browser](https://www.npmjs.com/package/openwakeword-wasm-browser) and [ONNX Runtime Web](https://www.npmjs.com/package/onnxruntime-web) (both MIT). openWakeWord licenses its own pre-trained models for **non-commercial use** (CC BY-NC-SA 4.0). This repo contains none of these files. Your Worker downloads them, so check the terms before any commercial use.
- Typeface: [Archivo](https://fonts.google.com/specimen/Archivo).

The code is under the [MIT License](LICENSE).
