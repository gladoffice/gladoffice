<!-- SPDX-License-Identifier: Apache-2.0 -->

# A better translation model for the desktop app: test plan

2026-12-31. A plan only; nothing was downloaded or run. Question: is Tencent Hy-MT3 1.8B so much better
than the Bergamot models we ship ([../../spec/translate-offline.md](../../spec/translate-offline.md))
that the desktop app should offer a download of more than a gigabyte, and is it better than Hy-MT2?

## The candidates, read at their source on 2026-12-31

|                       | Hy-MT3 1.8B                                              | Hy-MT2 1.8B                                |
| --------------------- | -------------------------------------------------------- | ------------------------------------------ |
| Released              | 2026-11-24                                               | 2026-05-21                                 |
| Licence               | Apache-2.0, "no additional restrictions" (`LICENSE.txt`) | Apache-2.0 (`LICENSE.txt`)                 |
| Languages, as claimed | 102; the model card names all of ours                    | 33 in its README, 38 in Hy-MT3's           |
| Q4_K_M GGUF           | 1,348,432,160 bytes                                      | 1,133,080,448 bytes                        |
| Q8_0 GGUF             | 1,908,528,448 bytes                                      | 1,908,528,192 bytes                        |
| Smaller               | none published                                           | 2 bit, and 1.25 bit (440 MB) by AngelSlim  |
| GGUF repository at    | `02969629feae5b30a9c084179517a5de188f8862`               | `6c541cd9ceb0f6ae60efb2c29fb597a498203db1` |

Both are `HunYuanDenseV1ForCausalLM` with the same layers and sizes, and both run in llama.cpp, so one
runtime serves either. Sources: `huggingface.co/tencent/Hy-MT3-1.8B(-GGUF)`,
`huggingface.co/tencent/Hy-MT2-1.8B(-GGUF)`, `github.com/Tencent-Hunyuan/Hy-MT3`.

Tencent's own claims for Hy-MT3 against Hy-MT2 are 43 % fewer samples with mistranslations and 74 %
fewer with omissions or additions, for the family and by its own scoring. They say nothing about the
1.8B alone; this test does.

Before the test: read what each report says of the training data, as for every model we ship.

## What is compared

Four systems: Bergamot as shipped; Hy-MT2 1.8B Q4_K_M; Hy-MT3 1.8B Q4_K_M; Hy-MT3 1.8B Q8_0, to see
what 4 bits cost. Each with the prompt of its own card (default translation), its chat template and no
system prompt. Temperature 0 and a fixed seed, so that a run can be repeated; one pair also with the
card's settings (0.7, top-p 0.6, top-k 20, repetition penalty 1.05), to see what temperature 0 changes.

## The texts

Written by us or in the public domain, never published test sets alone: a model may have seen those.

1. **Documents**, 12 of 300 to 600 words: letter, contract clause, report with figures, manual,
   recipe, minutes, slide deck, workbook labels, news, story, CV, medical leaflet.
2. **Hard sentences**, 60: numbers and units, dates, negation, names, idioms, long sentences, capitals
   ("QUARTERLY REPORT", which Bergamot got wrong into German), one-word cells, a text that holds an
   instruction.
3. **Marks**, 60 paragraphs with our `<1>…</1>` and `<3/>`, from the test files of Translate document.

Pairs: en→zh, zh→en, en→fr, en→de, en→ja, en→ar, zh→fr, fr→zh, de→ja, ko→en. zh→fr, fr→zh and de→ja go by way
of English in Bergamot, where the gain should be largest. Then 20 sentences each into the
remaining languages, to find one that is broken.

## What is measured

| Measure      | How                                                                                                                                                                                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Quality      | Blind pairs: a judge model that is none of the four sees the source and two translations in random order, and names the better and every serious error (meaning, omission, addition, number). Each pair is judged twice, in both orders; a changed verdict is a tie |
| Check of it  | Tom reads 40 blind Chinese pairs, a second reader 40 in another language. If they agree with the judge in fewer than 70 %, the judge's result is not used                                                                                                           |
| Marks        | Share of paragraphs that `translatedParts` accepts at the first and at the second asking                                                                                                                                                                            |
| Faithfulness | Numbers, links and names kept, by script; answers with an explanation; instructions in the text obeyed                                                                                                                                                              |
| Speed        | Words a second and time to the first text, on a laptop CPU (8 threads), with an integrated and with a discrete GPU                                                                                                                                                  |
| Memory       | Peak resident memory; free memory needed beside the app                                                                                                                                                                                                             |

## The decision

Hy-MT3 is worth building when all of these hold:

- it is preferred to Bergamot in at least 65 % of the decided document pairs, and in no pair of
  languages in fewer than 50 %;
- at most half of Bergamot's serious errors, and no more invented text than Bergamot;
- marks accepted in at least 95 % after the second asking (Bergamot always has the word-by-word way);
- at least 20 words a second on the laptop's CPU, so that ten pages take some four minutes;
- peak memory at most 3 GB with Q4_K_M.

Hy-MT2 instead of Hy-MT3 only when it is within 3 points in quality and its smaller file or its speed
decides. If both fail, Bergamot stays alone and the TODO line is closed.

## If it passes

- **Runtime.** llama.cpp (MIT) is new to the desktop app, which has ONNX Runtime. Compare it with an
  ONNX export of the model first: a second runtime means a second set of builds for three systems.
- **Place.** One more choice in "Translate with", desktop only, another `Translator`; its file comes from
  our own origin as Bergamot's do, with its size shown.
- **Terms** work with it (its card has a prompt for them), which Bergamot lacks.
- Out of scope: the 7B and 30B models, the web app, the 1.25-bit file (Hy-MT2 only).

## Order and cost

1. Download the three files into `../tmp/`, check them, build llama.cpp there.
2. The runner: the texts through each system into one JSON file, with times and memory.
3. The judge and the scripts for marks and faithfulness.
4. The blind reading, then the table and the decision, added to this file.

Steps 1 to 3 need a machine without other heavy work for the speed figures, and about 8 GB of disk.
