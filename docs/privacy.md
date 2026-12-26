# What Buddy stores and sends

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
