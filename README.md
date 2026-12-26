# Buddy

A small 3D character who lives on your Windows desktop. He climbs your windows, listens to you, and gets things done: he plans
your day, keeps track of your projects, takes notes, reminds you, and can work in your apps when you let him.

![Buddy stands on a jetty and says: Hi! I am Buddy. And who are you?](docs/first-meeting.png)

## What he does

- **Listens and answers** (`Ctrl+Alt+J`, a click on him, or "Hey Buddy" if you turn that on). "What should I do now?", "move the demo
  to Monday and open Ledgerline in VS Code", "play the next song". He does it and tells you out loud.
- **Speaks your language.** With a Sarvam key: Hindi, Hinglish, English, Bengali, Gujarati, Kannada, Malayalam, Marathi, Odia, Punjabi,
  Tamil and Telugu. Say "कल Priya को invoice भेजना है" and it becomes a task for tomorrow. He answers the way you spoke.
- **Lives on your desktop.** He sits on your windows, moves along with them, and naps when you are away. Drag him where you want him.
- **Plans your day.** One thing to do now, with the reason, and the rest of the day around your classes and calls. When you fall
  behind, one click plans the rest again.
- **Shows your projects as a town.** Every project is a building. Finished tasks are floors, the rest is scaffolding, late projects
  have a warning lamp, and forgotten ones gather ivy. The light follows the time of day.
- **Works in your apps**, when you turn it on. He can fill in a form, write a reply or change a setting in the window in front. He asks
  before he sends, buys, deletes, saves or changes anything.
- **Types for you** (`Ctrl+Alt+D`). Speak in any app and the cleaned-up text is typed, without the "um"s.
- **Takes anything down** (`Ctrl+Alt+Q`). Type "demo on Friday, finish the README before that, gym every morning at 7" and it becomes
  tasks, events and notes.
- **Reminds you.** A morning plan, check-ins, reminders before anything with a set time, and an evening review.
- **Shows where your time went**, by project and app.

`Ctrl+Alt+R` opens the town. `Esc` stops him, and so does using the keyboard or clicking while he works in an app.

![The town at dusk, with one building for each project](docs/town.png)

![The Today sheet beside the town: the next task and the rest of the day](docs/today.png)

## Built on Sarvam

| Sarvam model | What it does in Buddy | Code |
| --- | --- | --- |
| **Saaras v4** | His ears: everything you say to him, with your project names as key terms | [`sarvam.ts`](src/main/ai/sarvam.ts) |
| **Sarvam 105B** | His brain: understands the request, uses the tools that change tasks, plans, notes and apps, and answers | [`providers.ts`](src/main/ai/providers.ts) |
| **Bulbul v4 Flash** | His voice: a child's, the same one in all eleven languages, with a second to choose from | [`sarvam.ts`](src/main/ai/sarvam.ts) |
| **Dictate** | Typing by voice in any app: drops the "um"s, and when you correct yourself keeps only the correction | [`sarvam.ts`](src/main/ai/sarvam.ts) |

What you say goes from the microphone to Saaras and then to Sarvam 105B, which can use several tools in turn. Bulbul speaks the answer in
short pieces, so he starts talking before all of it has been made. When Sarvam cannot be reached, another provider with a key and the
voice on your computer take over.

## Install

Download **Buddy-Setup** from the [latest release](https://github.com/Akarshkushwaha/Buddy/releases/latest) and open it. You need Windows 10
or 11. The installer is not signed, so Windows may show a warning first: choose "More info" and then "Run anyway". He tells you when there is
a new version, and installs it when you click "Update now".

To build it yourself you need [Node.js 24](https://nodejs.org) and Git:

```bash
git clone https://github.com/Akarshkushwaha/Buddy.git
cd Buddy
npm install
npm run dist
```

Then run the installer in `dist`. The first build downloads about 150 MB for his voice and ears. To try him without installing, run
`npm run models` once and then `npm run dev`.

Buddy asks for an AI key when you first meet. A [Sarvam key](https://indus.sarvam.ai/key-management) covers everything: understanding
you, thinking and speaking, in all his languages. A free [Groq key](https://console.groq.com/keys) also understands speech, and then his
voice is made on your computer. [Gemini](https://aistudio.google.com/apikey) and [Claude](https://platform.claude.com/settings/keys) keys also
work, and he switches to the next one when a provider is busy or out of quota. Without a key you still have tasks, planning by rules,
notes, projects and reminders, but you cannot talk to him.

## Your data

- Everything is stored in one SQLite file in `%APPDATA%\Buddy`. There is no account and no server.
- **Microphone.** It is open only while he listens to you, unless you turn on "Hey Buddy". Then it stays open, and your computer
  listens for the name by itself; nothing is sent until it hears it. What you say next goes to Sarvam, or to Groq without a Sarvam key, to be turned into text, together with
  your project names so that they are spelled right. After an answer or a question he listens on for a few seconds. If he mistakes
  something else for his name, the next words are sent as well. With his Sarvam voice, the words he says
  go to Sarvam as well. His other voices are made on your computer.
- **Requests.** What you ask him, and what he needs to answer, goes to the AI provider you chose.
- **Your apps.** Off until you turn it on. While he works in a window, the app's name, the address of a web page and what the window shows
  go to the AI provider, sometimes with a picture of that window. With a free Gemini key, Google may use it to improve its products.
  He keeps out of private windows, password managers and banking pages, and never fills in passwords, codes or card numbers. He recognises
  these by their names and labels, so keep an eye on him.
- **Activity.** Buddy records which app is in front and its window title. The titles never leave your computer; the assistant is told
  only the minutes per app and project. You can pause this from the tray, ignore certain apps, or delete the history.
- API keys are encrypted with Windows' own key storage.

- **Updates.** Buddy asks GitHub a few times a day whether there is a new version.

Reminders only work while the computer is on.

## Development

[CONTRIBUTING.md](CONTRIBUTING.md) covers setup and checks, and [CLAUDE.md](CLAUDE.md) explains how the code is laid out.

Buddy replaced an earlier project of mine, a web dashboard for team Git activity called Recon. None of its code is used here.

## License

Buddy's code is under the [MIT licence](LICENSE). The models that `npm run models` downloads have their own:

| Model | Used for | Licence |
| --- | --- | --- |
| [Supertonic 3](https://huggingface.co/Supertone/supertonic-3) | his voice | OpenRAIL-M, which forbids harmful uses such as impersonating people. Pass the same limits on if you share a build. |
| [Zipformer keyword spotter](https://github.com/k2-fsa/sherpa-onnx) | hearing his name | Apache 2.0 |
| [Silero VAD](https://github.com/snakers4/silero-vad) | noticing speech | MIT |
