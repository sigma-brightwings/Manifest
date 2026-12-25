# Sabotage on foot — design

Date: 2026-12-24. Status: **the rooms are built; the mission is a draft, waiting
for Astra**. No mission code is written.

## Intent

Astra, 2026-12-24, on a call: "on stations I want there to be a bit more
explorable geometry. We're gonna need that if like going into a station to
sabotage it is going to be a like actual mission that can be completed."

And of where: "a reactor room. Like you know how in Deep Space Nine there's like
a fusion reactor at the base of the station", "or the computer console, slash
data center. That would almost certainly be aboard every major … something needs
to keep track of all the comings and goings of the ships. And the markets and the
like harbor master, and all of their staff … you need like a station's
administration console or something." Then: "if you remember the game Command and
Conquer Renegades" (each building there had a master terminal inside; taking it
out took out the building).

Later the same day, of what powers it: "Make it fission." Every station already
ran on a fission reactor (2026-10-15, economy.js), so the hall is one. And of
carrying things: "we still don't have a player inventory system, or anything of
the sort." So nothing in this plan is carried by hand.

Earlier (2026-10-19): "if you want to do a sabotage mission, you got to be able
to get in and out without being detected or identified."

## How it was before

- Every orbital and ground station has one walkable deck, whatever its hull looks
  like: big lock, spine, berths, cargo hall, concourse, bar, crew hall, and the
  berth lifts' lobby. All of it is public, and all of it is on one line.
- A sea platform has a hub, a bar, a crew hall and tubes. A rock outpost has five
  small rooms.
- Sabotage exists only from space: a rock torpedo on the station
  (`mining.js sabotage`). It shuts the berths for 20 days, puts a 30,000 cr bounty
  on you unless you ran silent, and settles the contract (`missions.js onSabotage`).

## What is built

```
 cargo hall ──SERVICE── service way ──SERVICE── concourse
                         │        │
                   data center   reactor hall
                         └─ crawl ─┘        crouched; people never enter it
```

Every target room has two ways out. Each has one console, and one person on shift
beside it.

## How a mission would play

1. **The job.** From the places that already let sabotage: a fixer, or the last
   chapter of the two sequel chains. It names a station and a target.
2. **In.** You dock like anybody, and walk off with nothing in your hands. There is
   nothing for a customs scan to find.
3. **Through.** The public deck is free. Past a SERVICE door you are somewhere you
   should not be: anybody who sees you starts to wonder, and security comes.
4. **The console.** The damage is done at it: hold `E` for some seconds, with the
   person on shift to get round. Wait for them to walk off, or come in by the
   crawl. At the reactor you stop the coolant pumps. The rods drop by themselves,
   but a fission core goes on making heat after it is shut down (fusion would
   simply go out), so the station has to cool it and stay shut down to do it. At
   the administration console you wipe the books.
5. **Out.** Somebody notices after a short while: the pumps' alarm, or a board gone
   blank. Walk, do not run, back to your berth and leave before the station is
   locked down.
6. **After.** Seen and known: the bounty the torpedo has now. Seen and not known: a
   description on the rumour network, and no bounty. Not seen: nothing, and the
   other side pays more.

## Choices for Astra

1. **Does each target knock out something different?** Suggested: yes. The reactor
   shuts the berths, as a torpedo does today. The data center leaves the berths open
   and takes the station's traffic board, market and contracts down for some days.
2. **How do you get caught?** Being seen past a SERVICE door (suggested), a pass or
   overalls you have to get first, or both.
3. **What does being caught do?** Marched out and fined; held and your ship searched;
   or a fight.
4. **Does anybody get hurt?** The core could scram and be cooled in time, or not.
   Suggested: it is cooled in time. Nobody dies of a contract unless Astra wants
   that story.
5. **Can the player's own stations be done to?** The Syndicate already sabotages them
   off screen. This would let somebody be found doing it.

## In order, once chosen

1. Trespass: SERVICE doors matter, and people notice. Useful with no mission at all.
2. The console act, the alarm's clock, and the reactor's effect, on the existing
   `sabotage` contract with a second way to settle it.
3. The data center's effect.
4. The two sequel chapters offered either way, by torpedo or on foot.

Old saves: a contract already signed stays a torpedo job. New state is added beside
`G.sabotage`, never in place of it.
