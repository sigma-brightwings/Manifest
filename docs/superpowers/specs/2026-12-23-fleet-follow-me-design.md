# Follow me — a fleet ship that flies and fights beside you — design

Date: 2026-12-23. Status: **approved by Astra on 2026-12-23 ("Approve Follow me design").
Nothing is built yet; each stage gets its own plan.** A fresh
reader checked it as a builder would on 2026-12-23; the five gaps they found are closed below
(sections 1, 2, 3a, 4 and 8) or are in the list of calls for Astra.

This is the first of the fleet orders Astra asked for on 2026-12-21 ("we want to be able to
issue orders to our fleet ships without being onboard"). The others she named (Hire crew,
Upgrade, Trade best route, Go to orbit around a body, Land at X,Y and mine) are separate
designs and are not here.

## What Astra asked for, in her words

- 2026-12-21: "Create a few macros for fleet commands, like "Hire crew" "Upgrade" "Trade
  (requires a market analyzer) - best route" and "Follow me"".
- 2026-12-23: "they should fly beside you, and either above, behind or alongside, flying in
  formation that the ship attempts to keep, regardless of pilot maneuvering, but if that ship
  isn't already in system, first the FTL radio is used to call up the follower ship, and if
  it's at another port a star over, it must perform a slipspace jump. That means it should
  delay a little bit."
- "The "Fleet" tab on the F5 menu should allow you to send an FTL radio message and have the
  ship come to you, but not if it will get stranded along the way; in that case, it must plan
  a route to get to my position when I send the FTL radio message, but with a stop for
  refuel/repair along the way if jump fuel is too low to perform the jump in on my position."
- "Under the "Fleet" tab, there should be a frame called "Formations" - there are a few to
  choose from but basically you can tell it how far off the ship to maintain distance so we
  don't have any kersploded ships because of a slipspace aperture opening amidships."
- On fighting: "fight beside me if the ship has equal or better weapons aboard to use.
  Missile launch logic should follow the logic of the type of seeker head the missile will
  use, so we don't have ships firing their whole load of SARH missiles thinking that its
  trying to defeat some kind of countermeasure like flares or chaff; etc."

- 2026-12-23, on three calls put to her. On racks: "missile racks go with the ship, not the
  pilot. Missile count can be swapped". On losing a ship: "unless the attacker also blows up
  their escape pod too, then everyone aboard is KIA. This is not considered your fault, but
  they are your crew and not being able to save them should hit the player emotionally to
  some extent." On police and hunters emptying a rack: "36 seconds of just missile after
  missile is both a waste of missiles and not how pilots actually fight, and then it just
  becomes a war of attrition over whose countermeasures last out the longest. That's why we
  added different missile types."

## Why

My reading, for Astra to correct: she wants a fleet that is with her, not a list of hulls
parked somewhere. A ship she has bought, fitted and crewed should be able to come when called,
keep station on her wing, and be worth what was spent on it when a fight starts. The fit has
to matter, or buying a better gun for a second ship means nothing.

## Goals

1. From the F5 Fleet tab, tell an owned ship to follow, and tell it to stop.
2. A follower near you is a real ship: it steers into a slot beside you with its own thrust,
   lags when you manoeuvre hard, and catches up.
3. A follower elsewhere comes to you: across the system on the timetable, across the stars by
   slipspace, and never by a route that leaves it out of fuel.
4. A follower's arrival never opens an aperture inside or against another hull.
5. A follower fights beside you when its weapons are a match for what is attacking, with the
   guns and missiles actually fitted to it.
6. Any ship that launches a missile decides to launch from what that missile's seeker can and
   cannot do.

## Non-goals

- The other fleet orders (hire, upgrade, trade, orbit, land and mine).
- Fleet ships fighting on their own account when you are not there.
- Wing commands beyond Follow and Hold ("attack my target", "cover me", "go home").
- Formations for NPC flights.
- A seeker read-out on the HUD for your own or incoming missiles.

## Anti-goals: these would make it a failure even if it worked

- A follower that is welded to its slot and turns with you like a decal.
- A follower that strands itself, or silently fails to come, with no reason given.
- A follower whose fit does not change how it fights.
- Followers that eat the frame budget, or stop time warp, just by being there.
- A save that an older build cannot read, or a save version bump.

## Constraints (from CLAUDE.md and PLAN.md)

- Seed determinism. Nothing here draws a new random number for the world; routes and
  timetables are closed-form from the clock. Combat rolls use the streams combat already uses.
- "Anything far away should still be moving": a follower in transit is a record on a clock,
  and what it has done by the time you look is computed, not simulated.
- "Additive changes, and do not bump the save version." New fields on a fleet record and on
  the career are optional, with defaults when absent.
- Refusals carry reasons. Every "she cannot" below names why and what would change it.
- Measure before choosing thresholds, over 20 to 40 seeds or every hull pair as fits.
- PLAN.md, "Later — the player commands a fleet": "Owned ships far from the player must ride
  rails like everything else, or the frame budget goes."

## What exists today (read from master at `f130962`, 1.9.0-a)

- An owned ship is a record in `G.fleet` (`src/fleet.js`). It has hull id, fit, cargo, fuel,
  reaction mass, hull points, scars, crew, port and star. It has no position.
- Orders exist inside one system only: `Fleet.order` flies a record port to port on a
  timetable (`planLeg`, `legTimes`), needs a pilot aboard, and charges reaction mass up front.
  While under way it shows as a route in `sys.traffic`. "IN-SYSTEM ONLY, for now… A jump is a
  different object" (fleet.js:409).
- The only owned hulls that jump are those lent to a trading house (`src/tradingfirm.js`), as
  arithmetic: one hour to depart, `Galaxy.jumpSeconds`, then an inbound leg. The firm never
  changes `rec.fuel`. There is no route finder over more than one jump.
- A record never refuels jump fuel or repairs at a port.
- The F5 Fleet tab (`drawFleetTab`, src/screens.js:3767) is read-only: "Nothing here is a
  button". **Fault:** on that tab, arrows still move the hidden inventory selection and
  Delete or Backspace still jettisons the selected cargo (main.js:4606).
- The FTL radio (`src/radio.js`) sends `order.goto/recall/hold/report` to your own ship. A
  live call acts at once at any distance and has no relay requirement; she needs someone
  aboard to answer and a pilot to obey. The set opens only on foot in the radio room
  (Astra, 2026-12-19: no F-key opens it).
- Live NPC ships are steered by `Sim.steerNpc`. Mode `'alongside'` holds an offset in the
  player's own frame (`spec.slot.off`, right/up/forward), matches velocity and attitude, and
  is used for tube docking. This is the steering to build on.
- `Combat.liftTrader` turns a traffic route into a live spec. A lifted ship gets a fixed
  trader gun (2 damage, 8 km, 0.9 damage a second), a class hull of 50 points for most hulls,
  and 0.005 km/s² of thrust. Nothing of the record's fit, hull or crew reaches it, and nothing
  that happens to it is written back. If it is killed, the record is untouched.
- Live NPCs are frozen while you cruise, put back on their rails when you jump, and put to
  sleep beyond 5,200 km or when you dock. Any awake NPC caps time warp at 500x.
- Only your own ship has a visible arrival rift. It is drawn 0.4 to 3.0 hull lengths behind
  the arriving ship and stands 1.6 hull lengths tall (`ARRIVAL_RIFT_RUN`, `ARRIVAL_RIFT_H`).
- Missiles (`MISSILES`, src/combat.js:890): Hawk and Bootleg are infrared, Goshawk is
  semi-active radar, Osprey is active radar, Starling is an unguided rocket. Only the
  player's missiles have seekers. Semi-active illumination is wired to the player's ship and
  the player's lock. Decoys and the isotope flare lure infrared rounds only. There is no chaff.
- The only NPC missile is the police and hunter round (`POLICE_MISSILE`), which has no
  seeker. Its launch gate is range, 18 s spacing and three rounds, with a 40 s flight, so a
  ship can have its whole rack in the air in 36 s. No NPC can fire a missile at another NPC.
- NPC decoys are thrown at every guided round, including radar rounds they cannot lure.
- A fleet record does not store missile racks. Racks stay on the player when hulls change.
- The HUD already compares firepower: `Combat.npcArmament` gives their damage a second over
  yours, and reads "out-guns you" above 1.25, "you out-gun them" below 0.8, "even" between.
- No NPC deliberately fights for the player today.
- People adrift already exist (`src/outside.js`): `G.adrift` holds a record for each hand,
  and one cast off in a rescue pod (`castAdrift`, `pod: true`) makes its own air, shows as a
  beacon you can steer at, and is brought in by flying to it (`pickupAt`, `recover`). Nothing
  can shoot a pod today. An `escape_pod` hull is in the hull library, unshielded by rule
  ("a pod that could be shielded would be a pod somebody argued about shooting"), and not
  yet flown by anything.

## Approaches

**A. A real ship built from her record (chosen).** Near you she is a live spec made from the
record: its hull points, its thrust, its fitted guns and racks, its crew's gunnery. She steers
with `'alongside'`-style slot keeping. What happens to her is written back. Far from you she
is a record on a clock. Largest build; the only one in which the fit matters and the
formation is flown.

**B. Formation now, stock weapons.** Use `liftTrader` as it is. Quick, but she carries the
0.9 damage-a-second trader gun whatever is fitted, so "equal or better weapons aboard" could
never be true. Rejected for that.

**C. A ship on rails beside you.** Position computed from yours in closed form, as rail
escorts do (`escortState`). Cheap and exact, but she is welded to the slot, which Astra's
"attempts to keep" rules out, and a fight would be numbers. Rejected.

Astra was shown these on 2026-12-23 with A recommended, and approved the design built on A.

## The design

### 1. Who can follow, and the order

- Any owned ship that is yours to command: not a partner's ship, not lent to a trading house,
  not on a work loop. A ship already on a port-to-port order can be told to follow; the old
  order is dropped when the new one is accepted.
- She needs a pilot aboard and someone to answer the set, as orders do now. Arrears refuse
  it, as they refuse orders now. (Every hull has a radio room since 2026-12-19, so there is
  no "no set fitted" refusal to write.)
- The order is stored on the record as `rec.follow = { t0 }` and stands until you send Hold.
  It is saved. A record without the field is not following. The formation is not on the
  record: it belongs to the career (section 2).
- At most **three** live followers at once (my number, to be confirmed by measuring the
  frame cost of one, two and three beside the player in a busy system). A fourth is refused:
  "Three ships are on your wing already".

### 2. The Fleet tab

The tab becomes a page you can act on. Up and Down select a ship. **Enter** sends Follow me
and **Backspace or Delete** sends Hold; each is also a click. The selected ship's report is
shown under her, so it needs no key. While the tab is open its keys are its own, which also
ends the hidden-jettison fault. The page keeps its present lines for each ship and adds, for
the selected one, what Follow me would do before you send it.

*Corrected while planning stage 1 (2026-12-23):* the first draft put Follow me, Hold and
Report on F, H and R. Those are thruster keys, and Astra's standing rule is that F "must
reach the ship from every screen". The mock below still shows the first draft's letters.

```
FLEET                                         FORMATIONS
> Kestrel   Sump     Orysh Highport, 4.7 ly   ( ) Astern
    route  Orysh > Mirven, 1 jump             (o) Abeam, starboard
    fuel   14 of 20 t, enough                 ( ) Abeam, port
    cost   0 cr      arrives in 1 d 9 h       ( ) Above
    [F] Follow me   [H] Hold   [R] Report     ( ) Echelon
  Mule      Heavy Tug  on your wing, abeam    keep off  [ 2.0 km ]   least 0.8
```

- **Radio rule.** Astra's 2026-12-19 rule stays for typed calls and mail: those are still
  sent only from the set in the radio room. The Fleet tab sends the fixed fleet orders and
  nothing else. This narrows the earlier rule and is here because she asked for it by name.
- The same orders are added to the radio's own phrase lists (`order.follow`, and `order.hold`
  given its first real effect), so a typed "follow me" at the set does the same thing.
- **Formations frame.** Five to choose from: Astern, Abeam starboard, Abeam port, Above,
  Echelon (astern and to one side). One distance, "keep off", applies to the formation. It
  cannot be set below the least safe distance in section 6, and the frame shows that least.
  The choice is per career (`G.formation = { id, keepKm }`), saved, and is the one place it
  is stored. It applies to every follower, and changing it moves ships already on your wing.
  Several followers take successive places outward along the formation, one keep-off apart,
  in the order they joined. If a hull joins whose least safe distance is above the keep-off,
  the keep-off is raised to her least for the whole formation, and the frame says so.

### 3. On your wing: a live ship from the record

- When a following record is in your system and within waking range, she is lifted into a
  live spec built from the record: hull points from `rec.hullHp` against the hull's own
  maximum, thrust from the hull table and her all-up mass, shield from her fit, guns and
  racks from her fit (section 7), gunnery from her crew.
- She steers by the `'alongside'` rule generalised to a formation slot: aim at the slot in
  your ship's frame, match your velocity, close at a speed she can brake from, match your
  attitude once close. She is limited by her own thrust, so a hard turn or burn leaves her
  behind and she works back. If she is more than a set distance out of place for more than a
  set time the tab reads "falling behind" (both to be measured against each hull's thrust).
- **Cruise.** When you engage cruise she engages with you and is carried in her slot until
  you drop out. Ships of yours that are out of place when you engage come along from where
  they are and close up afterwards. A follower with a failed drive cannot cruise: you are
  told before you leave her ("Kestrel cannot cruise: drive damaged"), and she follows on the
  timetable.
- **Time warp.** A follower does not count toward the 500x cap that other awake ships apply.
  Above a warp at which steering would be unstable she is held in her slot.
- **Docking and landing.** When you dock she berths at the same port if it has a berth for
  her hull, and otherwise holds a parking orbit off it. When you land on a surface she holds
  orbit above. She lifts and rejoins when you leave. Berth fees are the port's usual ones.
- **Your weapons and her.** Your guns, turret, missiles and rockets do not fuse on or damage
  your own followers. This is deliberate: Astra's concern is ships lost by accident.
- **Reaction mass.** Formation flying does not burn her reaction mass in this design. Jump
  fuel is real (section 5). Charging thrust in formation is left out until someone misses it.
- **Writing back.** Hull points, scars, shield state, ammunition and racks go back to the
  record whenever she stops being live: you dock, she falls asleep, you jump, the game saves.
- **Saving.** A save made with followers on your wing loads with them in their slots.

### 3a. Where she is when she is not on your wing

A record has a port and no position, and legs are planned from one body to another. A
follower spends time at neither a berth nor your side, so the record gains one state:

- **`rec.orbit`** names a body in her star (a world, a moon or a port) that she is in orbit
  about. It is set whenever she stops being live away from a berth. Legs are planned from it
  exactly as they are planned from a port. (First drafted as `rec.follow.at`; moved off
  `follow` while planning stage 1, because Hold clears `follow` and she is still in orbit.)
- **`rec.port` always names a real port**: the last one she lay at. An older build reads her
  as berthed there. That is wrong by a leg and harms nothing, and it keeps the save readable.
- **You pull away from her** (she falls asleep beyond waking range): she takes up orbit about
  the world nearest where she was, then comes after you as section 4.
- **You jump away before stages 4 and 5 are built:** she waits in orbit about the world
  nearest where you left. The order stands; the tab reads "waiting at Mirven IV: she cannot
  follow a jump yet". She rejoins when you come back.
- **Hold**, sent to a ship on your wing: she takes up orbit about the nearest world and stays.
  Sent to a ship on a leg or in a jump: she finishes it and stays at its end. Hold clears
  `rec.follow`; she can then be ordered to a port in the usual way.

### 4. Coming from elsewhere in the same system

- She leaves on a timetable leg whose length is the distance to **where you were when the
  message was sent**. Reaction mass is charged as an order charges it now.
- **The leg ends at you, not at a port.** When her clock closes the leg and you are still in
  the system, she is lifted at waking range from you, on the side she came from, with her
  velocity matched to yours, and steers in to her slot. (Hunters already arrive this way,
  2,500 km off.) You may be in deep space or a high orbit; it makes no difference. She is
  never a live ship far from you.
- If she passes within waking range of you on the way she is lifted there.
- If you have left the system she takes up orbit as section 3a and plans again. The order
  stands until Hold.
- She is a route in the traffic list throughout, as an ordered ship is today.

### 5. Coming across the stars: the route and the fuel

- A record that jumps **burns its own jump fuel**. The cost is `Galaxy.jumpPlan` for a
  ship-shaped view of the record (hull, fit, cargo, fuel on board), so her drive class and
  her load count exactly as yours do.
- **Route finder (new, `Fleet.routeTo`).** Stars are nodes. A jump is an edge when she could
  make it on a full tank and may enter the star (transponder, as `barredFrom`). The route is
  the one that arrives soonest, by Dijkstra over jump time plus time spent at stops. It is
  closed-form and has no random draw. She will not take a jump that would arrive dirty.
- **Stops.** She needs a stop wherever the fuel aboard will not cover the next jump. A stop
  is a star with a port that sells hydrogen. She fills to what the rest of the route needs,
  at that port's price, from your account. **Repair:** at a stop with a yard she also repairs
  if her hull is below 60 % or her drive is damaged, at the yard's price (60 % is a first
  number). A stop costs the inbound leg to the port, one hour alongside, and the leg out.
- **Before you send**, the tab shows the route, each stop, the fuel, the estimated cost and
  the arrival time. `F` sends it as shown.
- **Refusals, each with its reason:** no drive core fitted; no pilot; nobody aboard to
  answer; no route even with stops ("no port with fuel within her reach: she makes 6.1 ly on
  a full tank and the nearest is 7.4"); a barred star on every route; your account cannot
  cover the first stop.
- **Money runs out on the way.** She never starts a leg she cannot finish. If your account
  cannot cover a stop when she gets there, she waits at that port and a letter says why and
  what she needs. She goes on when it can be paid.
- **Time.** A jump takes her what it would take you: `Slip.hoursPerLy` for her mass, plus an
  hour to leave. Mirven to Orysh, 4.69 ly, is about a day and a half of game time. This is
  the "delay a little bit"; time warp passes it. In transit the tab reads "in slipspace,
  Orysh > Mirven, arrives in 1 d 9 h". The transit is stored as `rec.transit` (legs with
  start times) and closed by `Fleet.tick` on the clock, so it runs whatever you are doing.
- **Where she is aimed.** The star you were at when the message was sent. If you have gone
  when she arrives she plans again from there, as in section 4.

### 6. Arrival, and the aperture

- If you are in the system when she arrives, and awake to see it, she comes out of slipspace
  the way you do: a blue rift opens, she comes through braking on her shield, and she closes
  to her slot. This is the first rift for a ship that is not yours, drawn by the same code
  given a position and a ship.
- **Where it opens.** On the far side of her slot from the formation, at the keep-off
  distance or more from every hull on your wing and from you. Never nearer than the **least
  safe distance**: the reach of her rift (it trails up to 3.0 of her hull lengths behind her
  and stands 1.6 tall) plus the largest hull in the formation, with a margin. The least is
  computed per arriving hull and to be checked over every hull pair before the margin is
  fixed. The Formations frame will not accept a keep-off below it.
- If you are elsewhere in the system she arrives on the usual arrival orbit as a record and
  comes to you as in section 4.
- No damage rule between an aperture and a ship is added. The rule here is that it cannot
  happen.

### 7. Following through your own jumps (last stage)

- The jump page lists your followers and what each will do: "Kestrel follows" or "Mule
  cannot: 3 t short. She will route by Orysh and arrive in 2 d 4 h".
- A follower who can make the jump leaves when you do and arrives after you: never before
  your own brake has finished, and later if her mass makes her jump slower. Her rift follows
  section 6.
- One who cannot uses the route finder of section 5.

### 8. Fighting beside you

Astra: "fight beside me if the ship has equal or better weapons aboard to use."

- **Her weapons are her fit.** A live follower fires the guns fitted to her record
  (`Combat.fittedList`), each with its own damage, rate and range, with her crew's gunnery.
  Mining lasers do not count as weapons.
- **When a fight starts.** A fight starts when a ship is attacking you, or when you fire on a
  ship you have locked. She never starts one.
- **"Equal or better" (confirmed by Astra, 2026-12-23: "Against the attacker").** Measured against the ship she
  would be fighting, with the comparison the HUD already makes for you: their damage a second
  over hers. At "even" or better for her (the ratio at or under 1.25) she fights. If she is
  out-gunned she **stands clear**: she opens to a set distance off the fight and holds there,
  and rejoins when it is over. The tab says which and why: "fighting" or "standing clear:
  out-gunned by the Navy cutter". Against several attackers she is compared with the one she
  would engage. The other reading, "equal or better than **your** ship's", was put to Astra
  and not chosen.
- **Racks count.** The HUD's comparison adds up guns only. From stage 3 her loaded racks
  count in hers, or a ship armed mainly with missiles would always stand clear. How a rack is
  weighed against a gun is to be measured.
- **Passengers.** A follower carrying passengers stands clear of every fight.
- **Whom she engages.** The ship that last hit you; failing that, the hostile ship you have
  locked.
- **The law.** She does not fire on lawful police unless you already have. What she does is
  yours: a crime she commits is booked to you, and a bounty she earns is paid to you.
- **Taking damage.** Other ships can target her as they target any ship. Below 40 % hull she
  breaks off and stands clear (the figure pirates use now).
- **Losing her (Astra's ruling, 2026-12-23).** If she is destroyed the ship, her cargo, her
  fit and anything in her craft bay are gone and the record is removed. Everyone aboard
  takes to the pod.
- **The pod.** One pod for the ship, a real object where she died, carrying her crew and
  passengers by name. It is the existing rescue pod of `outside.js` (a beacon, its own air,
  brought in by flying to it), made into something that can be hit: it flies the
  `escape_pod` hull, has a few hull points and no shield. It calls on the radio once: who it
  is and how many are aboard.
- **"Unless the attacker also blows up their escape pod".** The ship that killed her may
  turn on the pod. *My calls on how:* only attackers who came to kill do it (hunters, the
  syndicate, a faction at war with you); pirates want cargo and the law wants an arrest, so
  neither fires on a pod. Whether a given attacker does is drawn from the combat stream, not
  certain. It takes them a set time to come about and line up, to be measured so that a
  player who acts has a real chance.
- **Saving them.** Kill or drive off the attacker, draw its fire, or reach the pod and bring
  it in. Crew brought aboard are yours still and ride with you to the next port. A pod
  nobody shoots and nobody collects is picked up by a tender and landed at the nearest
  port; those crew are paid to that day and wait there on the hiring list.
- **If the pod is destroyed, everyone aboard is killed in action.** "This is not considered
  your fault": no crime, no loss of standing, nothing against your record. The kill is
  booked to the ship that did it, and a passenger contract aboard ends without the penalty
  for failing one.
- **It should be felt.** Astra: "they are your crew and not being able to save them should
  hit the player emotionally to some extent." *My proposals:* the pod's last call comes over
  the radio as it is fired on. The journal names each person lost, with how long they had
  served and where they signed on. The career keeps a roll of the lost (`G.lost`, additive)
  that the Fleet tab can show. The ship that did it is remembered by name, so meeting it
  again means something.
- Shots and kills by a follower are attributed to her, so nothing is booked twice.

### 9. Missiles by seeker

Astra: "Missile launch logic should follow the logic of the type of seeker head the missile
will use."

- **Racks live on the ship (confirmed by Astra, 2026-12-23: "missile racks go with the
  ship, not the pilot").** A record gains `rec.racks`. When you change hulls the racks stay
  with the hull they are fitted to. Today they follow you; this changes that, and a career
  saved before the change keeps its racks on the ship you are flying.
- **"Missile count can be swapped."** *My reading:* the launchers belong to the hull, and the
  rounds in them can be moved between two ships of yours lying at the same port, into racks
  that take that round, from the ordnance page and at no charge.
- **Any ship can launch a table missile at any ship.** A round knows who fired it. Damage,
  crime and credit go to the firer, where today every missile hit is booked to the player.
- **Illumination belongs to the launcher.** A semi-active round needs **its own launcher**
  to hold the target within 60° of the nose with a lock. For your rounds that is you, as now.
- **One launch rule for every launcher**, a single function that answers fire or hold, with
  the reason, from the seeker of the round on the rail:

| Seeker | Fires when | Holds when |
|---|---|---|
| Any | target inside the round's real reach at this closing speed; inside the launch cone | target already disabled or surrendered; a round already in the air that will do |
| Infrared (Hawk, Bootleg) | no round of hers in flight at this target | the last one was lured by a decoy and that decoy still burns; a flare is burning by the target. She waits it out, or uses a radar round if she has one |
| Semi-active (Goshawk) | she can hold the target in her cone for the flight; none of hers in flight (one illuminator, one round) | she is turning away, standing clear, or the last round is unresolved. A miss is from lost illumination or being out-turned, never a decoy, so a miss is not answered with a salvo |
| Active (Osprey) | no more than two in flight at this target | the target is one a cheaper round or guns will finish |
| Rocket (Starling) | close, with little crossing rate | any ship of yours or you lies near the line: a rocket fuses on whatever hull it passes |

  The numbers in "real reach", "launch cone", "close" and "near the line" are to be measured,
  not chosen.
- **Police and hunters use the same rule.** Their round gets a seeker (infrared, so that your
  decoys and flare still work against it as they do now) and goes through the same function.
  They can no longer put a rack in the air in 36 s. **This changes how the law fights.**
  Confirmed by Astra, 2026-12-23: a rack emptied in 36 s is "a waste of missiles and not how
  pilots actually fight", and it turns a fight into "a war of attrition over whose
  countermeasures last out the longest".
- **NPC decoys** are thrown only at rounds a decoy can lure.

## Stages

Each stage is its own plan and leaves the game playable.

1. **On your wing.** Fleet tab you can act on (and the jettison fault), the Formations frame,
   a live ship from the record, slot keeping, cruise, warp, docking, write-back, saving. For
   a ship already near you.
2. **Fights beside you**, with guns: fit weapons, the comparison, standing clear, damage,
   loss, the pod and what becomes of her people.
3. **Missiles by seeker:** racks on records, swapping rounds between ships, ship-to-ship
   missiles, the launch rule, police on the same rule.
4. **Called from afar:** across the system, then across the stars with the route, the fuel,
   the stops and the arrival rift.
5. **Follows your jumps.**

## My calls, for Astra to check

Each is a decision she did not make. Any can be changed before or after it is built.

1. Approach A.
2. The Fleet tab may send fleet orders; typed calls and mail stay in the radio room.
3. Five formations, one keep-off distance for the whole formation, chosen per career.
4. At most three followers on your wing.
5. A follower is carried with you in cruise and is held in her slot at high warp.
6. When you dock she berths with you or parks; when you land she holds orbit.
7. Your own weapons cannot hurt your followers.
8. Formation flying costs no reaction mass. Jump fuel is real.
9. Fuel and repairs on the way are paid from your account; she waits if you cannot pay.
10. She repairs on the way below 60 % hull or with a damaged drive.
11. The order stands until Hold: if you have moved on she plans again.
12. "Equal or better" is measured against the attacker (Astra's, 2026-12-23). That the line
    is the HUD's "even" or better is still my call.
13. She does not fire on the law unless you have. Her crimes and bounties are yours.
14. She breaks off below 40 % hull. (That a destroyed ship is gone, and what becomes of her
    people, is Astra's ruling; see 22 to 24 for the parts of it that are mine.)
15. Racks stay with the hull they are fitted to: **Astra's, 2026-12-23.** That rounds are
    swapped between two of your ships at the same port is my reading of "missile count can
    be swapped".
16. Police and hunters follow the same launch rule: **Astra's, 2026-12-23.** That their
    round becomes infrared is still my call.
17. Off your wing and off a berth she is "in orbit about" a named body; `rec.port` stays her
    last real port so older builds can read the save.
18. A leg to you ends at you: she appears at waking range and flies in, as hunters do.
19. Hold makes her stay where she is, or where her current leg ends.
20. Loaded racks count in the comparison from stage 3. A ship with passengers never fights.
21. Crew you bring in from the pod stay yours. Crew a tender lands are paid and wait on the
    hiring list at that port.
22. Only attackers who came to kill fire on a pod (hunters, the syndicate, a faction at
    war), not pirates or the law; whether one does is a draw, and it takes them time.
23. When a pod is lost, a passenger contract aboard ends without the usual penalty.
24. How the loss is felt: the pod's last call, the journal naming each person, a roll of the
    lost in the career, and the killer remembered by name.

The three calls that were hard to take back (a destroyed ship is gone, racks stay with the
hull, the law on the launch rule) were put to Astra and answered on 2026-12-23. Stage 1
does not depend on them.

## Left to the builder

- The names and shapes of new functions and fields beyond those named here.
- How the rift code is given a ship that is not `G.ship`.
- Every measured number: the least safe distance and its margin, "falling behind", the
  stand-clear distance, the launch rule's reach, cone and line figures, and the three-ship cap.
- Where the tab's extra lines go at small window sizes; text must not overlap (the existing
  overlap test applies).
- Tests: each stage with play tests under `test/headless-boot.js` and rule tests a ship at a
  time, in the existing groups.

## Stage 1 as built (2026-12-23)

Stage 1 is on branch `follow-me-stage-1`. Where building it changed or
sharpened something above, this is what it does. The plan is
`docs/superpowers/plans/2026-12-23-follow-me-stage-1-on-your-wing.md`.

- **Orbit radius (3a).** About a world: its radius plus the smaller of half a radius plus
  50 km and 1,000 km. Off a port: 50 km plus one and a half of its radii. The first figure
  written (1.5 R + 50) put a waiting ship outside waking range at a big world.
- **Rent (3a).** Waived only while she is off a berth (flying, or in orbit). A ship that is
  following but still on her clamp pays as before.
- **Lifting (3).** From a berth she lifts once you are more than 1 km clear of the port's
  hull, and comes out 200 m off its hull on your side.
- **Docking (3a).** She flies in and berths when she reaches the port; she is not put there
  the frame you dock. An XL hull at a port that takes none lies off that port, rather than
  orbiting the port's world.
- **Closing speed (3).** Whatever she can still brake from (the hunter law's
  `sqrt(2 a d 0.8)`), with no fixed cap. The 1.5 km/s cap first written could not make up
  the thousands of km a burn leaves between you.
- **Falling behind (2, 3).** Out of place by more than twice the distance of her own slot
  (never under 1 km) for more than 5 s. Measured: your own half turn puts her twice her
  slot's distance out, so anything nearer would flag her for your turn. A Capital behind a
  Talon is flagged about 38 s into a full burn, not the 30 s first asked for.
- **Time warp (3).** Above 5 s of game time a frame she is held in her slot (measured:
  25 s steps put a Talon 6.8 km out of a 2 km slot).
- **Damage (8).** Until stage 2 nothing damages her, another ship's fire included. A stray
  hit otherwise ran the whole of an NPC's answer on her, and at no hull left a wreck of a
  ship still in the fleet.
- **Her channel (2).** On F4 a ship on your wing has two rows, "Raise the bridge" and "Hold
  here", in place of the rows for a stranger.
- **One thing found and left:** on the Fleet tab in flight the arrow keys also turn your
  ship, as on every F5 list. Left and Right for the formation are therefore a small yaw as
  well. A different pair of keys, or stopping the arrows from steering while a list is open,
  is Astra's call.

## Stage 2 as built (2026-12-28)

Stage 2 is on branch `follow-me-stage-2`: section 8 without missiles. The plan is
`docs/superpowers/plans/2026-12-28-follow-me-stage-2-fights-beside-you.md`. The rules are in
`src/wingfight.js` (her fight) and `src/shippod.js` (the pod, the tender, the roll); the
tables below are printed by `tools/measure-wingfight.js` (`arms`, `clear`, `pod`, `lineup`,
`breakoff`) and are also in the comments beside the numbers. The owner's rulings of
2026-12-23 stand as section 8 states them: the comparison is against the attacker; a
destroyed ship is gone with her cargo and fit; one pod carries everyone; a pod destroyed is
not held against the player, and it should be felt.

### The sixteen decisions, as built

1. **She fights from her slot.** She fires whenever her target is inside a gun's reach and
   never leaves the formation to close on it. Flown: within 0.02 m of her slot while firing.
   Since the review (below): when every gun she carries is out of reach the state says so,
   "fighting the Scrag: out of reach of her guns, 23 km", on the tab, in her report and
   once on comms.
2. **Her shield is her fit's.** The capacity of a fitted shield generator, none without
   one, put on her live spec when she lifts and written back to her record when she berths.
   The class table by hull mesh is never asked for her.
3. **Armed is her fit, not her mesh.** Any hull with a weapon fitted is armed; one with
   none, or with mining lasers only, is unarmed to every caller.
4. **The comparison is the target panel's.** Their damage a second by the panel's own
   figure, over hers from her fitted guns less mining lasers, banded at 1.25 and 0.8. See
   "What the arms table showed" for what that comes to.
5. **An attacker shoots whichever of you hit it last.** A follower draws fire by landing a
   hit and you draw it back by hitting the attacker. A follower who has not hit it (unarmed,
   carrying passengers, holding fire, or yet to land a shot) is not aimed at. Narrowed on
   2026-12-28 by what the play test found: a ship that is disabled or has struck does not
   aim at her at all (see "Found by flying it"). The review found one more way a ship aims
   at her, which is older than this stage: a ship she hits has its flight mates, and any
   Syndicate ship in answer range, turn on her (`shipai.js` cover). See "What the review
   found".
6. **Mass drivers are a hit roll.** One fitted to her, and a naval or Syndicate driver fired
   at her or at a pod, is rolled like a beam. No slug is flown between two ships.
7. **She cannot be disabled, surrender or overheat.** She has a hull, a shield and the
   break-off line. Her guns cost her no heat and no ammunition.
8. **Freight she carried** passes to the player as a debt, by the rule already written for
   the player's own lost hull. Only passage contracts ride in the pod.
9. **Passengers are a number.** The pod carries crew by name, and passengers by count and by
   the contracts they travel on.
10. **No cash bounty for a kill.** What a kill of hers earns is the mark against pirates and
    the standing, both booked to the player. Her kill is in the journal in her name, once.
11. **Passengers a tender lands** have their passage ended with no fee and no penalty.
12. **The law is asked a ship at a time.** She fires on a lawful ship only once the
    player's own shot has hit that ship. A naval hunter counts as the law for this.
13. **No tender at a star with no port that has a hiring hall.** The pod's call says so
    and its people wait for the player.
14. **Breaking off protects by distance.** Under 40 % hull she stops firing and opens to
    the stand-clear distance. The ship she hit last keeps firing at her while she is inside
    its gun's reach. See the break-off table. Since the review the line is reached against
    any ship that is shooting her, not only the ship that last hit the player.
15. **Passengers come aboard a whole contract at a time** while the player has seats; the
    rest stay in the pod for the tender. Every contract that fits is boarded.
16. **The pod rides the path the ship died on**, in closed form. Two defects of that were
    found by measuring and fixed in `shippod.js`: on a nearly round orbit the pod appeared
    up to 11 km from the ship (5 AU out), and on one under 1e-9 eccentric up to 1.4 km. It
    now appears within 0.1 km, and at the ship's own place on the roundest orbits.
    (Changed 2026-12-28 by the review: this read "the orbit the ship died on" and was true
    only of an orbit she could have kept. A ship lost on any other path left a pod on a
    round orbit at that height. See "What the review found in the pod, the saves and the
    ledger" below.)

### The measured numbers

- **`STAND_CLEAR_KM` = 25.** Rule: the smallest multiple of 5 km greater than the longest
  NPC gun reach. The reaches are 8 km (armed trader), 12 (pirate), 16 (police), 18
  (`SYNDICATE_GUN`) and 20 (`NPC_DRIVER`, the longest). The police missile's 30 km is not
  counted. What 25 km costs, following a Talon 5 AU out, median / worst seconds to open
  from a 2 km slot and to rejoin: Talon 48 / 58 and 48 / 60; Mule 42 / 51 and 42 / 53;
  Longhaul 51 / 62 and 51 / 64; Leviathan 74 / 89 and 74 / 93; Capital 76 / 92 and 76 / 95.
  Every hull rejoined from every distance tried (20 to 60 km).
- **The reach of a fight** (2026-12-28, the review) chooses no new number: 25 km from the
  player is `STAND_CLEAR_KM`, and 20 km from her, or from the player once the ship has
  broken off, is the longest NPC gun's reach, read from the same five gun tables. Measured
  with `node tools/measure-wingfight.js bound`: each hull following a Talon 5 AU out with
  passengers aboard, a pirate 6 km from the player at 8 bearings, held for 3 s or 90 s and
  then let run. Median / worst of the 8. Furthest she was ever from the player: 9.8 to
  14.7 km when it ran after 3 s, 19.4 km after 90 s, every hull. The fight was over 31 /
  32 s after it turned, every hull. From there back to within 100 m of her slot, after 3 s
  and after 90 s: Talon 53 / 54 and 32 / 33 s; Mule 45 / 46 and 28 / 28; Longhaul 57 / 58
  and 34 / 35; Leviathan 78 / 80 and 52 / 53; Capital 80 / 81 and 54 / 55. No hull was
  further from the player than 50 km and every one rejoined. Before the rule, the same
  flight left a Talon 449 km from the player after four minutes, still standing clear.
- **The pod's hull = 30 points**, no shield. Rule: the smallest multiple of 5 that the
  heaviest single NPC shot does not destroy outright. Damage a shot: 2, 5, 9, 11 and 26
  (`NPC_DRIVER`).
- **`LINEUP_S` = 10 s.** Rule: the 75th percentile of the quicker thing a player can do,
  rounded up to the next 5 s. A stock Talon with one pulse laser, the pod cast 2 km astern,
  the killer 2 to 20 km from it, 120 cases flown through the keys. Reaching the pod with
  the engine cold: 25.2 to 25.6 s, and never the quicker. Turning on the killer and landing
  one hit: least 1.1 s, median 6.0, 75th 6.9, worst 7.8. At 10 s all 120 were in time. So
  inside the line-up time what saves a pod is the player's gun; reaching it is the rescue
  afterwards.
- **`POD_FIRE_P` = 0.5** is a rate, not a measurement: the owner's (item 1 below).
- **The tender's time is computed**, not chosen: the rescue service's scramble plus a
  Samaritan's cruise out and back from the nearest port with a hiring hall. 161 minutes
  near a port in the test system; 14.5 days for a pod 5 AU from the star (flown in the
  play test).
- Flown figures that choose nothing: one pulse laser with a rating-5 marksman fired 50
  shots in 20 s at 6 km, 39 hit, 6.25 points a hit. A whole Talon fighting a naval hunter
  6 km off with the player doing nothing was lost in 5.5 s.

### What the arms table showed

Each of the 16 weapons in the game, one fitted, against five attackers (80 cells). The
panel's figure for the attacker: armed trader 0.9 a second, pirate 4.5, lawful police 4.5,
navy 14.4, Syndicate enforcer 14.4. The weakest weapon is the photon pulse laser at 12.5 a
second and the strongest the kaon beam at 66.7.

- **No attacker out-guns a follower with even one weapon**: 0 of 80 cells. The worst ratio
  is 14.4 over 12.5, which is 1.16 and "even". With guns only, "standing clear: out-gunned"
  can happen only to a ship with no weapon at all, and she is told "she carries no weapon"
  instead. The out-gunned rule is built and tested, and waits on stage 3's racks or a
  heavier NPC to be seen in play.
- **The police figure.** The panel reads a lawful cutter as 4.5 a second; the gun it
  really fires does 10.0. That changes one cell of 80, and only its word: one pulse laser
  against a cutter is "edge" by the panel (0.36) and "even" by the real gun (0.80). Whether
  she fights is the same under both readings, so the panel's figure was kept.

### The break-off table

A stock Talon (39 points left at the line) and a stock Mule (62), no shield, 2 km astern,
breaking off from an attacker 6 km from her that she hit last. 40 seeded cases a row.
"Idle": the player does nothing; she is alive if she passes out of the gun's reach. "Act":
the player turns on the attacker as she calls that she stands clear, and hits it once with
a pulse laser; she is alive if she lives to that hit (a median of about 5 s).

| attacker | gun | damage | reach | hull | idle alive | act alive |
|---|---|---|---|---|---|---|
| armed trader | `TRADER_GUN` | 2 | 8 km | Talon | 40 of 40 | 40 |
| armed trader | `TRADER_GUN` | 2 | 8 km | Mule | 40 | 40 |
| pirate | `NPC_GUN` | 5 | 12 km | Talon | 27 | 40 |
| pirate | `NPC_GUN` | 5 | 12 km | Mule | 40 | 40 |
| police cutter | `POLICE_GUN` | 9 | 16 km | Talon | 0 | 25 |
| police cutter | `POLICE_GUN` | 9 | 16 km | Mule | 0 | 38 |
| Syndicate enforcer | `NPC_DRIVER` | 26 | 20 km | Talon | 0 | 9 |
| Syndicate enforcer | `NPC_DRIVER` | 26 | 20 km | Mule | 1 | 21 |
| naval hunter | `NPC_DRIVER` | 26 | 20 km | Talon | 0 | 11 |
| naval hunter | `NPC_DRIVER` | 26 | 20 km | Mule | 1 | 20 |

Against a mass driver, fewer than half of Talons that break off survive even when the
player acts at once. A shield generator on her was not measured.

### Found by flying it (2026-12-28)

The play test's career in which the player does nothing was first flown against a
Syndicate enforcer. She knocked out its drive in 8.4 s. Her fight with a disabled ship is
over by rule, so she went back to "following"; but a disabled ship keeps its guns, she was
still the ship that hit it last, and it destroyed her in the next 5.2 s while she neither
fired, stood clear nor said a word. As built now, a ship that is disabled or has struck
aims at no follower: its guns are on the player, as they were before this stage
(`WingFight.aimAt`, pinned in `test/wingfight.test.js`). It is item 16 below.

### What the review found, and what was changed (2026-12-28)

A review of the finished stage flew the fight in ways the build had not, and confirmed
eight defects in the fight and its tests. Each has a check that failed before its fix
(`test/wingfight.test.js` section 3 and section 9; `test/wingfightplay.test.js` section 7,
which plays `test/wingfight-scenario.js` `own`, `mate`, `turns` and `runs`).

- **She has her own attacker as well as the player's.** Whom she engaged was two rules:
  the ship that last hit the player, else the locked ship. A ship she had hit went on
  aiming at her when the player's attacker died, and a mate that came to cover its
  wingman fired on her without ever hitting the player. Neither was her fight, so she sat
  in her slot, fired nothing, never reached the break-off line and was lost (flown: lost
  in 37 s with the player's hull at 100 of 100). Now there is a third rule after the two:
  a live, armed ship that last hit her, or that is aiming at her and has fired on her, is
  her fight while it is still at it. "Aiming at her" is its `target` or `defendTarget`
  being her, or her being the last to hit it. Every row of the table then applies as
  before, the law included.
- **A fight is kept while its attacker is still at it.** With two ships hitting the player
  in turn, the fight changed on each hit: 62 lines in 60 s from a ship standing clear, and
  her place moved each time. She stays with the ship she is fighting until it drops out;
  then the newest hitter takes over. A line is said when the state changes, or when the
  ship changes and the words would differ.
- **A fight has a reach.** A ship standing clear held 25 km from her attacker wherever it
  went: behind a pirate that ran she was 79 km from the player after two minutes and 1,037
  km after six, and with passengers aboard she turned back towards an attacker the player
  had outrun by 3,000 km. A ship is now the fight only while it is within `STAND_CLEAR_KM`
  (25 km) of the player, or within the longest NPC gun's reach (20 km, `NPC_DRIVER`) of
  her; a ship that has broken off, only while it is within that 20 km of the player. Her
  stand-clear place is never more than twice the stand-clear distance from the player.
  Both figures were already in the code; see "The measured numbers" for what they come to.
- **Fighting with every gun out of reach** read "fighting the Scrag" and nothing else
  while she fired no shot. It carries its reason now (decision 1).
- **A beaten ship does not answer her, by either route.** The fix found by flying covered
  a ship hostile to the player (`WingFight.aimAt`). A ship that is not (a merchantman she
  hit, a covering mate) is fired by `aggression.js`, which did not ask about its drive:
  flown, one with its drive out hit her seven times in thirty seconds while she had no
  fight with it. That loop now holds fire on a follower when the shooter is disabled or
  has struck.
- **Two parts of the engage rule were not pinned** (the order of its two clauses, and
  "hostile" on a ship the player locked and fired on): either could be broken with every
  check passing. Both are checked now, and each was seen to fail under the reviewer's
  mutation.
- **Checks that read source text** were replaced with flown or called behaviour: the jump
  forgetting both marks (a real jump in the play test), New career clearing them
  (`Save.blank` called), the gun, missile and slug naming their ship (each one landed),
  the fire loop's guard (counted, paused, and made to throw), and the two seams in
  `Combat.damageNpc` (your own shot against her and a pod; a stranger's shot handed to
  `WingFight.onHit` with no ship's answer run). The scans for `Math.random` stay.

### What the review found in the pod, the saves and the ledger (2026-12-28)

Each was reproduced by a check that failed, then fixed. The checks are in
`test/shippod.test.js` (sections 13 to 15), `test/saveroundtrip.test.js`,
`test/wingtab.test.js`, `test/dialogue.test.js`, `test/boarding.test.js` and
`test/favours.test.js`.

- **The pod was thrown off the ship at kilometres a second.** `Fleet.holdOrbit` gives a
  round orbit at that height when the ship's own path is not one she could keep (escaping,
  nearly parabolic, dipping under the floor, or out past the body's reach), and the pod
  took it. Measured by the reviewer three radii from the home port's world: at 1.45, 2 and 5
  times circular speed the pod left 3.5, 6.8 and 26 km/s away from the ship's own
  velocity (1.0 and 1.2 times were right). It now keeps her position and velocity on any path: at 1.0, 1.2, 1.45, 2 and 5
  times circular speed the difference is 0.000 km/s, and the coast is checked against a
  hand integration of the same fall. `kepler.js` carries closed orbits
  only (eccentricity under 1), so on such a path the pod coasts her true conic from
  position and velocity in closed form (universal variables, `ShipPod.conic`), and is put
  on an orbit it can keep at the first of: passing under the floor, passing out of the
  body's reach, or 12 hours (`Outside.O2_SECONDS`, the figure the game already has for
  how long a person lasts outside a ship). The path is sampled once a minute to find that
  moment (720 samples). `holdOrbit` now also answers whether the path was kept, and its
  floor and reach, so there is one definition of "could keep".
- **Every day in the pod was paid twice.** Her crew were paid to the day of the loss when
  she was lost, and the next desk then paid them from your ship's own wage clock, which
  was earlier. The reviewer's case: 3,300 cr fair for three hands over eleven days, 5,300
  charged. The pickup now settles her people to your ship's clock: back pay if they are
  behind it, money back if they are ahead, said on comms and written in the journal with
  the figure. Totalled across loss, pickup and the next desk the case is 3,300 cr.
- **A passage riding in a pod could be signed again** at a board, and paid twice. The
  board now counts a contract in a pod as taken ("already taken").
- **Rescued passengers left at once.** A passage's deadline ran while it was in the pod,
  where nothing looked at it, so one taken aboard after its day was abandoned on the next
  update with a double loss of standing: the rescue was worse than leaving them. A passage
  that comes aboard has its deadline moved on by the time it spent in the pod.
- **A lost ship's hands down at an outpost were on no books.** They were not aboard and
  not in the pod, and with her record gone they were nowhere, still marked as taken from
  their hall. They are paid to the loss with her crew and come onto your ship's books as
  the same people, still at their outpost, and the game says so.
- **A damaged save could stop the frame.** A pod whose people were not a list, a passage
  that was null, a hunt with one half missing, an orbit with a number that was not one, a
  landed hand with no name, a roll of the lost of any length, a shot count that was not a
  whole number: each threw in the frame or drew without end. `Save.restore` now mends or
  drops each (a pod needs an id, a star and a whole orbit; two pods with one id are one;
  a person's fields must be plain values; a shot count that is not a safe whole number is
  0), every reader in `shippod.js` is guarded as well, `land()` takes the pod off the list
  before anything that can fail, and the three `ShipPod` calls in the frame are caught
  and logged. The save version is still 6.
- **The roll was wrapped whole on every frame.** With 20,000 names on it the Fleet tab
  wrapped 20,035 lines a frame to show five. It asks for the lines it will draw: 39 and
  44 wraps on the two forms of the tab. `ShipPod.sync` compared every pod with every
  ship; it is one pass now (4,000 pods take under 24 times what 500 do, where the square
  would be 64).
- **Three ways onto a crew wrote no day.** Only the hall's desks stamped when and where a
  hand signed. A hand poached in conversation, and a friend who joins on a favour (as
  crew, or as the pilot of her own ship in a partnership), were pushed onto the list, and
  on the roll of the lost their line would have read "aboard since before the ledger was
  kept". Every way onto a crew now goes through `Crew.join` (`Crew.stamp` for a partner
  aboard her own ship). A hand moved between your ships' books (from a rock outpost by
  `outposts.js`, from a lost ship by `shippod.js`) goes through it with `keep`: she has
  the day she joined and is not given another. The check that read source text for how
  `sign` was called is replaced by one per route that does the thing and reads her line.

### Where the build and the wording above differ

- **The draws.** Section 8 says the pod's draw comes from the combat stream. No shared
  combat stream exists in the code. Every new draw (her shots, shots at her, whether a
  killer turns on a pod) is a forked substream of the system's seed under its own label
  (`WingFight.roll`), so the same fight lands the same shots.
- **A fight that starts by the player's fire** is known when the shot hits: a hit is the
  only place the game knows which ship a shot was at.
- **The stand-clear distance** is sized by guns alone in this stage. Stage 3 measures it
  again with missile reach.
- **"Whom she engages"** in section 8 is two rules. As built since the review there are
  four: the ship she is already fighting, while it is still at it; the ship that last hit
  the player; the locked ship; and a ship that is shooting her. All four end at the reach
  a fight has.

### What the play test had to say differently from the plan

- "She kills it": a stock ship she beats is left with its drive out, since a drive fails
  at two thirds of a hull in damage and her hits are small. The test kills a pirate on its
  last 5 points and beats a stock one, and says which.
- "She rejoins" is said only of a ship that had stood clear. A ship that fought never left
  her slot.
- "Kill the hunter inside the line-up time": one pulse laser cannot. The player hits it
  inside that time, which ends the hunt, and that is what the line-up time was measured for.
- "A day on, a tender has landed them": from 5 AU it is 14.5 days, and they are landed at
  the port nearest the pod that has a hiring hall, which was not the port sailed from.

### For the owner to check

Each is what was built, the other reading, and what changing it takes.

1. **`POD_FIRE_P` is 0.5**: half of the killers who may turn on a pod do. Any other rate is
   one constant; the draw is seeded, so a given killer and pod always answer the same.
2. **"A faction at war" is read as fires-on-sight.** So lawful police of a faction whose
   standing with the player has fallen to hostile do turn on pods, though section 8 says
   the law does not. The other reading leaves police out by kind: one line in
   `ShipPod.turnsOn`.
3. **A naval hunter is both**: the law for the hold-fire rule, and one who came to kill for
   the pod. Making it not the law for her would mean she fires on it unasked, with the
   assault booked to the player.
4. **She fights from her slot** and does not close on a target. Closing is the "attack my
   target" command in Later ideas.
5. **Whom other ships shoot**: only a follower who hit them last. Section 8 says other
   ships can target her as they target any ship. As built, a follower who is unarmed,
   carrying passengers, holding fire or has not landed a hit cannot be hit or lost, and
   stage 1's rule that a pirate never takes her for prey stays. The other reading needs a
   rule the game does not have, by which a ship hostile to the player picks another ship.
6. **Breaking off protects by distance, not by rule** (the table above): 9 and 11 of 40
   Talons survive a mass driver with a player who acts at once, about half of Mules, and 13
   of 40 Talons are lost to a plain pirate if the player does nothing. The other reading (a
   ship standing clear is never aimed at) is one test in `aimAt`, and leaves little that
   can destroy her.
7. **The law a ship at a time**: after the player fires on one cutter she still holds fire
   on a second that is shooting, until the player hits that one. The other reading (a shot
   at any ship of a force is leave for all of them) is a change to `mayFire`.
8. **Passengers by number, not by name.** Names would be a new thing in the game.
9. **Passengers a tender lands**: passage ended, no fee, no penalty.
10. **No tender at a star with no port that has a hiring hall.** A tender from another
    star belongs with stage 4's route across the stars.
11. **Passengers with no seat stay in the pod** for the tender.
12. **Freight she carried** follows the lost-hull rule: the debt is the player's.
13. **Her shield is not refilled while she is parked.** One berthed with it down lifts
    with it down; it comes back up in the sky as any ship's does.
14. **While the player is docked or landed nothing fires on a pod**, because no NPC fires
    at all then.
15. **Found and left: a duplicate record id.** Two fleet ships of one hull, parked in the
    same instant with the same number of fitted items, get the same id (`Fleet.record`). It
    is older than this work. A pod's id and her shot labels are built on that id.
16. **A beaten ship does not answer her** (found by flying it, above). The other reading
    is that she goes on fighting, or stands clear of, a disabled ship whose guns still
    fire; that is a change to whom she engages and was not made. Since the review this
    holds for a beaten ship that is not hostile to the player too (`aggression.js` fire).
17. **A disabled ship whose turret still fires is not her fight.** She never engages a
    disabled or struck ship, though it may still be shooting at the player.
18. **Most of her fights end with a ship left drive-out**, not destroyed, as the player's
    do with small guns: a ship that can be boarded, and that still shoots.
19. **Her hit on an enforcer or a naval hunter that attacked the player is reported as an
    assault** ("CRIME REPORTED", a 300 cr bounty), as the player's own hit on one is. The
    self-defence rule in `Combat.crime` knows only ships marked as having fired on the
    player, and only Syndicate runners are marked so. Older than this work, and seen in
    every career of the play test that fought one. Not changed.
20. **The Syndicate enforcer fires `NPC_DRIVER`**; `SYNDICATE_GUN` is never reached by any
    ship. Older than this work; it is why an enforcer is as deadly to her as the navy.
21. **A stray shot can destroy a pod.** Any hit on it counts, from any ship, not only its
    hunter's. A pod has 30 points.
22. **After a load a hunted pod is left alone**: the sky is not saved, so the hunter is
    gone, and the game says "is gone: ... pod is left alone". Saving and loading is
    therefore a way to save a pod.
23. **A tender is slow far out**: 14.5 days from 5 AU, by the rescue service's own speeds,
    and it lands them at the hall nearest the pod. A flat time, or the player's last port,
    would be a rule in `ShipPod.tenderSeconds` or `portFor`.
24. **The stand-clear place can be nearer the attacker than she is**, when she is already
    more than 25 km from it. Harmless: 25 km is outside every gun. (2026-12-28: this was
    written of an attacker at any distance, and "harmless" was wrong of one far away: it
    is what took her across the system after a runner. It can now happen only while the
    attacker is within 25 km of the player, where it is a move of a few km.)
25. **The tab can read "falling behind" for a few seconds** while she rejoins after
    standing clear, as it does for any ship thrown out of place.
26. **People taken aboard from a pod join the player's single wage clock.** (Changed
    2026-12-28 by the review. This read "so a part of a day can be paid over or under";
    what it hid was every day in the pod paid twice.) The pickup settles them to that
    clock to the credit, by the part of a day, where a desk pays whole days. See 46.
27. **The pod's call asks for the `alarm` sound**, and a note in `sound.js` says some
    `alarm` call sites play nothing. Not looked into. The last call uses `warn`.
28. **A nav lock on her is left stale after her loss**, as for any ship that dies.
29. **An NPC missile fired by a launcher with no id** names nobody as the ship that hit
    the player, so she takes up no fight from it. Missiles are stage 3.
30. **Not done in this stage's last task**: the whole test groups were not run (single
    files only), and it was not looked at in a browser. Both are steps 6 and 7 of the plan.

31. **Seen in passing, not part of Follow me, not mended:** after a load, the star chart
    opened on a star already visited throws in `drawStarMap` (`screens.js`, the SURVEYED
    panel reads `G.systemCache`, which a load empties while the list of visited stars is
    kept). The frame loop catches it; that frame's chart is not finished. Older than this
    work; the play test's jump after its load prints the trace.

The review of 2026-12-28 added these. Items 32 and 33 are the orchestrator's directions
for the fixes; the rest are calls made while building them.

32. **She has her own attacker** (direction). A ship that last hit her, or that aims at her
    and has fired on her, is her fight after the two rules about the player. She answers
    it with her guns, by the same table.
33. **A fight is kept while its attacker is at it** (direction), and a newer hitter takes
    over only when it drops out. A consequence: with two ships on the player she stays on
    the first, though the second may be the more dangerous.
34. **The reach is the longest NPC gun's (20 km), not the attacking ship's own gun's.** The
    direction named the attacker's own reach. Which gun a ship fires is decided inline in
    the two firing loops, with no function to ask, so the longest of the five tables is
    used for every ship: a pirate (12 km gun) stays her fight to 20 km of her. It errs
    towards keeping a fight.
35. **A ship that has broken off is still the fight while a gun reaches**: within 20 km of
    the player or of her. The direction read as "broken off, no longer the fight". A ship
    running at 40 % hull still fires, and a follower it is shooting must still reach her
    own break-off line, so it is dropped by distance. Flown: the fight ends 31 s after it
    turns.
36. **An attacking ship more than 25 km from the player and 20 km from her is no fight.**
    A lawful cutter's missile reaches 30 km, so between 25 and 30 km a cutter can hit the
    player with missiles and she does nothing. Missiles are stage 3, where the stand-clear
    distance is measured again; this reach should be measured with it.
37. **Her stand-clear place is never more than 50 km from the player** (twice
    `STAND_CLEAR_KM`). It matters only for a ship that is her fight by being within a
    gun's reach of her while far from the player; flown with the attacker near the
    player, she was never more than 19.4 km out.
38. **She stands clear of the one ship that is her fight**, not of the nearest of several.
    With two attackers she can hold 25 km from one and nearer the other (flown: 25.0 and
    26.0 km).
39. **The ship she is fighting is remembered on the live ship only** (`fightId`, and who
    has fired on her in `firedOnBy`), never read from the saved record: a save that names
    a fight cannot choose her attacker. So a loaded game still starts with no fight.
40. **"Out of reach of her guns, 23 km" is said once a fight**, with the distance at that
    moment; the tab and report follow the distance. Nothing is said when the ship comes
    back into reach: she fires.
41. **The same words are not said again when only the ship changes**: "stands clear: 4
    passengers aboard" of one pirate and then of another is one line.
42. **Clearing the mark of who hit you no longer ends her fight**; the attacker has to
    stop being one (dead, disabled, struck, no longer hostile, or out of reach), or the
    player docks, cruises or jumps.
43. **Her fire on a ship that never touched the player is booked to the player.** A mate
    that covers its wingman is not hostile to the player; when she answers it her hit is
    the player's assault under the existing rule ("what she does is yours"), a witnessed
    one if it is seen. On an outlaw's mate that costs nothing; a lawful trader's escort
    is another matter. Not changed. The table's law row still stops her firing on police
    or navy the player has not fired on.
44. **Not fixed: two enforcers.** The reviewer's flight in which a second Syndicate ship
    covers the first still loses a Talon in 4.5 s. She now reaches the break-off line and
    says so ("stands clear: hull at 30 %") before she is lost, and the fight is on the
    tab. Two mass drivers at 6 km kill a Talon faster than any rule here can move her;
    whether an escort of yours should stand clear of a flight, by its count or its
    combined guns, is a rule about the comparison and the owner's.
45. **Tests changed, not weakened.** Staged ships in the engage and row checks moved from
    30 to 34 km to 21 to 24 km (inside the reach); fights in three test files now end by
    the attacker standing down instead of by wiping the mark; the four flown fights the
    review asked for are played in child processes (`test/wingfight-scenario.js`), because
    seeded draws carry the clock and adding them in line changed the outcome of every
    career played after them. `test/wingtab.test.js` had two such stagings and was edited
    for that alone.
46. **Pay at the pickup is settled to your ship's wage clock, by the part of a day.** Her
    people were paid to the loss; your clock is usually earlier, so money comes back
    ("were paid past your own crew's last desk: 2000 cr comes back") and the next desk
    pays them with your crew. If your clock is later, back pay is charged; what your
    credits cannot meet is said and not carried as a debt. A ship with no wage clock yet
    pays to the moment of pickup. The other reading is to leave the money and move
    nothing, giving them their own clock: a field on each person.
47. **A pod on a path that is not an orbit coasts it for at most 12 hours**, then is put
    on an orbit it can keep where it then is (`Fleet.holdOrbit`, which may be the round
    one). 12 hours is `Outside.O2_SECONDS`, reused, not measured for this. A pod on an
    escaping path therefore does not leave the system; the tender's time is still worked
    out from where it was cast. A path with eccentricity from 0.95 up is treated as open,
    by `holdOrbit`'s existing line.
48. **A lost ship's hands at an outpost come onto your books**, paid to the loss with her
    crew, and stay where they are. The other reading is that they are stranded and wait at
    the outpost as people a tender landed wait at a port.
49. **A damaged save is mended quietly.** A pod, landed hand or name on the roll that
    cannot be read is dropped with no word to the player; nothing is written to say a save
    was repaired. No cap is put on how many pods or names a save may hold: the readers
    were made to cost by what is drawn, not by what is held. The length of a name in a
    save is not capped either.
50. **A hand who joins away from a port has a day and no place**: "12 days aboard". One
    taken off another ship in open space, or a friend who joins while you are not docked.
    A hand moved from another of your ships' books who has no day is not given one, and
    reads "aboard since before the ledger was kept".
51. **These were the review's directions, taken as given**: mend at `Save.restore` and
    guard the readers too; take the pod off the list before anything in `land()` that can
    fail; catch the pod's calls in the frame; ask for only the lines of the roll that are
    drawn; charge each day once; keep the ship's velocity on every path, coasting when the
    orbit code cannot carry it; a passage in a pod cannot be signed again and its deadline
    waits; outposted hands come onto your books; one helper for every way onto a crew.

52. **The reach line has a band** (2026-12-28). A fight already hers is kept 5 km further
    out than one is taken up (30 km from you, 25 km from her), so a hostile ship weaving
    across the 25 km line cannot switch the fight on and off; before, that gave 30 lines in
    120 s. The 5 km is the step the stand-clear distance was rounded up by, not a new
    measurement. The other reading is a time rule: a fight dropped only after some seconds
    out of reach.

## Later ideas, not in this design

- **The aperture as a weapon (Astra, 2026-12-23):** "put that one down as a possible weapon
  idea for the late game. It'd be like telefragging". Opening a slipspace aperture inside
  another ship on purpose. Section 6 is the rule that prevents it by accident; a weapon would
  be the deliberate breaking of that rule, late in the game. Its nearest relative in PLAN.md
  is the relativistic kill missile under "the hunt for Wren's drive".
- Wing commands: attack my target, cover me, go home.
- Followers that hold a formation on each other when you are not there.
