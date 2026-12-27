# Fine Print

Drop in a contract. An AI in your browser reads the whole thing, marks the lines you'd regret, and holds a magnifying glass over them.

No server, no API key. The contract never leaves the page.

**[Read a contract with it](https://kaelvyx.github.io/fine-print/)**

![A giant magnifying glass over a sheet of tiny print, with the words What did you just sign?](img/share.jpg)

## Try it

- **Read the sample:** a made-up lease for a cafe's espresso machine, with a lot wrong with it. Each trap gets marked, then the glass flies to it
- **Ask it something:** "can they raise the price?" takes the glass to the exact line that answers. It says so when nothing does
- **Open your own:** PDF, Word or plain text
- **Pick up the glass:** drag it anywhere on the sheet

## Results

Tested on 102 real contracts it had never seen, which lawyers had marked up. A clause counts as found when the model's top line for it is one that the lawyers marked.

| | Size | Clauses found | Quiet when there's nothing |
| --- | --- | --- | --- |
| Fine Print | 1.7 MB | 527 of 718 (73%) | 1,637 of 1,730 (95%) |
| Counting words, the simple way | 4.8 million weights | 532 of 718 (74%) | 1,644 of 1,730 (95%) |

It ties with the simple method at a third of the weights, and the [lesson](HOW_IT_WORKS.md) goes into what that means. On 47 everyday questions about the sample contract, it picks the right line, or correctly says there isn't one, 43 times.

## How it works

| Part | File | What it does |
| --- | --- | --- |
| The reader | `reader.js` | A 2-layer transformer with a phrase memory, in plain JavaScript with no libraries. Scores each sentence for 24 kinds of clause |
| The questions | `ask.js` | Finds the line that answers a question, or says that none does |
| The plain words | `clauses.js` | What each kind of clause means. Fixed text, so it can't invent a clause |
| The files | `files.js`, `doc.js` | Opens PDF, Word and text files inside the page and cuts them into sentences |
| The wall | `wall.js` | Sets the contract on one sheet and draws it, the folds and the lens on the graphics card |
| The show | `main.js` | The camera, the glass and the slips |
| Training | `model/` | The data, the teacher, the training and the export |
| The glass | `scene/loupe.py` | Models and renders the magnifying glass in Blender |

The full lesson, step by step: [HOW_IT_WORKS.md](HOW_IT_WORKS.md).

## Tests

```bash
node check.mjs            # add --misses to see the questions it gets wrong
```

## Run it yourself

```bash
python -m http.server 8000    # then open http://localhost:8000
```

There's no build step. To train it again, see `model/README.md`.

## Credits

Trained on the [Contract Understanding Atticus Dataset](https://www.atticusprojectai.org/cuad) by The Atticus Project, CC BY 4.0. PDF reading by [PDF.js](https://mozilla.github.io/pdf.js/), Apache 2.0. Type: Archivo and Source Serif 4, SIL Open Font License.

It isn't legal advice. If a contract matters, have a lawyer read it too.
