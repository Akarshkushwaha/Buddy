# Buddy

A 3D character who lives on your Windows desktop, plans your day and talks to you in eleven languages.

![Buddy stands on a jetty and says: Hi! I am Buddy. And who are you?](docs/first-meeting.png)

I kept forgetting my own projects for days at a time. To-do apps didn't help, because I had to remember to open them. Buddy is
already on the screen: he sits on my windows, tells me what to do next, and I answer him by talking.

**[Download for Windows](https://github.com/Akarshkushwaha/Buddy/releases/latest)** (Windows 10 or 11)

## What you can say to him

| You say | He does |
| --- | --- |
| "What should I do now?" | Picks one task and tells you why |
| "कल Priya को invoice भेजना है" | Adds the task for tomorrow and answers in Hindi |
| "Move the demo to Monday and open Ledgerline in VS Code" | Both |
| "Plan my day, I only have two hours" | Fits your tasks around your classes and calls |

Press `Ctrl+Alt+J` and speak, or turn on "Hey Buddy". `Ctrl+Alt+D` types what you say into any app, and `Ctrl+Alt+Q` turns a quick
line of text into tasks, events and notes. `Esc` stops him.

If you allow it, he can also click and type in the app in front of you. He asks before he sends, buys or deletes anything.

## Your projects are a town

![The town at dusk, with one building for each project](docs/town.png)

Every project is a building. Finished tasks become floors, and open ones are scaffolding. A late project gets a warning lamp, and one you
have neglected gathers ivy. Press `Ctrl+Alt+R` to visit.

![The Today sheet beside the town: the next task and the rest of the day](docs/today.png)

## How it works

```mermaid
flowchart LR
  mic[Microphone] --> saaras["Saaras v4<br>speech to text"]
  saaras --> llm["Sarvam 105B<br>chooses tools"]
  llm <--> tools["Tasks, plans, notes, apps"]
  tools <--> db[(SQLite)]
  llm --> bulbul["Bulbul v4 Flash<br>text to speech"]
  bulbul --> speaker[Speaker]
```

Speech, language and voice run on [Sarvam](https://www.sarvam.ai) models, called from [`sarvam.ts`](src/main/ai/sarvam.ts) and
[`providers.ts`](src/main/ai/providers.ts). Sarvam's Dictate handles typing by voice. The rest is Electron, React, three.js and
TypeScript.

Some decisions that shaped the code:

- **The model never does the arithmetic.** It may choose the order of your tasks, but [`planner.ts`](src/main/planner.ts) works out the
  times, so a plan cannot overlap a meeting. Without a model, planning falls back to rules.
- **The model never decides what is safe.** When he works in another app it only proposes steps.
  [`rules.ts`](src/main/hands/rules.ts) allows each one, asks you, or refuses it.
- **"Hey Buddy" is heard on your computer.** No sound is sent anywhere until he hears his name.
- **He keeps talking when a service fails.** Another provider with a key takes over, and so does a voice that runs offline.

## Setup

The installer is not signed, so Windows may warn you: choose **More info**, then **Run anyway**. Buddy tells you about new versions
and installs them when you click **Update now**.

He asks for an AI key when you first meet. A [Sarvam key](https://indus.sarvam.ai/key-management) gives him everything above. A free
[Groq key](https://console.groq.com/keys) also works for listening and thinking, and [Gemini](https://aistudio.google.com/apikey) and
[Claude](https://platform.claude.com/settings/keys) keys for thinking. Without a key, tasks, notes, projects and reminders still work, but you
cannot talk to him.

To build it yourself, with [Node.js 24](https://nodejs.org):

```bash
git clone https://github.com/Akarshkushwaha/Buddy.git
cd Buddy
npm install
npm run models   # his offline voice and ears, about 150 MB
npm run dev
```

`npm run dist` builds the installer. [CONTRIBUTING.md](CONTRIBUTING.md) has the tests and checks.

## Privacy

There is no account and no Buddy server. Tasks, notes and activity are in a SQLite file on your computer, and API keys are encrypted by
Windows. What you say, and what he needs to answer it, goes to the AI provider you chose. [What Buddy stores and sends](docs/privacy.md)
has the details, including what he sends when he works in your apps.

## Limits

- Windows only, and reminders need the computer to be on.
- Longer plans can take Sarvam 105B 10 to 20 seconds.
- He recognises banking pages, password managers and private windows by name, so watch him while he uses your apps.

## License

[MIT](LICENSE). The downloaded models have their own licences: [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) (offline voice,
OpenRAIL-M, which forbids uses such as impersonation; pass the same limits on if you share a build),
[Zipformer keyword spotter](https://github.com/k2-fsa/sherpa-onnx) (Apache 2.0) and [Silero VAD](https://github.com/snakers4/silero-vad) (MIT).

Buddy replaced Recon, an earlier web dashboard of mine. None of its code is used here.
