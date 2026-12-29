# Book to Audiobook

Turns PDFs, EPUBs or pasted text into MP3s in a desktop browser. Live on the site at `/published/audiobook`.

## Where this comes from

I did not create the speech model or the original idea. I'm using other people's work and adapting it for my portfolio:

| What | Source | How I use it |
| --- | --- | --- |
| The idea and feature set | [mostlyvirtual/book-to-audiobook](https://github.com/mostlyvirtual/book-to-audiobook) (AGPL-3.0) | A Python app. This is a smaller browser version of the idea; its code is not copied here. |
| Running the speech model in a browser | [thewh1teagle/pocket-tts-onnx](https://github.com/thewh1teagle/pocket-tts-onnx) (CC BY 4.0) | Installed as a package, unmodified |
| Speech model | [Kyutai Pocket TTS](https://github.com/kyutai-labs/pocket-tts) (CC BY 4.0) | Downloaded from Hugging Face on first use |
| Narrator recordings | CSTR VCTK Corpus, University of Edinburgh, via [kyutai/tts-voices](https://huggingface.co/kyutai/tts-voices) (CC BY 4.0) | Speakers p227, p226 and p288, files unchanged |

What differs from the original app: it runs entirely in the visitor's browser, is English only, and has no cloud
services or credentials.

## Style references

These are the YouTube videos I had in mind for the narrator styles:

- <https://www.youtube.com/watch?v=gyq-dtiVEE8> - "A special message from Sir David Attenborough…" (Wildscreen)
- <https://www.youtube.com/watch?v=9cixE4DAmBw> - "Morgan Freeman - Do you listen to your inner voice?"
- <https://www.youtube.com/watch?v=9WhA7KGdyCE> - "Wild Caribbean with Liz Bonnin - Trailer" (Knowledge Network)

**No audio from these videos is used in this project.** The narrator presets are the VCTK speakers above, not copies
of these people. Cloning someone's voice needs their permission.

## Files

| File | Purpose |
| --- | --- |
| `AudiobookPage.tsx` | The page |
| `tts.worker.ts` | Makes speech and MP3s in the background |
| `book.ts` | Reads PDF and EPUB files and splits the text |
| `voiceStore.ts` | Keeps cloned voices in the visitor's browser |
| `presetVoices.ts`, `voices/` | Narrator presets |

Outside this folder: the route in `src/App.tsx`, the listing in `src/data/tools.ts`, and the security headers in
`vercel.json` and `vite.config.ts` that let the model use several CPU cores.

## Good to know

- Recordings and books are never uploaded.
- Files are downloaded by the visitor, who can then add them to Google Drive. The site does not connect to Drive.
- The first use downloads about 220 MB.
- Only clone your own voice, or one you have permission to use.
