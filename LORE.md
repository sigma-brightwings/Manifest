# Manifest — Lore and Rumours

The story of how humanity got out here, the people in it, and what is said
about them in bars and on the band. Collated 2026-12-15 from the lore
sessions of 2026-12-14 (Astra and Claude, by voice), the in-game text, and
the design notes in `PLAN.md`.

**Status (2026-12-16).** In the game as of 1.7.3: the rumour lines, the bar
arguments and the encyclopedia's HISTORY pages (`src/legends.js`,
`src/lore.js`), and surface ports on the survey map (`src/survey.js`).
Section 8 is agreed but not built, and so is section 3 where it differs from
how jumps work now.

**The guardrail (Astra).** Not No Man's Sky. No mystic drive that crosses the
galaxy on a tonne of hydrogen, no cosmic reveal at the centre of the map. The
mystery stays human and political. Almost all of the founding story reaches
the player as rumour that contradicts itself and is never confirmed. The one
exception is the hunt for Wren's drive (below), which is real.

---

## 1. The setting

- **No alien races.** Everyone is human or android. AI exists, including
  unaligned, rogue AI. AI cores are illegal to trade privately.
- **Alien life exists somewhere** (Astra: the Drake equation says so). Humans
  have only ever found what the precursors left.
- **Three empires**, each a compact core of systems round a capital with
  open space between; **one minor power inside each empire**; **the
  Syndicate**, one organisation across the whole map; and **outlaw bands**
  that split from the Syndicate and hold a few systems in the reaches.
- **The Pax Scientifica**: the galaxy's university, with campuses inside
  every empire (see section 4).

## 2. The founding story

### The precursors and the lanes
A long-gone precursor people, proto-humanoid and archetypal, built slipspace:
a network of corridors in a layer beneath ordinary space, anchored on the
gravity wells of stars, which act as lighthouses. That is why a jump starts
and ends at a star, and why the lanes run where they do. The network is
**totally abandoned**. Why anyone would build it and walk away is the oldest
unanswered question in human space, and it stays unanswered. Their **wrecks**
lie on a few worlds: AI cores, components nobody fully understands, and
knowledge the Pax Scientifica would give a great deal for.

### Lucien Marrow, the first crossing
A Zefram Cochrane-style legend with nothing heroic about him: an alcoholic,
cowardly, perverted, slimy billionaire. Drunk and running from arrest, he
panicked and dived his ship into a star rather than face trial. Instead of
burning up he fell into the lane network and came out at another star. The
schoolbooks call it **the Plunge**, and there are statues. Spacers call him
**the Lightbringer**, and do not mean it kindly. (Astra chose "Lucien" for the
echo of Lucifer, the light-bringer.)

### Barnaby Crane
Marrow's co-pilot, who actually kept the ship flying, and **the ship's slave
trader**. The first ship ever to cross slipspace carried people in chains. The
official histories leave Crane, and the cargo, out.

### The condemned crossings and Cordelia Vashti
After Marrow, nobody knew whether a ship sent into a star would come out
anywhere or simply be vaporised. So the next crossings were made by
**condemned prisoners**, one ship at a time. **Magistrate Cordelia Vashti**
signed the warrants. The record calls her prudent.

### Wren Okafor
- **Why she was condemned (Astra):** she killed a magistrate in self-defence
  when he attempted to violate her. The court saw only a prisoner who had
  killed one of its own. Vashti, from the same bench, signed her warrant.
- **She came back**: not only with charts, but with a **drive off a wrecked
  precursor world** that could be taken apart and reverse-engineered. Every
  slipspace drive since descends from it. Marrow showed a star could be a
  door; Wren is the reason anyone can use one on purpose.
- **Why she is forgotten:** not shame but control. The design she brought
  back, in other hands or made public, would threaten the powers that hold
  it. She is remembered by the Pax Scientifica, and by almost nobody else:
  everybody knows Lenin and Stalin, few know Trotsky.

### The drive and the lock
The drives the yards sell are not Wren's. Each is licensed, governed, and
beaconed. The reason given is safety: an untracked drive is a **missile with
a cockpit**. The reason spacers give is control. Both are true, so players can
argue either side.

## 3. Slipspace physics (as agreed)

*Section rewritten 2026-12-16 from Astra's notes of that day. Not in the game
yet; the game's own encyclopedia does not claim it.*

- **An artery.** Slipspace is not a fast way through space. It is a line that
  already runs from one massive body to another, with other lines branching
  off it. Its walls are alive with light: fibres along the direction of
  travel, pulses running both ways. It narrows from the red mouth to a throat
  and flares again toward the blue, a hyperbola turned about its length.
- **The branches** are where other lanes join. Interdictors wait in them.
- **Two doors, opened together.** Every ordinary drive, civil or military,
  has to tear both ends at the same moment: **red where you go in, blue where
  you will come out**. So the far door stands open for the whole crossing,
  and anybody in that system can see that somebody is on the way.
- **Why blue.** The blue ahead is the light of the place you are going,
  shifted by the hyperbola. You see where you are going before you are there.
- **Braking.** Ships come out at close to the speed of light. They stop on
  their **shields**: charged as strongly positive as they will go and pushed
  into the solar wind, a plasma parachute worn on the front of the ship. The
  blue flash of an arrival is that energy being shed. A quiet red dwarf gives
  less wind to stop on than a bright, busy star.
- **Manners.** The flash goes out ahead of you as hard radiation. You aim it
  away from any inhabited world without a thick atmosphere. It is not
  technically a crime. People remember it.
- **Wren's drive** needs no doors. It goes in at any point, even in empty
  space, and stays under, "like a superluminal submarine", along any path its
  pilot chooses. Nothing in the sky says it is coming.
- **What it does coming out.** With no door to come through, it makes one:
  violet, magenta and white, in a shower of particles, "a localized,
  momentary white hole that pukes out a starship". No solar wind has had time
  to gather round it, so the ship meets all of it at once and its pilot is
  blind: shields white, then Cherenkov blue, then green, then clear. Nobody
  sees you coming; everybody sees where you came through, you last of all.
- **The monopoly is eroding.** By now the Pax and others, with AI, can
  reproduce many features of Wren's drive. Not that.
- **Relativistic kill missiles (RKMs).** *Talk only: Astra, 2026-12-16, "a bit
  of scary lore that we don't actually use in game".* Any slipspace drive fitted to a big
  solid chunk instead of a ship: a rock has no shields, so it does not stop.
  With an ordinary drive the target gets the arrival cloud as warning. With
  Wren's drive it gets none, which is the empires' nightmare and the reason
  the design was locked up. For scale: a 100 m rock (about 1.6 million
  tonnes) at 70% of light speed carries about 5.7 × 10²⁵ J, roughly 13
  billion megatons.
- **The same tool for mining.** Power depends on the fuel in the launch.
  Enough cracks a planet into chunks that gravitationally reattract, open to
  its interior; a small RK cracks a comet or asteroid you are mining, legal in
  an uninhabited system.

## 4. The Pax Scientifica

The galaxy's university, campuses in every empire, tied into strategic
technology the way universities were tied into the early nuclear programmes.
It holds all the knowledge, and **holds some back because it would make
warring too easy**. It keeps Wren's memory alive while helping keep her design
locked away. There is always someone in the **Syndicate** looking for somebody
to break in and steal what the Pax holds back.

## 5. The legends (rumour only, never confirmed)

- **Crane's Ledger.** Supposedly Barnaby Crane's record of everyone he carried
  on the first crossing: names, prices, where they ended up. Never found.
  Families pay smugglers for forged pages, hoping to find their ancestors in
  it. (Crane's Ledger is 23andMe with smugglers.)
- **The Vashti Pardons.** Vashti secretly spared one prisoner in every
  hundred. Nobody knows which, or why.
- **Last Light.** The station at Marrow's star, half shrine and half gift
  shop. Pilgrims buy "Marrow's whisky" and everyone pretends not to know he
  was a drunk.
- **The Okafor Debt.** Wren supposedly had a daughter. Her descendants say the
  empires still owe them for the drive. Every few years someone turns up at
  the Pax with papers that may or may not be forged.
- **The Weeping Lane.** A corridor where ships drop out with one more crew
  member than they left with, and nobody remembers signing them on.
- **The Quiet Fleet.** Every few decades a ship turns up drifting in a lane,
  crew alive, the last month gone from their heads. Lane sickness, the
  empires say. The Syndicate calls it a business opportunity: nobody can
  testify about cargo they don't remember.

*Open note for Astra:* the title card's **Captain Nadia Okafor** shares Wren's
surname. A descendant (tying into the Okafor Debt), or a coincidence to
rename?

## 6. What is overheard

All of these are written into `src/legends.js`. Rules:

- **Bars:** some patrons with nothing about you or their own sailing to say
  tell the story. The rate rises with the crowd: about 22% of what you
  overhear in a nearly empty bar, 29% half full, 42% packed (Astra: more than
  20%, less than 50%, depending on how many are in the bar).
- **The band:** a cruising ship with nothing operational to report sometimes
  says a line on the chatter page (1 window in 8). A ship moored, landing,
  launching, adrift or calling cargo says that instead.
- **Arguments:** two patrons standing together may go at it, a line each.
  Nobody argues in an empty bar; about one pair in three in a packed one.
- **The encyclopedia:** each line you hear is written into the matching
  "What they say" page of the HISTORY tab ("Heard 3 of 8", "Confirmed: none
  of it"), and kept in the save.

### Lucien Marrow and Last Light

Overheard in bars:

- “Ever been to Last Light? Built at Marrow’s star. Half shrine, half gift shop. They sell Marrow’s whisky and nobody laughs.”
- “Last Light pilgrims drink to the Lightbringer. I drink to the poor sods in his hold.”
- “Marrow was no hero. Drunk as a lord and running from a warrant when he hit that star.”
- “They put up statues to the Lightbringer. My grandmother spat every time she passed one.”
- “Lightbringer. You know who else they called that? Exactly.”
- “Rich men do not dive into stars out of courage. He was scared of a courtroom, not of the sun.”
- “Half the schoolbooks say Marrow planned the plunge. Nobody plans that.”

On the ship-to-ship band:

- “inbound Last Light, pilgrims aboard, mind the gift shop queue”
- “raise a glass to the Lightbringer, the old coward”
- “whoever named a station after Marrow never met a Marrow”

### Barnaby Crane and Crane's Ledger

Overheard in bars:

- “Crane’s Ledger is real. Every name he sold, the price, and where they ended up. Families still pay for pages of it.”
- “Bought a page of Crane’s Ledger once. My great-great-grandmother, it said. Forgery, of course. I kept it anyway.”
- “Ask what was in Marrow’s hold. Ask why Crane was aboard. Nobody likes the answer.”
- “Barnaby Crane kept that ship flying and kept the books on the cargo. The cargo had names.”
- “The first ship through carried people in chains. That is why you never see Crane in the history.”
- “Crane flew it, Marrow got the statue. Story of every ship I ever crewed on.”

On the ship-to-ship band:

- “anybody selling pages of Crane’s Ledger, do not. they are all fakes”
- “hold is clean, nothing of Crane’s in it”
- “heard Crane’s logbook turns up for sale every few years. always a fake”

### Cordelia Vashti and the Vashti Pardons

Overheard in bars:

- “Vashti signed Wren’s warrant herself. Some say she knew exactly what her colleague was, and signed anyway to protect the bench.”
- “They say Vashti pardoned one in every hundred she sent. Quietly. Nobody knows which ones, or why.”
- “If the Vashti Pardons are real, somebody in your family tree walked out of a death cell and never said a word.”
- “Vashti signed them one at a time. Prisoners into the sun, and she called it science.”
- “There is a statue of Cordelia Vashti in a capital somewhere. Pigeons know what to do with it.”
- “A death warrant with a star on it. That is what Vashti handed out.”
- “They say Vashti kept a list of every name she sent through. One came back.”

On the ship-to-ship band:

- “clear of the star, better luck than Vashti’s convicts”

### Wren Okafor and the Okafor Debt

Overheard in bars:

- “The record says Wren murdered a magistrate. It does not say what he tried to do to her first. Everybody in that court knew.”
- “Wren had a daughter. Her line says the empires still owe them for the drive. The Okafor Debt, they call it.”
- “Every few years somebody turns up at the Pax with papers saying they are Wren’s heir. The Pax never says no, and never says yes.”
- “Wren Okafor. Say it slow. She is the one who brought the drive back, not Marrow.”
- “They sent her into the star to die and she came back with charts. Charts and a drive.”
- “The Pax lot drink to Wren on the anniversary. Ask one, they go very quiet.”
- “Everybody knows Marrow. Hardly anybody knows Wren. That is not an accident.”
- “My old captain swore Wren’s original drive was never broken up. Swore it on his ship.”

On the ship-to-ship band:

- “fly safe, and fly like the Wren”
- “anybody else hear the Wren’s drive is sitting in a Pax vault somewhere”

### The precursors and their wrecks

Overheard in bars:

- “Nobody built the lanes. We found them. Whoever did is long gone.”
- “Every star is a lighthouse, my teacher said. Somebody had to light them.”
- “Found a wreck once, out past the charts. Older than anything. Nothing living. Sold the coordinates and never went back.”
- “An AI core out of a precursor wreck will buy you a ship. It will also get you hanged.”
- “The Pax pays more for one precursor component than you will make hauling all year.”

On the ship-to-ship band:

- “reading old echoes on the gravimeter here, probably nothing”
- “lane feels rough today. old roads, somebody else’s”

### The drive and the lock

Overheard in bars:

- “The drive they sell you is not the drive Wren brought back. They took the teeth out.”
- “A drive with no beacon is a missile with a cockpit. That is why you will never be sold one.”
- “You think the empires lock up the real design out of greed? Some of it, sure. The rest is fear.”
- “Somebody always claims they have the unlocked drive. Somebody always ends up in the dark.”
- “Faster drive? No. Quieter drive. One nobody can see coming. That is what they are scared of.”

On the ship-to-ship band:

- “beacon on, before anyone asks”
- “saw a ship drop out with no transponder last week. that is how the stories start”

### The Pax Scientifica

Overheard in bars:

- “The Pax knows things it will never print. Ask a Pax fellow about weapons and watch her change the subject.”
- “Half the Pax archive is locked. Not lost. Locked. They decided we cannot be trusted with it.”
- “There is always a Syndicate fixer with a buyer for a Pax data core. Never short of buyers. Short of thieves who come back.”
- “The Pax says it is neutral. Then why does every empire fund a campus?”
- “My cousin cleaned floors at a Pax campus. Said the deepest vault has no door at all.”

On the ship-to-ship band:

- “courier for the Pax inbound, sealed hold, do not ask”
- “heard the Pax archive at the capital got hit again. nothing missing, they say”

### Tales of the lanes: the Weeping Lane and the Quiet Fleet

Overheard in bars:

- “Fly the Weeping Lane and you might drop out with one more crew than you left with. Nobody remembers signing them on.”
- “The Quiet Fleet: a ship turns up drifting in the lane, crew alive, last month gone from their heads. Lane sickness, the empires say.”
- “The Syndicate loves the Quiet Fleet. Nobody can testify about cargo they do not remember carrying.”

On the ship-to-ship band:

- “not taking the Weeping Lane today, going the long way round”
- “drifter in the lane, crew answering but confused. another Quiet Fleet, maybe”

### Arguments overheard in bars

About the story:

- “Wren Okafor never existed. The Pax made her up to look good.” / “My great-grandmother crewed with a woman who flew with Wren. Say that again.”
- “Marrow was brave. Drunk, fine. He still went into the star.” / “He went into the star because the law was behind him. That is not brave, that is cornered.”
- “There is no unlocked drive. There never was.” / “Then why does every empire spend a fortune looking for it?” / “Because they are idiots. Same as you.”
- “Crane was only the pilot. He did not pick the cargo.” / “He kept the ledger. You do not keep the ledger by accident.”
- “Vashti did what had to be done. Somebody had to go first.” / “Somebody did. Marrow. She did not need to send a thousand more after him.”
- “The precursors are not gone. They are just not talking to us.” / “Then they are rude, and I am still not buying one of their cores.”
- “The Pax is right to sit on it. You want every pirate with a planet-cracker?” / “I want to know what is in there. They do not get to decide what I am allowed to know.”

Ordinary bar squabbles:

- “Your round.” / “I bought the last two. You bought one. In March.” / “March counts.”
- “You owe me forty for the berth fee.” / “Twenty, and you know it.”
- “That was my seat.” / “Has your name on it, does it?”
- “My hauler will outrun that bucket of yours any day.” / “Your hauler could not outrun a tax audit.”
- “Who drank my drink?” / “It was abandoned. Salvage law.” / “I went to the head!”
- “You cheated at cards.” / “I counted. That is different.”
- “Your skipper still owes my skipper for that coupling.” / “Your skipper broke that coupling.”

## 7. The encyclopedia's HISTORY tab

Each record page says only what the official history says, short enough for
a small window. The spacers' version lives on its "What they say" page and
fills in as you overhear it, so the dark parts (Crane's cargo, Marrow's
cowardice, what the magistrate did) are found only by listening.

### The slipspace lanes (the precursors)
- Built by: nobody living
- Anchored on: the gravity well of every star
- Found: empty

Humanity did not invent slipspace; it found it. A network of corridors runs beneath ordinary space, star to star, each anchored on a gravity well like a chain on a lighthouse. Whoever built it is gone. What they left are wrecks on a few worlds, and cores that think. Every empire forbids private trade in the cores.

### Lucien Marrow (the first crossing)
- Known as: the Lightbringer
- Remembered for: the first crossing
- Co-pilot: Barnaby Crane

The official history: Lucien Marrow, industrialist and captain, steered his ship into a star and came out at another, proving the stars were doorways. The schoolbooks call it the Plunge. There are statues.

### Barnaby Crane (the first crossing)
- Role: co-pilot
- In the schoolbooks: barely

Marrow’s co-pilot on the first crossing. The official histories give him a line, if that: he flew the ship while Marrow made the decision. What the ship was carrying, they do not say.

### Cordelia Vashti (the condemned crossings)
- Office: magistrate
- Signed: the warrants of the condemned crossings

After Marrow nobody knew whether a ship sent into a star would come out anywhere. So the next crossings were made by condemned prisoners, one ship at a time. Magistrate Cordelia Vashti signed the warrants. The record calls her prudent.

### Wren Okafor (the condemned crossings)
- Convicted of: killing a magistrate
- Sent by: Cordelia Vashti
- Came back with: charts, and a drive
- Remembered by: the Pax Scientifica

Condemned for killing a magistrate, and sent into a star. She came back, with charts of the lanes and a drive off a precursor wreck that could be taken apart and copied. Every slipspace drive flying descends from it. Almost nobody outside the Pax Scientifica knows her name.

### The drive and the lock (why the design is secret)
- Every drive sold: licensed, governed and beaconed
- The original: whereabouts unknown

The drives the yards sell are not the drive Wren Okafor brought back. Each is licensed, limited, and carries a beacon. The reason given is safety: an untracked ship that can drop out of slipspace anywhere is, in effect, a missile with a cockpit.

### The Pax Scientifica (the galactic university)
- What it is: a university, with campuses in every empire
- Holds: more than it publishes

The galaxy’s university, and the natural buyer for anything out of a precursor wreck. It keeps Wren Okafor’s memory when nobody else does. It also keeps knowledge back: some of what it has learned would make war too easy, and it does not publish that.

### Tales of the lanes (what crews say about slipspace)
- Officially: navigation error and fatigue
- Unofficially: see what they say

Every lane has its stories, and the empires have an answer for each: navigation error, fatigue, lane sickness. Crews have other names for what happens out there, and some routes they will not fly.


## 8. Design, agreed but not built

### Wren's drive: the original, the lost pieces, and the Phoenix

*Rewritten 2026-12-16. Build plan:
`docs/superpowers/plans/2026-12-16-wren-drive-and-phoenix.md`.*

- **The Pax Scientifica has the original** (Astra), and likely means to build
  the real thing, maybe better than Wren's. It does not say so.
- **The original is not whole.** Before it reached the Pax, Wren took nine
  pieces out of it and hid them where she had found its makers: in precursor
  ruins. That is why the Pax, with all its scholars, cannot finish, and why it
  pays so well for anything out of a ruin. (Claude's bridge between "the Pax
  got their hands on the original" and "the lost pieces"; for Astra to change.)
- **The tenth piece is the heart**, and it never left the vault.
- **The ruins.** About one system in ten. Each has four to eight sites,
  "strewn across rock or embedded in ice, and often in fragments, but still
  worth a fortune" (Astra). Nearly everything in them is fragments.
- **Finding a piece** is like finding Blackbeard's treasure: rumours name a
  star to search, and some of them are wrong. Other people are looking too.
  A piece somebody else finds changes hands; it is never simply gone.
- **Sell one to the Pax and you will never have the full set.** Each one also
  brings the Pax nearer to its own.
- **Wren's Phoenix** (Astra's name) is the ship the ten pieces make: one to
  a galaxy, and the only ship in it that can go under anywhere and come up
  anywhere. She is whatever her pilot needs: hauler, miner, fighter, rescue
  ship.
- **Said in yards:** that the Wren Shuttle, the cheapest ship anybody sells,
  is named after her, and that Pell & Daughters has never explained why. That
  Wren had a daughter is already said in bars. Nobody at Pell will talk about
  it. (Claude's idea, rumour only.)
- **The ending is a choice:** fly her, sell her to one power, give her to the
  Pax, or publish the design and break the monopoly.

### The Pax heist
A Syndicate fixer job: get into a Pax archive and carry out a physical data
core. Who you sell it to catches up with you later through the rumour
system. Reporting the job to the Pax instead earns their standing and a
Syndicate grudge.

### Precursor finds
Not all wreck salvage is black-market: **precursor weapons** you can't buy
anywhere, and a **precursor jump drive** more efficient than yours. Humans
can't read the precursor language, so **there is no manual**; quirks are
learned by use, and the Pax pays a fortune to study them.

### Seeing inside worlds, and getting at what's there
- **Seismic sounding:** drop sounding charges (small nukes if you like) into
  holes in the crust and listen with seismometers at varying depths, placed
  by a team or fired from a bay under the ship, replacing the storybook
  cutaway with a real interior down to the core.
- **Synthetic aperture radar** on the survey, showing the ports that exist
  (first step built, in 1.7.3: surface ports appear on the survey map
  once their ground is covered).
- **Reaching deep ore:** volcanic worlds bring it up themselves; deep-core
  drilling rigs; a rig that sinks a shaft and fills it with thermonuclear
  explosives ("the fastest manhole cover this side of the Orion belt"); or
  cracking the world open with an RK.

---

*The rest of the galaxy's written lore (governments, star classes, port
patterns, world types, the title card's captains) lives in `src/lore.js` and
`src/captain-stories.js`; this file covers the founding story and what is
said about it.*
