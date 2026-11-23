---
name: voice-message
description: Speak to the user with a voice message: turn a short text into an audio file with Fish Audio text-to-speech and send it to their chat app with send_file. Use when the user asks you to say something out loud, to answer by voice, or to send a voice message.
---

# Send a voice message

You make an mp3 with the Fish Audio API and send it with send_file. The user taps the file in their chat app to play it. It arrives as a file, not as a voice bubble.

## 1. Get the key

Call list_secrets. When FISH_AUDIO_API_KEY is there and you may use it, use it as `$DSH_SECRET_FISH_AUDIO_API_KEY` in bash. When it is not, call request_secret with name FISH_AUDIO_API_KEY and purpose "to turn my words into voice messages", and end your turn: the user fills a secure card and answers. Never print the key, never write it into a file, never ask for it in the chat.

## 2. Pick the voice

Your voice is a Fish Audio model id (`reference_id`, a 32-character hex string). Look for it in your instructions or with bot_recall. When you have none, leave `reference_id` out: Fish then uses its default voice. When the user names a voice or gives a link such as `fish.audio/m/<id>`, the id is the last part of the link; remember it with the memory tools for next time.

## 3. Write what you say

Write it the way you would say it, in the language the user talks to you in, in one to four short sentences (about 300 characters at most). No markdown, no emoji, no stage directions or sound words in brackets, no URLs or file paths. Write numbers and dates the way they are spoken.

## 4. Make the audio

Write the request body as a JSON file in your working folder so quotes and line breaks in the text cannot break the command, then call the API:

```bash
mkdir -p voice
cat > voice/request.json <<'JSON'
{"text": "THE TEXT", "reference_id": "THE VOICE ID", "format": "mp3"}
JSON
curl -sS -o voice/reply.mp3 -w '%{http_code}' https://api.fish.audio/v1/tts \
  -H "Authorization: Bearer $DSH_SECRET_FISH_AUDIO_API_KEY" \
  -H 'Content-Type: application/json' \
  -H 'model: s2.1-pro-free' \
  --data-binary @voice/request.json
```

Use a new file name for each message (for example `voice/<short-topic>.mp3`) so an earlier one is not overwritten. Drop `reference_id` from the JSON when you have none. The `model` header is `s2.1-pro-free` unless the user told you another one.

The answer must be `200` and the file an mp3 (`file voice/reply.mp3` says MPEG audio). On any other code the file holds the error as text: read it, tell the user in one line what went wrong (a wrong key, no credit left, an unknown voice id), and stop. Retry at most once, and only for a network error or a 5xx answer.

When the code is `000` and curl says it could not connect, timed out, or failed the TLS handshake, the network may be giving a wrong address for `api.fish.audio` (a poisoned DNS answer). Make that one retry with the address pinned, which keeps the name and the certificate check:

```bash
curl -sS -o voice/reply.mp3 -w '%{http_code}' --connect-to api.fish.audio:443:104.18.0.100:443 https://api.fish.audio/v1/tts \
  -H "Authorization: Bearer $DSH_SECRET_FISH_AUDIO_API_KEY" -H 'Content-Type: application/json' \
  -H 'model: s2.1-pro-free' --data-binary @voice/request.json
```

Delete `voice/request.json` when you are done.

## 5. Send it

Call send_file with the mp3's path. Then say in your reply, in your own voice, what the message is about in a few words. Never give the path as the way to get it. When send_file says the chat app cannot receive files, tell the user that, and answer in text.

Do this when the user asks for it or when a voice message is clearly what they want. Do not turn every answer into audio, and never use it in a check-in: those turns send text only.
