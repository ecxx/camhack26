# CLAUDE.md

## Documentation language: ASD-STE100

Write all documentation in **ASD-STE100 Simplified Technical English**. This applies to all Markdown files in `docs/` and to `README.md`. It also applies to new docs and to edits of existing docs.

### Rules
1. Use one topic in each sentence.
2. Use a maximum of **20 words** in a procedural sentence (an instruction).
3. Use a maximum of **25 words** in a descriptive sentence.
4. Use a maximum of **6 sentences** in a paragraph.
5. Use the **active voice**.
6. Use the **imperative** (command form) for instructions. Write one instruction in each sentence. Two actions can be in one sentence only if you do them at the same time.
7. Use only these verb tenses: simple present, simple past and simple future (`will`).
8. Do not use `-ing` forms, except in technical names (for example, "typing indicator").
9. Do not use phrasal verbs (for example, write "start" or "continue", not "carry on").
10. Do not use contractions (write "do not", not "don't").
11. Keep the articles ("a", "an", "the") where they are possible.
12. Use "can", "must" and "do not". Do not use "may", "should" or "might".
13. Give each word one meaning only, and use the same word for the same thing every time.
14. Use the approved STE words where possible. Technical names and technical verbs from the project are permitted (for example: pigeon, flight, RLS, Supabase, interceptor, deploy).
15. Use vertical lists for procedures and for complex conditions. Use numbered lists when the order is important.
16. Start a warning or a caution with a clear command.

### Exceptions
Do not change these to STE:
- code blocks, SQL, commands, file paths and identifiers;
- quoted UI text and product copy (for example, *"Your message to Mum was lost over Swindon."*);
- names of products, libraries and APIs.

## Project docs
- `docs/IDEA.md`: the product concept and scope.
- `docs/TECH.md`: the technical plan (the source of truth for the architecture).
- `docs/TECH-REVIEW.md`: the review of the technical plan.
- `docs/BACKLOG.md`: ideas that are not in the scope.
- `docs/INTERFACE.md`: the contract between U1 and U2 (`src/api/contract.ts` is the code version). Change both together.
- `docs/HANDOFF-U1.md` and `docs/HANDOFF-U2.md`: the state of `main` and the next work of each developer.
- `docs/HANDOFF-DEMO.md`: the state of the branch `u1/demo-forced-events` (the director controls for a live demo) and its next work.
- `docs/HANDOFF-TESTS.md`: how to test the app in a headless browser (with WebGL) against the live database.
- `docs/DEMO.md`: the live demo: the script, the forced events, the preparation checklist and the accounts.
- `docs/detail/FEATURES.md`: the full feature set, with each event, personality and upgrade and their numbers.
- `docs/detail/ARCHITECTURE.md`: a short summary of the technical side.
- `docs/TRACKER.md`: all of the tasks and the status of each task. Update it when the status of a task changes.
