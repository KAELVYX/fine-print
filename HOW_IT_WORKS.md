# How Fine Print works

This is the lesson that goes with the code. Read it with the files open. By the end you should be able to explain the whole project to someone in an interview without notes.

## 1. The problem

Contracts are long, and the lines that hurt look exactly like the lines that don't. Fine Print does three things:

1. **Find:** pick out the sentences that hold one of 24 kinds of risky clause. A model does this.
2. **Explain:** say in plain words what that kind of clause means. This is fixed text, one entry for each kind.
3. **Show:** put a magnifying glass on the real line, so you read the contract itself and not a summary of it.

The model never writes anything. That's the main design choice. A summary can be wrong in a way you can't see. A highlighted line can only be the wrong line, and you can see that straight away.

## 2. The data

The Atticus Project had lawyers mark up 510 real commercial contracts for 41 kinds of clause, and published it as CUAD. `model/prepare.py` turns that into sentences:

- 131,056 sentences, of which 10,323 hold at least one marked clause
- 24 kinds, after merging close ones ("no-solicit of employees" and "no-solicit of customers" become one) and dropping ones that aren't risks, like the document's name
- 408 contracts for training and 102 for testing, using the split the dataset's authors chose

A whole contract goes on one side or the other, never both. If half of a contract's sentences were in training and half in the test, the model could score well by recognising the contract.

## 3. Cutting sentences

Legal text breaks simple rules. "Acme Corp. shall pay 1.5% per month" has two full stops and no sentence end. `split.py` cuts at a full stop only when the word before it isn't an abbreviation and the next one starts like a sentence. Lists that run on for 200 words are cut at commas, because the model reads 80 words at most.

`doc.js` repeats the same rules in the browser. If the two disagreed, the model would see sentences it never trained on.

## 4. The model

Open `reader.js` and find `run()`.

1. **Words to numbers:** each word becomes 64 numbers from pretrained word vectors, so "terminate" and "cancel" start out close together.
2. **Two transformer layers:** every word looks at every other word and takes what it needs from them (attention), then each word is worked over on its own. This is how "not" reaches "transfer" six words later.
3. **24 pairs of eyes:** each kind of clause has its own small set of weights that decides which words to look at. "It renews itself" looks at "successive" and "unless". "What you can claim is capped" looks at "exceed" and the dollar sign. This is called label-wise attention.
4. **Phrase memory:** every word, every pair of neighbours and every "word _ word" gap also has 24 scores of its own, stored in 16,384 slots. Giveaway phrases like "without cause" count straight away.
5. **24 separate chances:** a sentence can hold two kinds of clause, or none. So each kind gets its own yes-or-no chance (a sigmoid), instead of all 24 sharing 100% (a softmax).

## 5. Rare things

Only 1 sentence in 13 holds a clause, and some kinds appear a few dozen times in the whole set. A model trained on that as it is learns to say "nothing here", because that's nearly always right.

Two fixes:

- **Sampling:** half of every training batch is marked sentences, and the rarest kinds are picked more often.
- **A separate bar for each kind:** the model speaks up about "the governing law" only when it's very sure, and about rarer clauses sooner. `bars()` finds the best bar for each kind on 60 contracts kept back from training. The test contracts are never used to choose anything.

## 6. The teacher

RoBERTa is a large network that had read an enormous amount of English before it saw a contract. `teacher.py` takes its first 8 layers and trains them on the lawyers' marks. At 95 million weights it's far too big for a web page. But it can teach.

1. The training contracts are split in half, and a teacher is trained on each half.
2. Each teacher marks the half it never saw. If it marked contracts it had learned from, it would only repeat the lawyers' answers.
3. The small model learns from a blend: 60% the lawyers' marks, 40% the teacher's opinion (`soften()` in `train.py`).

This is called knowledge distillation. It helps because the lawyers only said yes or no, while the teacher also says "this one is close". On 60 contracts kept back for checking, the small model found 298 of 414 marked clauses without the teacher and 306 with it. That's a small gain, and worth knowing: most of the skill came from the lawyers' marks themselves.

## 7. Measuring it

A contract has hundreds of sentences, so counting sentences would give a flattering number: "nothing" is right 92% of the time. The question that matters is the one a person has: **if a lawyer marked this kind of clause in this contract, does the model's top line for it match?**

On the 102 test contracts:

| | Clauses found | Stayed quiet when there was nothing |
| --- | --- | --- |
| Counting words and pairs of words (4.8 million weights) | 532 of 718 (74.1%) | 1,644 of 1,730 (95.0%) |
| This model (1.6 million weights) | 527 of 718 (73.4%) | 1,637 of 1,730 (94.6%) |

Read that table twice, because it's the most useful thing in this project. **The simple method does just as well.** Contracts repeat the same phrases, so counting phrases gets you most of the way. Blending the two didn't help either, which suggests that the misses are lines where the lawyers' own marks are a judgment call.

So why keep the network? It's a third of the size, it runs in the page, and its word vectors are what let a question like "can they raise the price?" find a line that says "increase the Monthly Fee". But if someone asks whether it beats a simple baseline at finding clauses, the honest answer is no, it ties. `model/baseline.py` is there so anyone can check.

Some kinds are much stronger than others. It found 78 of 83 governing law clauses and 35 of 38 audit clauses, but only 1 of 7 non-disparagement clauses. The page shows every kind.

## 8. Asking a question

`ask.js` scores every line of the contract against your question in three ways and adds them up:

1. **Shared words:** rare words count more than common ones. Everyday words are also matched to legal ones from a small list, so "bad review" reaches "disparages".
2. **Meaning:** the word vectors of the question and the line are compared by the angle between them (cosine similarity).
3. **Kind:** if the question sounds like a usual question about renewals, lines that the model scored as renewals move up.

If the best line scores too low, it says that nothing in the contract answers the question. Knowing when to say nothing is part of the job.

## 9. The glass

The page is one big picture drawn by the graphics card, in `wall.js`:

- **Setting the type:** `setSheet()` tries type sizes until the whole contract just fits on one screen, in newspaper columns.
- **The lens:** a real lens squeezes what's near its edge. For every pixel under the glass, the shader works out which point of the sheet the light came from: further from the middle, further out it reaches. Red, green and blue bend by slightly different amounts, which gives the thin colour fringe that real glass has.
- **Staying sharp:** enlarging a picture of tiny text would look blurred, so the words under the glass are set again at full size on every frame.
- **The sheet:** it starts folded like a leaflet. The shader works out which fold each pixel hits, in perspective, and shades each side of the fold.
- **The handle and rim:** modelled in Blender with Python (`scene/loupe.py`).

The model runs on a second thread (`worker.js`), so the picture keeps moving while it reads.

## 10. Your own file

`files.js` opens PDF, Word and text files inside the page. A PDF doesn't store paragraphs, only pieces of text at positions, so the code rebuilds lines from positions, drops page numbers and running heads, and joins lines back into paragraphs. A Word file is a zip with one XML file that holds the words, so it's unzipped and read directly.

Nothing is uploaded. There's no server to upload to.

## 11. Where it's weak

- It knows American commercial contracts. A flat lease or a job contract will use words it hasn't seen.
- It judges one sentence at a time. "Except as set out in Section 9" can turn a clause around, and it won't notice.
- Rare kinds are weaker, because it had few examples to learn from.
- Wording matters more than it should. In the sample contract, "covenants not to sue" scored 5% while "shall not contest" scored 73%, though both take away the same kind of right. Three clauses in the sample were reworded to phrases that it knows, so read the sample as a show of what it does well, and the test score as the truth.
- It finds clauses. It can't tell you if a clause is fair, or whether to sign.

## 12. Questions you could be asked

**Why not use a large language model?** Privacy, cost and trust. People don't want to send contracts to a server. This runs free on the visitor's own device, and it can't make up a clause that isn't there.

**Why sigmoid and not softmax?** The kinds aren't exclusive. One sentence can cap liability and carve out exceptions at once.

**Why split by contract and not by sentence?** To stop leakage. Sentences from one contract share names, style and wording.

**What's the difference between recall and precision here?** Recall is how many of the lawyers' clauses it finds. Precision is how many of its marks are right. For a tool that says "look at this", missing a trap costs more than one mark too many, so the bars lean towards finding.

**Does it beat a simple baseline?** At finding clauses, no. It ties with counting words, at a third of the size. Always build the simple version first, so you know what the clever one is worth.

**What would you do next?** Add leases and job contracts to the training data, then let the model see the sentences before and after each one.

## 13. Try it yourself

1. Add five questions of your own to `questions.txt` and run `node check.mjs --misses`.
2. Change a number in the sample contract and check that the slip shows the new figure.
3. In `wall.js`, set the lens bend (`.30 * pow(d, 6.)`) to zero. What makes it stop looking like glass?
4. Pick a kind of clause it doesn't know, like arbitration. List every file you'd have to change.
