# assessments (AI-14)

Owner: Goodness, with Toye. Single-script marking: upload, OCR per page, teacher check, AI marking, teacher review, release. Changes to how marks are released need tech-lead review.

The handwritten-marker spec is Princess's status document of 16 Dec 2026 ("Teazy AI exam marking update"). The table shows where each part of it sits in this repo.

## The marker spec in teazy-api

| Spec item                                                                                  | Where                                                                    | State                                                                                  |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| Multi-page upload, typed error for an unreadable page                                      | `documents` (AI-13), one page per request                                | Built                                                                                  |
| Structured flags: kind, page, question, excerpt, reason                                    | `assessments.flags.ts` (`ReviewFlagSchema`)                              | Built                                                                                  |
| Second reader compared with the first, disagreements and indentation flagged               | `compareReadings` in `assessments.flags.ts`                              | Comparison built. The second OCR call and its route in `routes.config.ts` still to add |
| Page-order check with a suggested order for the teacher to confirm                         | `assessments.pageOrder.ts`                                               | Built, with `POST /assessments/:id/confirm`                                            |
| Photo quality at upload                                                                    | `assessments.photo.ts`                                                   | Resolution check built. Blur and lighting need an image library                        |
| Marking check: allocations, capped marks, recomputed totals, low confidence                | `assessments.marking.ts` (`checkMarking`)                                | Built                                                                                  |
| Teacher review, mark changes with who, when, old, new and reason; no release before review | `assessments.state.ts` (`transition`, `applyMarkChanges`)                | Built                                                                                  |
| Human marks and AI-versus-human comparison                                                 | `assessments.compare.ts` (`compareScript`, `summariseAgreement`)         | Built, with `PUT /assessments/:id/human-marks`                                         |
| Cost per script and for a month's volume                                                   | `assessments.cost.ts`, with the price table in `ai/decorators/prices.ts` | Built. Needs measured token counts from staging and an exchange rate for naira         |
| Testing on real, anonymised scripts with teacher marks                                     | `compareScript` plus the eval harness (AI-04)                            | Needs real scripts from Teazy                                                          |

## Rules the code enforces

- An unreadable script (`ocr_failed`) can only go back to `ocr_pending` for a retry. It can never be confirmed or marked.
- `RELEASED` is allowed only from `reviewed`, so no mark reaches a student without a teacher review.
- A failed marking call goes back to `teacher_checked`, so the teacher can retry without re-uploading.
- Marks can be changed in `marked` and `reviewed` only. Every change needs a reason and a mark from 0 to the question's maximum, in whole or half marks. Each real change gives one `assessment_reviews` entry. The total is recomputed on the server.
- The marker's own total is never trusted: `checkMarking` adds up the question marks, caps any mark over its maximum, uses the marking scheme's allocation where one is given, and recommends manual review when any check fails or confidence is under 75.
- A second reading that differs from the first, or indents code differently, is flagged for the teacher. If the second reader fails, the first reading goes on alone.
- No cost figure is guessed: projections use measured per-script costs and an exchange rate passed in.

## Endpoints

All need a Supabase access token; every query is scoped by the user id from it.

| Method   | Path                             | What it does                                                                        |
| -------- | -------------------------------- | ----------------------------------------------------------------------------------- |
| `POST`   | `/assessments`                   | Starts a script: subject, class, curriculum, subject profile, paper, scheme         |
| `GET`    | `/assessments`                   | Your scripts, newest first, with totals and open flags                              |
| `GET`    | `/assessments/:id`               | One script: pages, suggested page order, flags, marks, mark changes, examiner marks |
| `DELETE` | `/assessments/:id`               | Deletes the script and everything recorded about it                                 |
| `POST`   | `/assessments/:id/pages`         | Adds a page; it is read twice, and an unreadable page is kept as unreadable         |
| `PUT`    | `/assessments/:id/pages/:pageId` | Retries one page with a new photo                                                   |
| `DELETE` | `/assessments/:id/pages/:pageId` | Removes one page; later pages move up                                               |
| `POST`   | `/assessments/:id/confirm`       | Teacher confirms the page order and any corrected text                              |
| `POST`   | `/assessments/:id/mark`          | Marks the confirmed script; marks are checked and flagged                           |
| `PATCH`  | `/assessments/:id/marks`         | Changes marks, each with a reason, all logged                                       |
| `POST`   | `/assessments/:id/approve`       | Teacher approves the marks                                                          |
| `POST`   | `/assessments/:id/release`       | Releases reviewed marks; refused before review                                      |
| `PUT`    | `/assessments/:id/human-marks`   | Saves an examiner's marks and compares them with the AI's                           |

## Still open

1. Integration tests against Postgres (Testcontainers needs Docker), including a user-A/user-B isolation test. The service tests use an in-memory repository (`assessments.fakeRepository.ts`).
2. The marking allowance: the module takes a `MarkingQuota`; it needs wiring to `ASSESSMENT_LIMITS` in the usage module (Toye and Oba own it). Until then marking is not counted.
3. Photo blur and lighting checks (need an image library).

Open questions for the tech lead: whether `MARKING_FAILED` returning to `teacher_checked` is right, whether a reviewed script can be reopened before release, the 1,000-pixel photo threshold, and which model the second reader uses.
