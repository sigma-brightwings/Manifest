# Who is looking for work, and what they think they are worth — design

Date: 2026-12-16. Status: **approved by Astra 2026-12-16 ("yes, plan and build the hiring design")**

## Intent

Astra: "on the next real release those crew must be hired, either with the
mining ship itself or at a mining head where people are looking for work.
That means we need a demographics for persons, job title and what they think
a reasonable wage for their skill level is."

So the two crew a mining start needs become two people you chose and pay,
and who is in a port's hall says what kind of port it is.

**Test build:** two crew free at the mining start. Already on `mining-test`
(commit b23c2ce). **That commit must not reach master**; this replaces it.

## How it works today (measured, 2,321 ports in three seeds)

- Every port has a hall of 2 to 5 people, turning over every two days. The
  average is 3 to 4 everywhere; a mining head has 3.2.
- Gunners, engineers and pilots are equally likely at every kind of port. A
  mining camp offers as many gunners as a naval carrier.
- The wage depends on skill alone: 39 to 97 cr a day, with a signing fee of
  819 to 2,115 cr.
- You can already talk somebody down, once, to 85% of the wage.
- Yards sell ships empty.

## Goals

- The people at a port fit the port.
- Everybody has a job title, an age, a working life and a home, and you can
  read them before you sign them.
- Everybody asks for what they think they are worth. Some are wrong.
- A miner can get a working crew of two with the ship or at any mining head.

## Non-goals

- New crew roles. A title is what somebody has done; what they do aboard is
  still gunner, engineer or pilot.
- Morale, friendships, families, or a population simulation.
- Changing the pay of anybody already signed, in any save.

## Approaches

1. **Titles as decoration on today's hall.** Quick, but a mining head would
   still be full of gunners.
2. **Draw each person from the port they are standing in (picked).** One
   table says who turns up at each kind of port; the rest follows from it.
3. **Simulate a labour market per system.** People move, wages rise and fall.
   More than this needs, and it would have to run while you are elsewhere,
   which nothing in this game does.

## A person

| Field | Where it comes from |
|---|---|
| Name, role, skill 1 to 5 | as now |
| **Title** | the port's table below |
| **Years worked** | follows skill: green 0–3, steady 2–8, good 5–15, excellent 10–25, exceptional 18–35 |
| **Age** | 18 plus years worked, plus 0 to 12 |
| **Home** | a world or station in the system, or a nearby star for one in four |
| **Why they are looking** | one line: contract ended, ship sold, laid off, first berth, wants to see somewhere else |
| **Ask** | what they think they are worth, below |

## Who turns up where

Chance of each role, and the titles they come with.

| Port | Engineer | Pilot | Gunner | Typical titles |
|---|---|---|---|---|
| Mining head | 60% | 25% | 15% | drill hand, rock engineer, ore hauler, site guard |
| Refinery, reprocessing, milfuel | 60% | 25% | 15% | plant engineer, reactor tech, tanker pilot, plant guard |
| Shipyard | 55% | 35% | 10% | fitter, drive engineer, test pilot, proving gunner |
| Farm | 35% | 50% | 15% | rig mechanic, crop hauler, range guard |
| Station, highport | 30% | 45% | 25% | ship's engineer, shuttle pilot, liner pilot, escort gunner |
| Naval carrier | 25% | 25% | 50% | ex-navy gunner, deck engineer, navy pilot |

**A mining head always has at least two people, one of them an engineer**,
whatever is said about you. Otherwise a bad name could stop a miner working.

## What they ask

`ask = today's wage for their skill x port x opinion of themselves`

- **Port:** 0.9 where development is low to 1.15 where it is high. Trades the
  port is short of ask 10% more.
- **Opinion:** 0.85 to 1.20, each person's own. Somebody over 1.10 is said to
  "think well of themselves"; under 0.92, "could ask for more".
- Rounded to whole credits. The average over a galaxy must stay within 3% of
  today's, so nobody's running costs jump.
- The signing fee moves with the ask.
- Some will take less if asked: the haggle the game already has, a fifth off
  the fee and 15% off the wage, once. (A second discount was dropped as built.)
- **What you agree is fixed** and kept with the person in the save. Crew
  signed before this keep exactly the pay they have.

On the card: `Teo Rask · rock engineer, 41 · good, 14 years · asks 79 cr a
day (usual for the skill: 68)`.

## With the ship

- **At a yard:** a hauler or a tug comes with an offer: her last two hands, an
  engineer and a pilot, steady or good, who know her. Sign both, one or
  neither. The fee and wage are as above; no discount, no extra.
- **A mining career** opens with that offer on the pad beside you.
- **The demo link** opens in space beside its rock, so the same two are
  already aboard, on a day's trial. The first thing on screen is their offer:
  sign them or not. If you do not, they leave at the first dock, and the
  nearest mining head is named.
- Until they are signed they do not count as crew: they cannot found an
  outpost.

## Where you meet them

The same people are already the ones standing in the crew hall on foot. Their
title and age show on the card there, and talking to one gives the years,
the home and the reason.

## Constraints

- A person is the same person each time you look: drawn from the port and the
  two-day window, in a new stream, so today's names, roles drawn elsewhere
  and everything else in the seed stay put. The hall's own roles do change.
- Additive save fields; save version stays 6.
- Every refusal says why.

## How we will know it works

- Over three seeds, each port's mix is within 4 points of the table.
- Every mining head in every window has two people and an engineer, also with
  the worst reputation.
- Average ask within 3% of today's wage.
- An older save pays its crew the same to the credit.
- From a fresh mining career and from the demo link: hire two and found an
  outpost, without visiting a second port.

## Claude's calls, for Astra to change

All the percentages and titles, the opinion range, the trial day on the demo
link, and that a title has no effect of its own yet.

## Births, deaths and new applicants (added 2026-12-16)

Astra, while this was being built: "demographics means births and deaths, and
new applicants into the job market while the game plays out". So a hall is not
a list that is re-rolled. It is the part of a working population that happens
to be between jobs today.

- **Every port has 26 to 54 working people** of its own (more where it is more
  developed). Each has a whole life: born on a day, starts work at 18 to 23,
  works, and stops at 58 to 70, or dies first. Dying young is likelier where
  development is low: 22% of working lives at the bottom, 10% at the top.
- **When one stops, somebody else comes of age** and starts: green, looking
  for a first berth.
- **Work comes in contracts** of 100 to 420 days, with 10 to 30 days between
  looking. The hall is whoever is looking. Wait, and the same person comes
  round again, older, better at it, asking more.
- **Skill comes with years**, up to what that person has in them: steady at 2
  years, good at 5, excellent at 10, exceptional at 18. This replaces the
  table of years above: a steady hand of thirty years is a real person.
- **Somebody you sign is gone from the hall** for as long as they are yours,
  and for good if they die.
- **The world itself** has births, deaths and growth by its development, shown
  in the hall with who started, retired and died there this year.
- **On the clock, like everything else:** a life is a function of the seed and
  the date. Skip a year and the right people are older, gone and new.

Not changed: trade still reads the population a world was generated with. A
world that grows does not yet buy more. Crew aboard show their right age but
do not improve, retire or die of age.

## Family lines (added 2026-12-16)

Astra: "add family lines, so that powerful groups are inter-related by surname
or naming convention also."

- **Houses.** Three to each empire (one rules), one to each minor power, three
  to the Syndicate, one to each outlaw band. A surname belongs to one house.
- **Naming.** Each empire names its people its own way, so a name says whose
  it is: `Imre vos Karrow`, `Priya Karrow-Dell` (both parents' houses),
  `Karrow Imre`, `Imre Sabinar Karrow` (a parent's name in the middle), or
  `Imre Karrow of Thalun`. A minor power's house uses its empire's way. The
  Syndicate uses a by-name: `Imre "Candle" Karrow`.
- **Related.** The head of every house married out of it: rulers into rival
  rulers' houses, minor powers into their empire's, bands into the Syndicate,
  and the Syndicate into the trading families whose names are over the doors
  of trading houses you can already use.
- **On the clock.** Heads are born, marry, have children and die; the heir
  takes over. Skip ten years and the right people are in charge.
- **Where you meet them.** A FAMILIES tab in the encyclopedia, for powers you
  have met. Some naval and police commanders, customs officers, Syndicate
  faces and outlaw captains are kin, carry the name, and say so if asked.

Not done: houses do not yet start wars, offer jobs or remember you as a family.
