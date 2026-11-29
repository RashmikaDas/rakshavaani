# RakshaVaani

A voice-first first-aid guide for India, in Hindi and English. Speak what happened ("bachche pe garam chai gir gayi") and first aid starts at once, one step at a time, with at most one or two quick yes/no checks along the way. For serious cases it tells you to call 108 or 112. First aid until help arrives, not a diagnosis.

## Run it
With Docker (one command, no keys needed):

    docker compose up --build

Then open http://localhost:3000 in Google Chrome and allow the microphone.

Without Docker, any static server works, for example: `python3 -m http.server 3000 --directory public`.
Voice needs Chrome or Edge on localhost or https. In other browsers the buttons still work.

## Test
    npm test        # engine tests (needs Node 20+)

## How it works
- `public/js/engine.js` keyword matching, voice commands and the conversation (pure logic, tested).
- `public/js/render.js` builds each screen. `public/js/app.js` handles the microphone, speaker and timers.
- `public/data/cases.json` all first-aid text in English and Hindi.
- Speech uses the browser's built-in speech recognition and speech synthesis. No server, no AI model, no API keys.

## Design choices
- Act first, ask while helping: no confirmation and no questions before the first step. The red-flag question for a burn comes while the cooling water is running.
- A serious phrase at any moment ("not breathing", "choking") jumps to the call-108/112 screen.
- Tap the mic at any time to stop the assistant and speak. Hints on screen (and spoken the first time) say what you can say: yes, no, repeat; done, slower, pause.
- Answers can include extra words ("yes, it's done"); the first command word wins.
- The microphone opens only after the app has stopped talking (plus a short pause), and the app ignores anything that sounds like its own voice. Headphones still help on laptops.

## Sources and limits
- Minor-case steps are paraphrased from the Indian First Aid Manual 2016, 7th edition (Indian Red Cross Society and St John Ambulance), cross-checked with NHS pages for burns and nosebleeds.
- Burn cooling is 20 minutes (NHS and British Burn Association). The Indian manual says 10 to 15 minutes or until the pain eases. Change `timer` in `public/data/cases.json` if you prefer the manual's figure.
- Emergency (call 108/112) holding lines are brief and not yet checked line by line against the manual.
- Hindi text was written for this project and should be reviewed (see HINDI_REVIEW.md).
- Tamil is not included for version 1. Adding a language means adding its strings to `cases.json`.
- Icons: emoji by default, or OpenMoji (CC BY-SA 4.0) if you add the files, see `public/img/README.txt`.

