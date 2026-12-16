# Quran Timeline Editor

[English](README.md) · [Русский](README.ru.md) · [العربية](README.ar.md)

Edit Quran recitation timestamps locally with React, TypeScript and Node.js. Listen to a recording, adjust word boundaries on a waveform and save the corrected JSON. The editor updates ayah and letter times as you work.

Starting with audio alone? Generate the timeline with [Quran Aligner](https://github.com/bubaew95/Quran_Aligner). Editing an existing file requires no Python installation or speech model.

[![Support the project](docs/donate.png)](https://pay.cloudtips.ru/p/bf41e0ba)

![Timeline editor](docs/editor.png)

## Quick start

Use Node.js 20.19+ or 22.12+ and npm. Install FFmpeg on your `PATH` for waveform rendering. Run these commands in Bash or Zsh from the repository root.

```sh
npm ci
mkdir -p output input/audio
```

Place the main JSON in `output/surah_78.json` and the matching recording in `input/audio/78.mp3`. Substitute your surah number. The editor ignores `*_review.json` reports. Text templates lack timings. Without local audio, the player tries `recording.url`, but the waveform needs a local file.

```sh
npm run dev
```

Open the URL Vite prints, normally [127.0.0.1:5173](http://127.0.0.1:5173). The interface is in Russian. It selects the first word automatically. On narrow screens scroll down to the correction panel.

### Make your first correction

1. Choose a surah and click a word. Press `P` to hear it.
2. Drag the selection handles. Use **ЦИКЛ** to loop and **ПРИБЛИЗИТЬ** to zoom in. Click **ПРИМЕНИТЬ К СЛОВУ** to apply the range. Selecting alone only previews it.
3. Listen to the surrounding words. Click **Сохранить** to write the original file or **Сбросить** to discard unsaved changes. There is no step-by-step undo.

![Manual time entry](docs/editor-editable.png)

<p><img src="docs/editor-mobile.png" alt="Mobile layout" width="320"></p>

### Share files with Quran Aligner

If the repositories are siblings, run this after `npm ci` instead of the usual launch. Adjust the paths if the generator folder has a different name.

```sh
export QURAN_TIMELINE_OUTPUT_DIR="$PWD/../Quran_Aligner/output"
export QURAN_TIMELINE_AUDIO_DIR="$PWD/../Quran_Aligner/input/audio"
npm run dev
```

**Saving edits changes the generator's output directly.** Regenerating the same file overwrites those edits. To switch back, stop the server, run `unset QURAN_TIMELINE_OUTPUT_DIR QURAN_TIMELINE_AUDIO_DIR` and restart.

### Run a production build locally

```sh
npm run build
npm start
```

Open [127.0.0.1:4173](http://127.0.0.1:4173). Rebuild after changing `src/`. Keep the server on localhost because the API can write files without authentication.

## Supported JSON

Save one UTF-8 object per file, with no `surah` or `timeline` wrapper. This example includes one ayah, so `verseCount` is 1. Save it as `output/example_78.json` and seek to 18.882 seconds in the matching recording.

```json
{
  "id": 78,
  "name": "Ан-Наба",
  "nameArabic": "النبأ",
  "verseCount": 1,
  "reciter": "Не указан",
  "recording": {
    "kind": "audio",
    "url": "https://s3server.ru/quran/islam/78.mp3",
    "offsetMs": 0
  },
  "dataset": {
    "slug": "qpc_hafs",
    "schemaVersion": 3,
    "script": "text_qpc_hafs",
    "scriptSha256": "480cbb45578110862a55de91a341e32033adcb02c263175e10b852dd8b1b4ad6",
    "sourceUrl": "https://github.com/QUD-Technologies/quranic-universal-audio",
    "license": "CC BY 4.0"
  },
  "verses": [
    {
      "key": "78:1",
      "number": 1,
      "startMs": 18882,
      "endMs": 25962,
      "text": "عَمَّ يَتَسَآءَلُونَ",
      "words": [
        {"index": 1, "startMs": 18882, "endMs": 20762, "paint": [0, 5]},
        {"index": 2, "startMs": 20762, "endMs": 25962, "paint": [6, 21]}
      ],
      "letters": [
        {"wordOccurrence": 0, "startMs": 18882, "endMs": 20522, "ownsSound": true, "paint": [[0, 2]]},
        {"wordOccurrence": 0, "startMs": 20522, "endMs": 20762, "ownsSound": true, "paint": [[2, 5]]},
        {"wordOccurrence": 1, "startMs": 20762, "endMs": 21162, "ownsSound": true, "paint": [[6, 8]]},
        {"wordOccurrence": 1, "startMs": 21162, "endMs": 21502, "ownsSound": true, "paint": [[8, 10]]},
        {"wordOccurrence": 1, "startMs": 21502, "endMs": 21682, "ownsSound": true, "paint": [[10, 12]]},
        {"wordOccurrence": 1, "startMs": 21682, "endMs": 23862, "ownsSound": true, "paint": [[12, 14]]},
        {"wordOccurrence": 1, "startMs": 23862, "endMs": 24122, "ownsSound": true, "paint": [[14, 16]]},
        {"wordOccurrence": 1, "startMs": 24122, "endMs": 24282, "ownsSound": true, "paint": [[16, 18]]},
        {"wordOccurrence": 1, "startMs": 24282, "endMs": 25702, "ownsSound": true, "paint": [[18, 19]]},
        {"wordOccurrence": 1, "startMs": 25702, "endMs": 25962, "ownsSound": true, "paint": [[19, 21]]}
      ]
    }
  ]
}
```

### Save requirements

| Field | Rule |
| --- | --- |
| `id`, `verseCount` | Integer surah number from 1 to 114. If supplied, the count must equal the length of `verses`. |
| `name`, `nameArabic`, `reciter`, `dataset` | Keep the names, reciter and text source. The server allows saving without these fields. |
| `recording` | Set `kind` to `audio`, `url` to a string even with local audio, and `offsetMs` to an integer. Audio position equals timeline time plus offset. |
| `verses[]` | Nonempty array. Each ayah needs a unique nonempty string `key`, integer `number`, string `text`, boundaries, `words` and `letters`. |
| `startMs`, `endMs` | Integer milliseconds. Ayahs and words have positive durations, run in order and cannot overlap. Gaps are allowed. Each ayah starts and ends with its first and last word. |
| `words[]` | At least one word per ayah. Each has a unique positive integer `index` within the ayah, time boundaries and a `paint` pair. |
| `words[].paint` | Nonempty ordered, non-overlapping ranges in Unicode code points of `verse.text`. Start at zero and exclude the end. Count spaces and diacritics. |
| `letters[]` | Required array, possibly empty. Each letter must fit within its word in time and text. |
| `wordOccurrence`, `ownsSound`, `paint` | Each letter references a zero-based position in `words`. `ownsSound` is a boolean, false for a shared sound. `paint` is a nonempty array of ranges such as `[[0, 2]]`. |

For example, `Array.from(verse.text).slice(0, 5).join("")` returns “عَمَّ”. All ranges start from the beginning of the ayah.

**Repeated words:** Quran Aligner can export repeated indices or text ranges. The editor rejects those on save even if the file opens. See `validateTimeline` in [server/api.mjs](server/api.mjs).

## Waveform and timing

- Zoom from 1× to 64× with `−` and `+`. **ВЕСЬ** resets the view. Pan with the scrollbar, horizontal trackpad or Shift + wheel. Shift + click extends the range.
- Edit **НАЧАЛО** (start) and **КОНЕЦ** (end) with `0:18.88`, `18.88`, `1:02:03.45` or `18880ms`. Press Enter, leave the field or save to apply. Escape cancels. **СЮДА** uses the playhead.
- Adjacent words that touch share a boundary. Moving it also changes the neighbor. The editor preserves gaps, limits overlaps and asks for confirmation when clamping a range. Minimum editable duration is 10 ms.
- The editor adjusts letter intervals and ayah boundaries while preserving text and `paint`. It does not rerun alignment.

![Zoom](docs/waveform-zoom.png)
![Selection](docs/waveform-range.png)
![Apply a range](docs/waveform-apply.png)
![Detail at 64×](docs/waveform-letters.png)

## Shortcuts

| Keys | Action |
| --- | --- |
| `←` / `→` | Previous / next word |
| `[` / `]` | Move start by −10 / +10 ms, or 100 ms with Shift |
| `,` / `.` | Move end by −10 / +10 ms, or 100 ms with Shift |
| `S` / `E` | Set start / end at playhead |
| `P` / `Space` | Play word / toggle playback |
| `Enter` / `Esc` | Apply input / cancel input or close panel |
| `Ctrl+S` / `⌘S` | Save including pending input |
| `F` | Toggle automatic scrolling |

With the waveform focused, arrows seek 5 seconds or 1 second with Shift. Use `+`, `-` and `0` to zoom or reset. The scrollbar accepts arrows, Home and End.

## Local API and backups

The Vite middleware and standalone server share [server/api.mjs](server/api.mjs).

| Route | Result |
| --- | --- |
| `GET /api/timelines` | Available files and audio metadata |
| `GET /api/timelines/:file` | Timeline and SHA-256 hash |
| `PUT /api/timelines/:file` | Save a request containing `baseHash` and `timeline` |
| `GET /api/audio/:file` | Local audio with Range support or redirect to the recording URL |
| `GET /api/peaks/:file` | Waveform peaks calculated by FFmpeg |

If the file changed on disk, the server returns `409 Conflict`. Note your edits before reloading. On successful validation, it backs up the old file, keeps the latest 30 copies per file and atomically replaces the JSON.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `QURAN_TIMELINE_OUTPUT_DIR` | `output` | Timeline directory |
| `QURAN_TIMELINE_AUDIO_DIR` | `input/audio` | Audio directory |
| `QURAN_TIMELINE_BACKUP_DIR` | `<output>/.backups` | Backup directory |
| `FFMPEG_PATH` | `ffmpeg` | Executable path |
| `PORT` | `4173` | Port for `npm start` |
| `HOST` | `127.0.0.1` | Bind address for `npm start` |

Restart after changing paths. If the list is empty, check the directory and use a filename like `surah_78.json` without spaces. For missing peaks, run `ffmpeg -version` and check for `78` or `078` with an MP3, WAV, M4A, AAC, OGG, Opus or FLAC extension. Playback depends on browser support.

To restore a backup, stop the server, copy the current JSON to a safe location and restore the chosen backup under the original filename. Restart the server.

## Development and tests

The server lives in `server/`. The React UI is in `src/components/`, audio playback in `src/hooks/` and time parsing, editing and API access in `src/lib/`. Vitest covers timing constraints, edits, time formats, backups and API conflicts.

```sh
npm test
```

## License

The project's original code uses the [MIT License](LICENSE). [Amiri Quran](public/fonts/OFL-AmiriQuran.txt) and [Cormorant Garamond](public/fonts/OFL-CormorantGaramond.txt) retain their SIL Open Font Licenses. Texts and recordings remain subject to their own terms.
