### Added (2026-12-24, a test: the FTL radio as mail that writes back)

Off by default. Astra's design: the FTL radio works as an email terminal, not
a live radio. Even FTL is slow between the stars, so an answer takes from a few
seconds to a minute or more, and it should not read like an old adventure
game's parser.

- Options has a new row, **FTL radio replies (test)**, with three settings:
  live calls as they have been; mail with a delay; and the same mail with a
  small language model writing the human part of it.
- In mail, what you send crosses to them, is read, and the answer crosses
  back: a quarter of a second a light year each way and a few seconds at the
  desk. Inside your own system it is near instant (2 seconds), the next star
  is about 10 seconds, right across the map over a minute. When the model is
  writing to you from your own system, the screen says "writing back" until
  the letter is done.
  An arrow on the screen shows it going and coming back. Every answer is a
  letter in the inbox, so you can leave the set, and a thread shows the last
  few letters each way when you open it again. Letters by registration take
  the same time while the test is on, not half a day.
- It is the same rule as orders by mail in 1.9.1-a, so a better radio shortens
  these waits too. An order to one of your ships goes out on her thread, is
  carried out when it reaches her, and is always answered by the game.
- With the model on, captains, a power's office and your own pilots answer
  talk the game had no line for ("do you like flying alone?" used to be "I
  did not catch your meaning"), and may add a sentence of their own under a
  letter of facts. The game still composes every price, port, fee, refusal
  and order and prints it word for word: the model is never given a fact to
  say, and what it writes is checked and thrown away if it names a figure, a
  promise or a person nobody knows. With no model, a slow one or a broken
  one, the game's own lines go.
- An order one of your ships does not take over the radio is never given to
  the model, which would say "following you now" from a ship that has not
  moved. She says so herself: Follow me is given on the Fleet tab, and over
  the radio she can come to you, make for a port, stand down or hold.
- The model is Qwen3-1.7B (Apache 2.0), 1.1 GB, run on the CPU by llama.cpp
  as WebAssembly (wllama, MIT). It is not in the package or the repo: `npm
  run models:writer` fetches it for whoever wants to try. src/radiowriter.js,
  src/writermodel.js, tools/fetch-writer.mjs, test/radiowriter.test.js.
- The desktop shell asks Chromium for SharedArrayBuffer, so the model can use
  more than one CPU thread.

**Saves:** survive, both ways. A letter on its way is saved with its answer
already in it.
