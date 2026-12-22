<div align="center">

<img src="assets/bob.png" width="110" alt="Bob" />
<img src="assets/noga.png" width="110" alt="Noga" />

# Bob & Noga

**A pixel-art assistant who lives on your Windows desktop.**

He strolls above the taskbar, drinks his coffee, reads you the morning briefing,<br/>
and goes home to his own little apartment when you're back on the desktop.

![Windows](https://img.shields.io/badge/Windows-10%20%2F%2011-0078D6)
![Electron](https://img.shields.io/badge/Electron-33-47848F?logo=electron&logoColor=white)
![Speaks](https://img.shields.io/badge/speaks-Egyptian%20Arabic-C8102E)

<img src="docs/house-day.png" width="49%" alt="Bob's house in the daytime" />
<img src="docs/house-night.png" width="49%" alt="Bob's house at night" />

</div>

---

## Install

1. Download `Bob-Noga-Setup-<version>.exe` from [Releases](../../releases/latest).
2. Run it. Nothing else needs to be installed first.
3. Pick **Bob** or **Noga**, then add your name, city and a free Gemini key.

> The installer isn't code-signed, so Windows SmartScreen may show a warning.

## What he does

| | |
|---|---|
| 🎙️ **Voice** | Talk to him with `Ctrl+Shift+Space`. He answers out loud, plays music, opens apps and takes notes. |
| ☕ **Morning briefing** | Weather, matches, news and important mail, told like a friend would, with a card for whatever he's talking about. |
| 🎵 **Music** | Spotify, YouTube Music and SoundCloud links, mixed in the same playlist. Ask for a mood and he builds a mix. |
| ⚽ **Match day** | Wears your team's shirt, shows the live score and calls the goals. |
| 📧 **Email** | Points out what matters and writes reply drafts. He never sends anything himself. |
| 🔎 **Search** | Files on every drive as you type, Gemini answers, and YouTube results inside his bubble. |
| ⏰ **Reminders & memory** | "Remind me at 5 to call Mina." He also remembers what you tell him about yourself. |
| 🖥️ **Your screen** | Summarizes what's open, answers questions about it, and manages windows. |
| 🍅 **Focus mode** | Pomodoro sessions, and he complains if you open YouTube. |
| 🎮 **Gaming mode** | Notices a game, closes background apps, and stays out of the way until you're done. |
| 🤖 **Claude** | Hands bigger research tasks to Claude Code, read-only, and only after you approve each one. |

He also keeps sticky notes, tracks currency, gold and stock prices, warns you before subscriptions renew, spots free games, and reminds you to drink water.

### The house

When no apps are open, the wallpaper becomes Bob's isometric apartment. He cooks, works, reads, sleeps and plays ball with Bondok, his golden retriever. The light follows the time of day, the window shows your real weather, and the speakers move with your music. Click anything in the room and he walks over to it.

### Noga

Noga has her own look, voice and home: a blush-toned apartment with two white ducks. Her briefing swaps football for beauty, art, music, coffee and a painting of the day.

## Shortcuts

| Keys | Action |
|---|---|
| `Ctrl+Shift+Space` | Talk to Bob |
| `Ctrl+Alt+D` | Dictate into any app (press again to stop) |
| `Ctrl+Alt+T` | Dictate and translate |
| `Ctrl+Alt+P` | Rewrite the selected prompt to be shorter and clearer |

## Run from source

Needs [Node.js](https://nodejs.org).

```powershell
npm install
npm start
```

The first run creates `config.json` from `config.example.json`.

| Command | What it does |
|---|---|
| `npm run shortcuts` | Adds desktop, Start menu and startup shortcuts |
| `npm run dist` | Builds the full installer into `dist/` |
| `npm run update` | Builds a small update for existing installs |
| `node dev/serve.js` | Serves the browser preview at `localhost:5179/dev/preview.html` |

## Keys

Football, news, weather and free games work without any key. The rest is optional:

| Feature | Setting | Where to get it |
|---|---|---|
| Voice and Gemini answers | `gemini.apiKey` | [Google AI Studio](https://aistudio.google.com/apikey) (free) |
| Claude chat | `anthropic.apiKey` | [Claude Console](https://console.anthropic.com) |
| Gmail | App Password | [Google Account](https://myaccount.google.com/apppasswords) |
| Spotify | `spotify.clientId` | [Spotify for Developers](https://developer.spotify.com) (Premium needed for playback control) |
| YouTube Music search | `youtube.apiKey` | [Google Cloud Console](https://console.cloud.google.com), YouTube Data API v3 |

For Spotify, set the redirect URI to `http://127.0.0.1:8888/callback`.

## Privacy

Settings, passwords and memory stay on your PC in `config.json` and `data/`. Neither is part of this repo or the installer. When you use an online feature, what it needs is sent to that service, such as Gemini for voice.
