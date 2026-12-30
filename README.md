# plagiarism-self-check

Did you copy too much from your sources? Compare your assignment or thesis with the PDFs you used, before you submit it.

### [Open the page](https://anasbalochh.github.io/plagiarism-self-check/)

Free, no account, nothing to install. Your files stay on your computer: the page has no permission to send anything.

[![test](https://github.com/anasbalochh/plagiarism-self-check/actions/workflows/test.yml/badge.svg)](https://github.com/anasbalochh/plagiarism-self-check/actions/workflows/test.yml)

![A draft with two marked passages. Beside it stand the same words in the source, with the page of the PDF](screenshot.jpg)

## Why

You take notes from ten papers, write for three weeks, and forget which sentences are yours. The similarity report tells you, but often only after you have submitted. Many students can't run one themselves.

You do have the papers, though. So this page looks for your sentences in them.

## What it shows

| | |
|---|---|
| **Copied** | The author's words, without quotation marks and without a citation |
| **Cited, not quoted** | You name the source, but the words are still the author's |
| **Quoted, not cited** | Quotation marks, but no citation next to them |
| **Quoted and cited** | As it should be |

For each passage you see your words, the author's words and the page of the PDF. It also finds passages where a few words were swapped. Your list of references is left out.

It reads Word files (`.docx`), PDF and `.txt` files, and pasted text. You can also add your own earlier papers, to find what you have used before.

## What it can't do

- **It doesn't search the web.** It knows only the files you add. It is no Turnitin report, and its percentage is not Turnitin's.
- **It finds equal words, not equal ideas.** An idea from somebody else needs a citation even when nothing is marked.
- It doesn't read scans or locked PDFs, and it needs spaces between words, so it doesn't work for Chinese, Japanese or Thai.
- It doesn't rewrite anything for you. If a passage is marked, quote it, or close the source and write it again from memory. Cite it either way.

## How often is it wrong?

I tried it in December 2026 with 12 open papers on one subject, smartphone addiction among students:

| 10 sentences from the papers | Found |
|---|---|
| Copied word for word | **10 of 10** |
| About one word in eight changed | **10 of 10** |
| About one word in four changed | **7 of 10**, 2 more only as a short match |
| The same idea in my own words | **0 of 10**, as it should be |

Then I compared the papers with each other: 66 pairs, about 67,000 words. It marked 11 long passages. The words really are nearly the same, but they are the usual sentences of a methods section, such as "rated on a 6-point Likert scale ranging from 1 (strongly disagree) to 6 (strongly agree)". So expect a few of those in yours. Another 53 short matches are listed apart and not counted.

I set the limits with these same papers, so it may do a little worse on yours. The PDFs I tried were made with Edge, in two columns. I haven't tried PDFs from journals or LaTeX yet. If one goes wrong, please [open an issue](https://github.com/anasbalochh/plagiarism-self-check/issues).

Run it again with `node bench/run.mjs`.

## Run it yourself

No library, no build step. Clone it, start any web server in the folder (`npx serve`) and open the page. `npm test` runs the tests; they need Node.js 22 or later.

The matching is in [`lib/match.mjs`](lib/match.mjs): it looks for runs of three equal words, joins runs that are at most five words apart, and keeps a chain when enough of its words are equal.

## Also for students

[fake-reference-checker](https://github.com/anasbalochh/fake-reference-checker): are the references in your assignment real?

## License

[MIT](LICENSE). The test sentences in `bench/passages.json` come from the open papers named there by their PubMed Central number.
