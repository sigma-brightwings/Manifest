# The FTL radio — design

Date: 2026-12-19. Status: **approved by Astra, 2026-12-19, as written** (the six
open questions stand at this design's answers until she says otherwise). No code
is written. Build plan for the first slice:
`docs/superpowers/plans/2026-12-19-ftl-radio-room-and-window.md`.

Companion to `2026-12-19-wars-with-faces-design.md`: the radio is how most of
that design reaches the player.

## Intent

Astra, 2026-12-19, in three messages:

- "increase ways for the game to interact or convey information to the
  player. Perhaps your ship has an FTL radio which can 'call' other star
  systems if you have another ship of yours there, and you can always call a
  communications/market sat"
- "FTL radio should be an instrument you interact with on the top deck, and
  it's basically an email inbox and live-chat between your ship and a rival
  or other ships."
- "make sure it is a reachable room on all models and that the console opens
  its own window which you can't really easily get to from the F 1-F12
  menus."

So: a radio room aboard every ship, with a console you walk to. It holds your
mail, and it lets you talk, live, to places and people in other star systems.

*Claude's reading of why:* the game knows far more than it tells. Today almost
everything reaches the player as a line on the dock or a page of numbers. A
radio gives the world a way to speak to the player in the first person, and a
reason to get out of the pilot's seat to listen.

## How it works today (surveyed 2026-12-19)

- **Interiors are built from each hull's measurements** (`shipdeck.js`), not
  authored. All 23 flyable hulls have one. 18 are a single deck; 5 (capital,
  carrier, meridian, leviathan, crawler) have several, joined by a lift.
- There is no "top deck" by name. The topmost deck is the bridge deck, and on
  a single-deck hull the bridge deck is the only deck.
- **One console opens its own window: life support.** You walk to it and
  press E; it takes the keyboard; it shuts if you leave the deck; and no F-key
  reaches it. Every other thing you can use on foot only says a line.
- Small hulls have no life-support room. Theirs is a console in a service
  crawlspace.
- **Talk is same-system only.** F4 comms reaches ships within 0.75 AU, and
  hailing needs 120 km. You type free text, the game shows what it read it as,
  and the captain answers from lines chosen by their temper. It is all local
  text; no network and no language model.
- **There is no mail, inbox or delayed message** of any kind.
- **Com-sats carry prices and nothing else.** Every world with a port has six
  public relays. You can buy and launch your own (85,000 cr). Prices travel
  the chain at an hour a hop, and a chain may cross three stars before one of
  your own sats must pass it on. `comsats.js` planned mail and rumours as a
  later slice; it was never built.
- There is no "market sat" as a thing you can address.
- **Your other ships** (`G.fleet`) can sit in other systems, but you can only
  give them orders from the system they are in.
- Every captain has a friend and a rival among the other captains. **The
  player has no rival.**
- **Captains never leave their own system.** Each belongs to one star and one
  route there. None competes with the player for work, and the game has no
  lasting record of a captain's death.
- A ship parked in your fleet does not record which star it is at unless it
  is a trading-firm hull, and fleet orders are in-system only: a leg, a work
  loop, a recall. Only trading-firm hulls jump.
- A ship's arrival or trouble is said once, on the spot, and then forgotten.
  Nothing keeps a history of what happened to your fleet.
- You cannot stand up in slipspace, and walking drops time to 1x.

## Goals

- A radio room on every hull, reachable on foot from the pilot's seat.
- A console window with two halves: an inbox, and live calls.
- You can always call a system's communications sat.
- You can call your own ships wherever they are, hear what they see, and give
  them orders.
- You can call captains you know, and one of them can become your rival and
  call you.
- People and powers can write to you, and their letters wait until you read
  them.
- You find out a call is waiting without the radio being a menu.

## Non-goals

- Player-to-player chat or anything over a network.
- A language model writing replies. Talk stays the game's own lines.
- Replacing F4 comms. That is the short-range set at the helm; this is the
  long-range set in its own room.
- Voice.

## Anti-goals

- A fourth trading screen. If the fastest way to use the radio is to read
  prices off it, it has failed.
- A room nobody has a reason to walk to.
- A mailbox of filler. Every letter is from somebody, about something that
  happened.

## Constraints

- Seed and clock, own substreams, no save version bump, refusals with
  reasons, measure first: as in the wars design.
- **Every hull.** A test walks all 23 hulls and proves a path on foot from the
  pilot's seat to the radio. A hull that fails the test fails the build.
- Leaving the seat has to stay a real choice: the ship is not paused while
  you are at the radio.

## Approaches

**A. A page on the F-keys.** Cheapest. Astra ruled it out: the console must
be somewhere you go.

**B. A station on the bridge deck, beside the helm.** Easy to fit on every
hull, but it is a chair and not a room, and it is two steps from the seat.

**C. A radio room on the top deck, with its own door and its own window.**
What Astra asked for. Costs a room on every hull, including the smallest.

**Picked (Astra): C.** The life-support console already shows how a walk-up
window works, so the window is the cheap half. The room is the costly half.

## The design

### 1. The room

A **radio room** on the bridge deck of every hull: a door, a console, a seat.

- On the five multi-deck hulls it is a room on the bridge deck.
- On mid and large single-deck hulls it is a side room off the passage, the
  way life support is.
- On the smallest hulls it is a booth: a door off the passage and room for
  one person to stand at the set. *Claude's call:* a booth with a door counts
  as a room. It must not go in the crawlspace, which you crawl into and which
  already holds life support.

The console is a new usable thing of its own kind, exactly one a ship.

### 2. The window

Walk to the console and press E. A window opens, takes the keyboard, and
shuts when you step away or leave the deck. It is not on F1 to F12 and no key
at the helm opens it.

```
+-- FTL RADIO ------------------------------------- Talon "Sump" --+
|  INBOX  3 new        |  CALL                                      |
|                      |                                            |
|  > Imre vos Karrow   |  Sydorai relay           ready     40 cr   |
|    The truce         |  Bollard "Ninepin"       at Rhoolm         |
|    2 days ago        |  Capt. Sabine Veyne      at Karanis        |
|                      |     under way, will answer                 |
|    Dock families,    |  Capt. Tariq Dusk        will not answer   |
|    Rhoolm            |     you lied to him at Karanis             |
|    We got here       |                                            |
|    9 days ago        |  [Enter] call   [Tab] inbox   [Esc] leave  |
+-------------------------------------------------------------------+
```

A call is a transcript: what you typed, what it was read as, and the answer,
the way F4 comms already works.

### 3. Who you can call

Every line in the list is either ready or says why not.

1. **A system's communications sat.** Astra: "you can always call" one. Any
   world with a port has relays, so any inhabited system answers. It gives
   that system's news and dock talk as of now, the state of any war there,
   and the price of what you ask about.
2. **Your own ships**, wherever they are parked. A report: where she is, what
   she is doing, what her captain has seen and heard there. And orders, which
   today can only be given from the same system.
   *What "orders" means here (Claude's call):* the orders the fleet already
   takes, sent from anywhere. Calling a far ship to you across the stars is a
   new system of its own (fuel, a corridor, an arrival) and is not in this
   design; see the open questions. A parked ship has to start recording which
   star it is at, and an older save's ships get that filled in on load.
3. **Captains you know.** You have somebody's call sign once you have talked
   with them on good enough terms, or once they have given it to you as a
   favour. They are always in their own system, so the only question is
   whether they will take the call.
4. **Your rival** (section 5).

### 4. The inbox

Letters arrive on dates and wait. Each has a sender, a place, a date and an
age. Kinds, all from things that happened:

- **From your ships:** arrivals, trouble, a job done.
- **From people in your thread:** the family you took out of a falling port;
  a captain who owes you; kin of somebody you wronged.
- **From houses:** work that is not on any board, offered to you by name.
- **From powers:** notices that matter and that say why. A licence about to
  lapse under a new flag. A truce ending.
- **From your rival.**

**The mail is a saved, dated, append-only list** (a new field; no version
bump). *Claude's call, correcting the first draft,* which said letters could
all be worked out afresh: most of what a letter reports leaves no trace today.
A ship's arrival is said once and gone; a missed call and a house's offer have
no record at all. So a letter is written into the list at the moment its event
happens, and letters that come from the seed and the calendar (a truce
ending, a house's offer) are written in when their date arrives. Like the
bribe list, nothing in it is rewritten.

**What you can do with a letter:** read it, delete it, and, where it asks
something, answer it. An answer is one of the choices the letter offers
(take the work, turn it down) or a call back to whoever sent it, if they can
be reached. Nothing is typed into a letter. A letter that offers work says
when the offer ends; other letters stay until you delete them.

### 5. A rival of your own

The game has captains with rivals and a player without one. A rival is the
captain who has the most against you **and has seen it for themselves**
(heard-of does not count), once that passes a line. They get your call sign
whether you like it or not.

They call. **They talk only about things that happened** (Claude's call, and
the smaller of two sizes). That means what the game already tracks: what they
saw you do and what they have heard of you, debts, the hunters sent after
you, and, once the wars are in, which side you worked for. They warn you
off, offer a truce when you share an enemy, and tell you what they have
heard, some of it true. You can call them back. If you make it right, the
place is empty until somebody else earns it.

Not in this design: a rival who travels, competes with you for work and can
be killed for good. Captains do none of those today. That rival is a bigger
piece of work with new simulation under it, and should be its own design once
this one is flying.

### 6. Knowing a call is waiting

- A lamp on the cockpit panel and a chime: mail, or a call.
- F4 comms shows one line: how many are waiting at the radio, and from whom.
  It cannot open them.
- A call that is not answered becomes a letter saying they called.
- **A call drops time warp**, the way an encounter already caps it, and rings for a stated
  length of real time: long enough to walk from the seat to the radio on that
  hull (to measure, per hull). *Claude's call:* without this, a pilot at high
  warp would never answer one. Nothing rings in slipspace, where you cannot
  stand up; whatever came in is a letter when you drop out.
- Incoming calls are rare. Most of what reaches you is mail.

### 7. What it does for the war stories

The wars design says news should come "through people, and late". The radio
is the exception the player pays for and walks to: call the relay at a
contested star and hear how it stands today. Letters carry the follow-ups in
"your thread". Houses offer the first three jobs by letter, to you by name,
which is the "people on the board" idea in PLAN.md arriving by another door.

## Build order

1. **The room and the window.** A radio room on all 23 hulls, the reachability
   test, the console window with an empty inbox and an empty call list.
   Looked at on every hull, not only tested: the suite is blind to layout.
2. **Relay calls and your own ships.** Useful on day one with nothing else
   built.
3. **The inbox**, with letters from your ships first.
4. **Captains and the rival.**
5. Then the wars design's slices speak through it.

*Claude's call:* the radio goes **before** "the war is heard". Every later
slice needs somewhere to speak, and a room you can walk into is something to
see within the first week of work.

## To measure before choosing (doctrine 6)

- Which of the 23 hulls have floor for a booth of about 1.2 m by 1.2 m off the
  passage, and what gives way on the ones that do not. Measure all 23 before
  drawing any.
- What a relay call costs, against what a trade run earns, so a call is a
  decision and not a tax.
- Where the rival line sits: how many captains pass it in a normal career,
  and in a pirate's. One rival at a time is the aim; zero for a long while is
  acceptable; five is not.
- How many letters a month a normal career produces. More than a few a week
  is noise.
- How long a walk from seat to radio is on each hull, and what the ship can
  get into in that time.

## Left to the builder

- Module layout, the look of the room, the lamp and the chime.
- The letters and the spoken lines, in the game's own voice.
- How calls reuse the reading of typed text and the captains' answers.
- Tests and their groups.

## Open for Astra

1. **"You can always call a comms/market sat" against the com-sat chain.**
   Today, fresh prices from far away are what the relay chain and your own
   85,000 cr sats are for. If the radio reads out any system's whole market
   live, nobody needs a com-sat. This design says: a call gives news, talk and
   the price of what you ask about, for a fee; the full, standing price feed
   in the trade analyser still rides the chain. Is that the split you want?
2. **Is a booth a room?** On the smallest hulls there may be no floor for
   more.
3. **While you are at the radio, who has the ship?** This design says nobody,
   unless you have a pilot aboard: stepping away is a risk you take.
4. **Should the smallest, cheapest hulls have a radio at all at the start**,
   or is it fitted like other equipment? This design says every ship has one,
   since you asked for every model.
5. **Calling a far ship to come to you.** It is the first thing a player will
   ask of a ship in another system, and today no ordinary fleet ship can
   jump. Is that wanted as part of the radio, or later as its own piece?
   This design leaves it out.
6. **How big a rival?** Section 5 builds the small one, who only ever talks
   about real events. The one who travels and competes is a later design. Say
   if you want the big one first.

## Reviewed

A fresh reviewer read this on 2026-12-19 as the person who would have to
build it. What changed because of it: the mail became a saved dated list;
the rival shrank to what the game can honestly report; radio orders were
limited to the orders the fleet already takes; calls now drop time warp; and
answering a letter was defined.

## Amended 2026-12-20 (Astra)

Astra, 2026-12-20: "This should integrate a basic language model to allow
the FTL radio to let you stay in contact with other captains you have met,
other polities, or even the Syndicate. Any ship with a known ship ID number
as registered with the hull can be sent a message."

This overrides two lines above:

- **The non-goal "a language model writing replies" is narrowed.** The radio
  uses a language model to READ what the player types: the sentence-embedding
  reader the game already ships (`src/embedder.js`, MiniLM, offline), behind
  the same seam `Messages` uses, with the phrase matcher as the fallback. The
  ANSWER is still composed from the game's own lines, chosen by who is
  answering and what they think of you. *Claude's call, open for Astra:* a
  generative model writing the replies is a different size of thing (hundreds
  of MB, seconds a line on the Crawler's CPU, and not the same words twice
  for the same seed); `Radio.useWriter` is the seam left for it.
- **Who can be reached grows:** captains you have met, the powers (a
  polity's office answers at its capital), the Syndicate, and **any ship
  whose registration you know**: type the code and send. A message to a
  registration is mail, not a live call: it is answered by letter.

## Amended 2026-12-24 (Astra): orders by mail, and radios worth buying

- **Your own ships take orders by letter.** This replaces the same morning's
  "orders by voice, not by letter". An order is judged and carried out when it
  reaches her; her answer is written then.
- **Section 3.2's "calling a far ship to you is not in this design" ends.**
  "Come to me" is an order (`src/fleet.js`, COME TO ME): one jump on her own
  fuel, ending on your orbit. Refuelling on the way, fighting beside you, the
  formation and the arrival rift stay with the Follow me design.
- **The basic radio keeps its reach.** What a better radio buys is time: how
  long a message takes to another star. Replies under your own star are near
  instant on any set.
- *Claude's calls, open for Astra:* the two modules' speeds (2.5 and 8), prices
  and hull sizes; that the wait applies to orders on a live call as well;
  that she holds 5 km behind you.
- `Radio.mailOrder` needs no window, so the fleet management room can use it.

## Amended 2026-12-24 (Astra): a test of a writing model

Astra said yes to a test version with a small model writing the replies, and
gave the frame that makes it affordable: an FTL radio is still slow over
interstellar distances, so a reply takes "a few seconds to a minute or more",
and the set is "more like an email terminal than an actual like radio". The
model writes while the letter is under way.

It answers the three reasons above for leaving a writer out, as far as a test
can. The measurements are on a 4-thread cloud machine, not the Crawler:

- **Size.** 1.1 GB on disk. Still too much to ship by default, so it is a
  separate download and not in the package.
- **Speed.** Hidden by the delay between systems; see the pull request for
  the figures. Inside your own system a reply is near instant (Astra: "if it's
  in system, you'll get pretty instant reply"), so there the writing shows:
  the screen says "writing back" until it is done, or for 45 seconds at most.
- **Not the same words twice.** The same seed, model and build gave the same
  letter. Another machine need not, so what is kept is the letter's text:
  a reply is saved when it lands and never written again.

*Claude's calls, open for Astra:* the rate of the delay (`LY_S` in radio.js);
that live calls become mail for everybody while the test is on; that relays
and the Syndicate keep the game's words; and that the model never rewords a
fact. That was tried first and dropped: the three smallest models bent some of
the lines while keeping the figures right, and the 1.1 GB one in use handed
them back almost unchanged.
