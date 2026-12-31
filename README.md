# Dictate for Buzz

Talk, and your words are typed into the message box as text.

A voice note puts only an audio file in the conversation, so search, agents and anyone reading later get no words. Dictate keeps everything text: you press a button, talk, and what you said lands in the message box. Read it, fix it, send it like any typed message.

It is a plugin for the [Buzz](https://github.com/block/buzz-app) desktop app. You pick the engine that turns your voice into text: OpenAI, Groq, Google Gemini or Deepgram with your own API key, or a model on your own computer with no key at all.

## Install

Plugins run in the Buzz desktop app (macOS, Windows, Linux), not on mobile.

1. In Buzz, open **Settings → Plugins → Manage plugins → Installed**, choose **Add**, and add this repository from Git: `LucasMoskun/buzz-dictate`. Review what it asks for and confirm.
2. Open **Settings → Dictate**, pick an engine, and add that engine's API key. For no key at all, pick **On this computer, no install** and press **Download model** once.
3. In any message box, click the Dictate button (a microphone with text lines) and talk. Click it again to finish.

A Buzz plugin runs with the same reach as Buzz itself, with no sandbox. Read `plugin.js` and `manifest.json` before you install it; they are the whole plugin.

## Engines

| Engine | What you need | How it feels |
| --- | --- | --- |
| OpenAI, live | An OpenAI API key | Words appear while you talk. Click to finish, or stay quiet and it finishes by itself (after 10 seconds unless you change it). Takes a moment to start. |
| OpenAI, after you stop | The same OpenAI API key | Starts at once. Talk, click to finish, and the text appears a few seconds later. |
| Groq | A Groq API key | Talk, click to finish, and the text appears in under a second. |
| Google Gemini | A Gemini API key from Google AI Studio | Talk, click to finish, and the text appears in a few seconds. |
| Deepgram | A Deepgram API key with the **Member** role | Talk, click to finish, and the text appears in under a second. English. |
| On this computer, no install | One 40 MB download, from the button in Settings | Talk, click to finish, and the text appears in under a second. English. Nothing leaves your computer. |
| On this computer, whisper.cpp | whisper.cpp and a model file | Talk, click to finish. Many languages. Nothing leaves your computer. |

**OpenAI, live** lets you pause to think. Under **Stop by itself** in **Settings → Dictate** you choose how long a pause ends the dictation: 3, 10 or 30 seconds of quiet, or only when you click the button. Quiet means no sound at the microphone, so a pause in the middle of a thought does not end it early. It always ends after five minutes.

The button shows where you are: an amber ring while it starts (not listening yet), red while it hears you.

**You can send without stopping first.** Press Send (or the key that sends) while Dictate is still listening: it stops, types your words into the message box, and then sends the message. The button says "Writing… then sending" meanwhile. If no words come back, nothing is sent and the button says so. Buzz has no "before send" for plugins, so Dictate watches for the press itself; a message sent this way goes through the message box's own send, without the app's mark that a person pressed the button.

**Deepgram** keys come with a role. A key below Member cannot create the two-minute pass this plugin uses, and Dictate will say so.

### On this computer, no install

This runs [TinyASR](https://github.com/dkaraush/tinyasr), the small speech model Telegram published, inside Buzz itself. There is nothing to install and no key.

1. In **Settings → Dictate**, choose **On this computer, no install**.
2. Press **Download model (40 MB)**. It is fetched once and kept on this computer. **Remove model** deletes it again.
3. Dictate as usual. After the download it works with no internet connection.

What to expect:

- English only for now. The model file also covers Spanish, Italian and Portuguese, but this plugin does not offer them yet.
- Fast: on a Mac with an Apple M3 Max chip, 15 seconds of speech took about a third of a second, and five minutes took about seven seconds. The work is done in short steps, so the app stays usable, with stutters of up to about half a second.
- Names are its weak spot. It uses the word list (below) less well than the cloud engines do.
- The first dictation after you open Buzz takes a little longer while the model loads. It is dropped from memory after five minutes without use.

Where the files come from: the plugin downloads them from the [`models` branch](https://github.com/LucasMoskun/buzz-dictate/tree/models) of this repository, at one fixed commit, and checks each file against a SHA-256 sum written in `plugin.js` before it uses it. They are unchanged copies of Telegram's published files (the program as WebAssembly, the `en-es-it-pt` model, and the Silero voice detector), kept here because Buzz downloads at most 16 MB at a time and the model is larger, so it is stored in pieces. TinyASR is under the Apache 2.0 licence and Silero VAD under the MIT licence; both texts are on that branch.

### On this computer, whisper.cpp

This runs [whisper.cpp](https://github.com/ggml-org/whisper.cpp) on your own computer. It works on macOS and Linux.

1. Install whisper.cpp. On a Mac with Homebrew: `brew install whisper-cpp`. Dictate looks for the `whisper-cli` command.
2. Download a model file. A good default (about 550 MB):

   ```sh
   mkdir -p ~/whisper-models
   curl -L -o ~/whisper-models/ggml-large-v3-turbo-q5_0.bin \
     https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin
   ```

3. In **Settings → Dictate**, choose **On this computer, whisper.cpp**. If you saved the model somewhere else, put its path in **Model file**.

The first dictation after a restart takes longer while the model loads.

## Getting names right

Speech engines guess at names they have not seen. Dictate gives the engine a word list before each dictation:

- **Words to get right**, a list you edit under Settings → Dictate. Add the names and terms you say often, separated by commas.
- The name of the conversation you are in, the people you mention in the draft, and unusual names from its last 40 messages. A switch in the same place turns this off.

Engines differ in how well they use the list. In our tests OpenAI, Groq and Gemini followed it closely; Deepgram and the two models on your computer less so.

## What it sends, and where

- Your voice goes to the engine you picked while you dictate, and nowhere else. With either engine on your computer it stays there.
- The word list above goes to the same engine with each dictation.
- Your API keys are kept in Buzz's own key store. The plugin never reads one. It asks Buzz to make the request, and Buzz adds the key:
  - OpenAI (both engines): Buzz requests a 60-second session key, and the call uses that.
  - Groq and Gemini: Buzz sends the recording with the key attached.
  - Deepgram: Buzz requests a two-minute pass, and the recording goes with that.
- The hosts it reaches are `api.openai.com`, `api.groq.com`, `generativelanguage.googleapis.com` and `api.deepgram.com`, each only when its engine is the one you picked. `raw.githubusercontent.com` is reached only when you press **Download model**, and only to fetch files: nothing is sent to it.
- whisper.cpp is started through one helper the manifest declares: a short shell script that hands the recording to `whisper-cli` and deletes its temporary file.

Each provider bills by its own rates; see its pricing page.

## How it works

`plugin.js` uses Buzz's plugin API in two ways.

For **OpenAI, live** the plugin opens the microphone and an OpenAI Realtime transcription session over WebRTC (`POST /v1/realtime/client_secrets`, then `POST /v1/realtime/calls`). Words appear a few seconds behind your voice, and after a pause the first new words can take about six seconds. That is the model's `high` delay setting, which is slower but keeps sentences whole. Because the words run behind, the plugin does not wait on them to decide you have stopped: it reads the microphone's level, and ends only after the chosen time with no sound and no new words. Sound that brings no words for ten more seconds is treated as a noisy room.

Buzz's own `ctx.speech.listen` is not used for the button, because it ends three seconds after the last word arrives, which cuts off anyone who pauses. The plugin still registers a speech provider (**OpenAI (Dictate)** under **Settings → Speech to text**), so Buzz's own speech features can use the same key if you choose it there.

For **every other engine** the plugin records the microphone itself, the same way Buzz's voice notes do, and sends the recording when you click to finish:

- OpenAI, after you stop: the same Realtime session as the live engine, with `gpt-transcribe` and no microphone on it. The call opens while you talk; when you click to finish, the recording goes through the call's data channel (`input_audio_buffer.append`, then `commit`) in pieces of at most 45 seconds. OpenAI's file upload endpoint is not used, because a saved key cannot be attached to a file upload.
- A request made with a saved key can carry about 1 MB. A short recording goes as recorded, in one request. A longer one is cut in pauses into pieces of at most 20 seconds, and the pieces are sent one after another.
- Groq: `POST /openai/v1/audio/transcriptions` with `whisper-large-v3-turbo`.
- Gemini: the OpenAI-compatible `POST /v1beta/openai/chat/completions` with `gemini-flash-latest`, which takes the key as a bearer token.
- Deepgram: `POST /v1/auth/grant` for the pass, then `POST /v1/listen` with `nova-3`.
- On this computer, no install: `tinyasr.wasm` runs in the app with the model from Buzz's own storage for the plugin (IndexedDB). The files arrive through `ctx.host.requestBytes`, the model in nine pieces of 4 MB.
- whisper.cpp: `whisper-cli` with your model file.

A recording stops by itself after five minutes.

Buzz describes its plugin API as a preview, so a Buzz update can break this plugin.
