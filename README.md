# Dictate for Buzz

Talk, and your words are typed into the message box as text.

A voice note puts only an audio file in the conversation, so search, agents and anyone reading later get no words. Dictate keeps everything text: you press a button, talk, and what you said lands in the message box. Read it, fix it, send it like any typed message.

It is a plugin for the [Buzz](https://github.com/block/buzz-app) desktop app. It uses OpenAI's live transcription with your own OpenAI API key.

## Install

Plugins run in the Buzz desktop app (macOS, Windows, Linux), not on mobile.

1. In Buzz, open **Settings → Plugins → Manage plugins → Installed**, choose **Add**, and add this repository from Git: `LucasMoskun/buzz-dictate`. Review what it asks for and confirm.
2. Open **Settings → Speech to text**, choose **OpenAI (Dictate)**, then **Add OpenAI key** and paste an OpenAI API key.
3. In any message box, click the Dictate button (a microphone with text lines). Talk. Click it again to stop, or stop talking for three seconds.

A Buzz plugin runs with the same reach as Buzz itself, with no sandbox. Read `plugin.js` before you install it; it is one file.

## Getting names right

Speech models guess at names they have not seen. Dictate gives the model a word list before each listen:

- **Words to get right**, a list you edit under Settings → Speech to text. Add the names and terms you say often, separated by commas.
- The name of the conversation you are in, the people you mention in the draft, and unusual names from its last 40 messages. A switch in the same place turns this off.

## What it sends, and where

- Audio goes from your microphone to OpenAI while you dictate, and nowhere else. Buzz owns the microphone and the call; the plugin only sets the call up.
- The word list above goes to OpenAI with each listen.
- Your API key is kept in Buzz's own key store. The plugin never reads it: it asks Buzz to request a 60-second session key from OpenAI and uses that for the call.
- The only host it reaches is `api.openai.com`.

OpenAI bills live transcription by the minute of audio. See [OpenAI's pricing](https://developers.openai.com/api/docs/pricing) for the current rate of `gpt-live-transcribe`.

## How it works

`plugin.js` does two things with Buzz's plugin API:

- It registers a speech provider. Buzz makes a WebRTC offer; the provider answers it with an OpenAI Realtime transcription session (`POST /v1/realtime/client_secrets`, then `POST /v1/realtime/calls`).
- It registers a tool in the message box toolbar that calls `ctx.speech.listen` and inserts the finished transcript at the cursor.

Words appear about two seconds behind your voice. That is the model's `high` delay setting, which is slower but keeps sentences whole when you pause to think.

Buzz describes its plugin API as a preview, so a Buzz update can break this plugin.
