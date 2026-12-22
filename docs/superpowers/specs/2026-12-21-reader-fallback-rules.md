# When the reader gets it wrong — rules

Date: 2026-12-21. Status: **draft, Claude's rules, for Astra to amend.**

Astra, 2026-12-21: "come up with a set of basic rules for when the embedded
model doesn't work right."

Applies to both readers of typed text: `Messages` (distress calls and hails,
F4) and `Radio` (calls and registration mail). Both already have the same
shape: a phrase matcher that always runs, and the sentence-embedding model
(`src/embedder.js`, MiniLM-L12, offline) that may refine it.

## What "not working right" covers

| | Case | What it looks like |
|---|---|---|
| A | **Never loads** | `lang/` or `vendor/` missing, file://, WebAssembly refused, a throw at load |
| B | **Not loaded yet** | the first seconds after launch (~2.2 s measured on the Crawler) |
| C | **Slow** | a message takes far longer than the ~35 ms measured |
| D | **Breaks mid-session** | an embed call throws or returns nonsense (NaN, wrong length, not normalised) |
| E | **Unsure** | the nearest intent is under the threshold, or two intents are nearly tied |
| F | **Confidently wrong** | a high score on the wrong intent |
| G | **Different machines read differently** | the Crawler with the model, a browser without it |
| H | **Junk** | empty, punctuation, a wall of text, another language, a pasted log |

## The rules

1. **Nothing counts until it has been shown.** Every message is shown as
   "read as …" before it is sent, and only the shown read is acted on. A
   misread is something the player sees and fixes, never something that
   happens to them. *(Already true; stays the first rule.)* Covers F.

2. **The model chooses the intent, never the facts.** Names, numbers,
   amounts, registrations, star names, commodities and who is meant are
   read by the matcher and its word lists only. A model that cannot find a
   registration cannot invent one. Covers F, G.

3. **A denial is the matcher's call.** Whether something was said or
   denied ("not carrying slaves", "I didn't fire on him") is decided by the
   matcher's negation reading. The model's read of that same claim is
   dropped when the two disagree, because small embedding models read
   denials badly (measured on bge-base, 2026-10-18). Covers F.

4. **When they disagree, the exact word wins.** Where the matcher hit an
   anchor phrase, its read stands; the model fills in only what the
   matcher missed (Messages' measured *hybrid* mode). Covers F.

5. **Unsure is said, not guessed.** Under the threshold, or with the top
   two intents within a small margin, the read is "did not follow" and the
   console offers the two nearest readings as choices, plus *edit*. The
   game never picks for the player when it is unsure. Covers E.

   **It is free** (Astra, 2026-12-21). She first chose "Cost patience",
   then minutes later: "wait / it should stay free." So a captain who has to
   ask twice thinks no less of you: a misread is the reader's failure, not
   the player's, and must never cost anything the player cannot see coming.

6. **Weighty intents need more.** An intent that costs something or
   cannot be taken back (a threat, a confession, accepting terms, paying a
   debt, an order that moves or risks a ship, selling a route) needs a
   higher score than a greeting does, and a read that reaches it by the
   model alone, with no anchor phrase, asks for an explicit second
   confirmation: "Read as a THREAT. Send it as a threat?" Covers F.

7. **Never wait for the model.** The matcher's read is shown at once. If
   the model answers within 250 ms it may refine the shown read before the
   player sends; after that it is too late. A read never changes after it is
   sent. Covers B, C.

8. **Two strikes and the model is out for the session.** Two failed embed
   calls (a throw, a timeout, a bad vector) switch the model off until the
   game is restarted. It does not retry in a loop. The console says so in
   one plain line ("reading by phrase: the model stopped answering"), and
   `window.__reader` records the stage and the error. Covers A, D.

9. **Say which reader is reading.** The console's footer always names the
   reader (the model's name, or "phrase matcher") and, when the matcher is
   standing in, why. A fallback that does not say why is indistinguishable
   from a bug (doctrine 5). Covers A, B, D.

10. **The record keeps the read, not the text.** What a sent message was
    read as is saved with it, and every consequence (a captain's memory, a
    war deed, a letter's reply) is worked out from that stored read. A save
    taken on the Crawler and loaded in a browser without the model has the
    same history, because nothing is ever re-read on load. Covers G.

11. **Junk is refused in words.** Empty or punctuation-only text: "Nothing
    to send." Over 400 characters: cut at the limit, and the read-as says it
    was cut. Text with no word the game knows and no confident model read is
    rule 5's "did not follow", not a guess. Covers H.

12. **The cost of a misread is capped.** A relay call charges its fee when
    it connects, not per message, so rewording a misread costs nothing. A
    message sent on a misread that the player confirmed is theirs, as every
    lie in this game is a conscious one (`messages.js`).

## Tests that hold the rules

- The held-out phrase sets run three ways: the matcher alone, with a fake
  embedder that agrees, and with fake embedders that **throw**, **hang**,
  **return NaN** and **return the wrong intent confidently**. In every case
  the game answers, the read-as is shown, and nothing is acted on that was
  not shown.
- Two failures switch the model off; the footer says so; a third message is
  read by the matcher.
- A weighty intent reached by the model alone asks twice.
- A save round-trips the stored reads, and a message's consequences are the
  same with the model removed.

## Open for Astra

1. The 250 ms window in rule 7, and the 400-character limit in rule 11, are
   Claude's numbers, not measured on the Crawler.
2. Is rule 6's second confirmation welcome, or does it feel like the game
   doubting you? The alternative is a red read-as line and one Enter.
3. ~~Should "did not follow" cost the captain's patience?~~ **Decided,
   2026-12-21: it stays free** (rule 5; briefly "cost patience", reversed).
