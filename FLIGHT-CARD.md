# First flight

Double-click `index.html`. No server needed. Seed goes in the URL fragment:
`index.html#kawartha` is the system everything has been developed against.

**A new career opens with Captain Oren Halloway on the channel.** His card
sits top right, and on any screen it becomes a strip across the title bar.
He walks you through one honest run: buy, launch, climb, lock, auto-dock,
sell, sign a contract, turn the nose, burn prograde, land by hand, deliver. Every new
career starts in the classic Talon for this; **when the lessons end you
choose your ship** — Easy / Normal / Hard, then Trade / Mining / Combat (Hard
has none: it keeps the Talon). Easy and Normal trade the Talon in where you
stand for that start's hull, kit and credits, with what the run made on top;
each row shows the money it will actually hand you. Not docked when they
end? *Dock anywhere to choose your ship* — it opens at the next dock, and
`Esc` → *Choose your ship* reopens it if you closed it. Then his Tallyman
Trader, the *Patience*, is brought round to the clamp beside you, yours on
F5 → FLEET. Each lesson is passed by doing it — he reads the ship and the
ledger, never a key. SKIP STEP moves on without it, and the next card says
it was skipped rather than pretending it was done; END LESSONS (click twice)
ends them early, and you still get the picker and the *Patience*. A career
started with an explicit difficulty and focus (`Game.newGame(seed, {…})`)
has no lessons: it is taken at its word.

**Press `H` in game for the authoritative control list.** On a screen it opens at
the part about that screen; the wheel, or `PgUp` and `PgDn`, turn its pages. What
follows is a suggested route through the features, not a manual.

---

## The screens

`F1` is flying. Every other function key takes the **whole display** for one job,
the way a real multi-function display does — you are either flying or you are
reading, and the old 178-pixel instrument band was pretending you could do both.

| | |
|---|---|
| `F1` | Main view — press again to flip cockpit / exterior chase camera |
| `F2` | Orbit map — the boot view: system from outside, orbit lines on. **Manoeuvre nodes are planned here:** `I` place / cycle axis, `−` `=` adjust (Shift fine, Ctrl coarse), `;` `'` snap to peri / apo, `\` fly it (again to stand down), `Shift+I` clear |
| `F3` | Local navigation — contacts, lock, scope, autopilot |
| `F4` | Comms |
| `F5` | Your ship. `Tab` walks its tabs (`Shift`+`Tab` back): **ship & cargo**, weapons, fleet, survey, notes, decks |
| `B` *docked* | **The yard**, in a window of its own over whatever you were looking at: FITTING, BUY, HULLS, CREW, FLEET, INDUSTRY, and MODULES where crates are sold. The F5 page has a button for it too, named for the port, and the hull and crew counters on a concourse open it on their tab. `↑` `↓` move the cursor down the list, `PgUp` `PgDn` a page, `Home` `End` the ends, the wheel scrolls; `←` `→` or `Tab` / `Shift`+`Tab` change tab; `Enter` does what a click on the row does, on a row you chose: where the window or a changed list left the cursor (it is pale there, gold where you put it) the first `Enter` says which row it is on and the second presses it. What the yard answers is printed in the window, at the foot of the list. The card beside the list (under it in a small window) says the whole of the row the cursor is on, with its picture where it has one. Repairs come first when she is hurt; paying off a bounty and bribing the harbourmaster are the last rows of each tab, under **DOCKSIDE**. `Esc` closes a card first, then the window; `B` closes it too. In flight `B` is still the missile. |
| F5 → **NOTES** | Your notepad, who owes whom, and the ship's log. `Enter` or a click writes, `Esc` stops. **Copy and paste:** select with `Shift`+arrows (and `Home`, `End`, `PgUp`, `PgDn`), a drag, a `Shift`+click, or `Ctrl`+`A`; then `Ctrl`+`C`, `Ctrl`+`X`, `Ctrl`+`V`, or the **CUT**, **COPY** and **PASTE** buttons over the page. `Ctrl`+`Z` puts back the last selection you took out |
| *Anywhere you type* | `Ctrl`+`C`, `X` and `V` work on every typed line as well: pilot, ship and save names, a registration, a new career's seed, messages, and calls and letters on the FTL radio, where `Ctrl`+`C` on an open letter copies the letter. One line has one selection, all of it (`Ctrl`+`A`). **It is the game's own clipboard:** text from another program can't be pasted in, and text copied here can't be pasted outside. It lasts until you close the game, and carries over to another career |
| F5 → **FLEET** | Every ship you own, read-only on a ship with a fleet room (it says where that is), and live from the seat of a small ship, whose fleet console is beside you: the one you are flying (marked), then each other hull's name, where she is (port and star, or under way), hull %, crew, hold and what she is doing (stored, on orders, working). *Berthed here* means she is on a clamp at this port — walk to her hatch and `E` to take command. Selling and taking command stay where she is: at her hatch, or the yard's FLEET tab |
| F5 → **DECKS** | Your ship's deck map. Her decks top to bottom down the left (`↑` `↓` or a click picks one, a dot marks the one you are on), the picked deck drawn from above on the right, bow up, each room named where its name fits. On foot an arrow is you, pointing the way you face |
| *On foot:* hold `R` | Your **suit's jets**, on the key that lifts the ship. A full pack is about three seconds at 1 g and longer the less you weigh; it fills again while you stand. Ceilings and door frames stop you. Floating in a microchip fab, or on a spacewalk, `R` and `F` are up and down |
| *On foot, your own ship:* `E` at a fault | **Mend it by hand.** Damage to a system is somewhere aboard, and the message that reports it names the room; the systems console lists every fault by room and deck. Face the mark on the wall and press `E` to start: the prompt counts down what is left, and you keep working for as long as you stay facing it. Walk off or press `E` again to stop. Hands take a fault down to 30% of what it was, much sooner than the console; a yard does the rest. |
| *On foot:* `E` at a lift's buttons | Opens the **lift panel**: every deck she stops at, top to bottom, ▲ or ▼ for the way the car goes, your deck marked. `↑` `↓` or `W` `S` choose, `E` or `Enter` go, `1`-`9` pick a row, `Esc` closes. On the Carrier the **hoist** between her two berths has the same panel, with each deck once a berth: the arrow beside it is the gate you step out of, forward onto Berth 1 or aft onto Berth 2 |
| *On foot, Carrier:* `E` at a berth's console | Sends that berth's elevator down to stowage, or brings it up to the launch deck, with whatever stands on it. The launch deck is through the doorway in the port wall of her middle hangar bay |
| *On foot, at a station:* `E` at a console behind the shops | Through a door marked **SERVICE**, in the cargo hall by the freight office or in the concourse between the counters. The **reactor control console** reads the reactor's load and how long its fissiles will last; the **station administration console** turns a page each press: traffic, arrivals, market, harbour master, staff. The low hatch in each of those two rooms is the **cable crawl** between them: hold `Ctrl` or `C` to crouch in |
| `Shift`+`Y` *in the seat* | **Fold her wings, or open them.** Four hulls have the hinges: the Heron Heavy Shuttle, Enforcer and Syndicate Heavy (▲ up) and the Corsair Runner (▶◀ in). Six seconds; press again part-way and they turn round. In flight, docked or landed. It changes her shape and nothing else. Also a button on F5 → SHIP & CARGO |
| `F6` | Galaxy map & course plotter. **The chart zooms:** wheel over the plot (anchored on the pointer), `=` / `-` (or `+`, numpad included) or the on-chart `+` `−` buttons, `WHOLE` to come back out; a drag turns it, `Shift`+drag or a right-drag pans; `C` centres on your star, `Shift+C` on the selection. Off the plot, the selection and your own star each get an arrow on the plot's edge pointing at them. Zoom and pan last the session |
| `F7` | Mission status |
| `F8` | Jump to hyperspace |
| `F9` | Mouse aim on / off, wherever you are. On, the mouse points the nose; off, it turns your head. Its sensitivity is in Options |
| `F10` | `F5` on its first tab: your ship and her cargo |
| `Shift`+`F2` | Manoeuvre planning |
| `Shift`+`F3` | Planetary scanner — also F5 → **SURVEY** tab, the same screen |
| `Shift`+`M` | **Survey instruments on / off** (scanner, gravimeter, magnetometer, sounder — one switch). Off by default: nothing maps and warp is free. On, they spin up for a few seconds (*SURVEY ON* on the HUD), draw reactor power, and hold time warp at **500×** ("warp capped at 500× — survey running"). Also a button on the scanner and the F5 SURVEY tab |
| `Enter` *on the scanner* | **Field sweep** — the magnetometer pointed out at the system instead of down at a world. The coil charges for about six seconds (longer on a tight reactor), then reports every powered source it can hear; one on no chart joins the nav list as **UNKNOWN SOURCE** until you close enough to fix it. Also the **FIELD SWEEP** button beside the survey switch. Only on the scanner (Shift+F3, or F5 → SURVEY): in the seat `Q` and `E` are roll and nothing else |
| `J` *on the scanner* | **STAR — the star's magnetic field.** Every active region on the side facing you, drawn as loops standing on the disc: blue and slack, amber and wound tight, red when it can go at any moment. Inside the dashed ring a region is pointed at you. The list beside it gives each one's strain, and what its storm would do **if it went this minute**; nothing says *when* it will. Needs no instrument and no world locked; a magnetometer adds the figures (class, strain to the percent, odds of an eruption, storm strength and hours to cross). `[` `]` walk the suns of a multiple. Also the **STAR** button on the layer row, and a **STAR** page for any cockpit screen, chosen in Options → Cockpit panels |
| `Shift`+`Z` | **Military drive armed / shut down**, where one is fitted. A jump takes half the time, burns slugs from its own tank and leaves waste. *TO DRIVE*, on `F5`, fills the tank from the hold |
| `Shift`+`X` | **Silent running on / off**, with a shroud suite fitted: transponder dark, radiators shut, heat building. Firing, or burning past half throttle, breaks cover |
| `G` | A tug's **grab arms**: take hold of what is in the jaws, or let it go |
| `Shift`+`V` | **Magnetic field lines: AUTO, ON, OFF.** AUTO is faint near a strong field and bright in a storm. ON draws the field of the world and the star you are at, in flight and **in 3D on the orbit map** (`F2`: drag to turn it, wheel to zoom), with arrowheads for the way it runs, N and S at the magnetic poles, and the far side dimmer than the near. The map has a **FIELD LINES** button too; click the line under it to frame the field. Every ship can do this: the magnetometer that shapes its shield reads the world and the star you are at. A **fitted magnetometer** reads every field in the system, and adds more lines, the arrowheads, the N and S, a star's wound regions and the figures. Plain `V` is still the trajectory prediction |
| `Shift`+`U` and `U`, *a ship alongside* | **The boarding tube.** Ask a trader to come aboard on `F4`; she comes alongside and runs a tube out to your hatch. `Shift`+`U` ▶ sends it out, `U` ◀ brings it in, and either one stops it part-way. It seals, then fills with air, and then it is open: `;` to get up, and out through your airlock. Her channel on `F4` has the same controls, and so does your airlock on foot. Bringing it in keeps her alongside; `U` with it in lets her go. **Hold `U`** for two seconds to break away with it still out, which her master will remember. Nothing moves it while you are aboard her or your hatch is open on it **A ship that has surrendered to you** is ordered rather than asked: `F4`, *Order her alongside*. Aboard her by the tube, point at a container and her crew carry it to your hold |
| `Shift`+`` ` `` | **Filters on the cockpit glass.** Each tap is the next one your ship can show: shortwave infrared, H-alpha, H-gamma, calcium K, ultraviolet, Doppler, X-ray, magnetic field, then plain sight. **Hold it** to go straight back to plain sight. A hull scanner opens infrared, hydrogen and calcium; a combat scanner Doppler; the combat analyser ultraviolet and X-rays; a magnetometer the field. The **hard X-ray/gamma laminate** opens ultraviolet and X-rays by itself. In those two an arrow on the edge of the glass points to the strongest star out of view. The field lines draw over any of them. Change the key in Options, Cockpit filter key |
| `Shift`+`3`, and your nose | **Brace, and turn into the wind.** A storm now pushes the ship as well as dosing it. Shield power is the brace: at four pips 16% of a storm gets in instead of 20%, and its wind pushes that much less. Nose (or tail) to the star shows it a quarter (a half) of what beam-on does. In a storm the HUD's RAD panel gains a **WIND** line, and an **INTO THE WIND** arrow points where to turn. No wind in cruise, in air, or within 1.8 radii of a station (its lee), so a storm does not spoil a docking; the dose still gets in |

`1`–`0` do the same as `F1`–`F10`, for browsers with opinions about F1 and F5. `Esc`
always comes back to the cockpit. Each screen says its keys once, along the top, the
ones you need most first; a narrow window shows fewer, and `H` has them all. **The icon bar along the bottom is clickable,
and so is everything on a screen** — the nav list, the star chart, the eject
buttons.

---

## A ten-minute route

Do these in order. Each one exercises something nobody has ever looked at.

**1. Just look.** You start in orbit above a world with a station. Drag to orbit the
camera, wheel to zoom. Is the scale readable? Can you tell what you are looking at?

**2. `F1` — get in the cockpit, and `F1` again to step outside.** One key flips
between first person and a chase camera parked close enough to admire your own
hull (`Enter` still works too). Drag to look around inside; `Home` re-centres.
The band along the bottom is only what you *touch* (burn rose, throttle, tanks),
the scope, and what the ship most needs to tell you.

**2b-bis. Docked, wheel out of the hangar.** The chase camera leaves her hangar
when you zoom past its wall. With the **station cutaway** on, the station (or the
ground, at a planet port) is laser-cut around her so you can see her where she
stands. With it off, nothing is cut: you see the station from outside, or the
port from the air, and she is hidden inside it. **`` ` `` (backtick) flips it**,
and so does Options → Station cutaway. The hint line shows which way it is while
you are docked.

**2a. Cockpit chrome (Options, `Esc`) — stow the band and fly on the console
instead.** The dashboard has
five screens on it now: three on an arc in front of you at ten, twelve and two,
angled toward the seat, and two more on the rear bulkhead — because you can now
turn a full 180° and a cockpit that rewards looking behind you with a blank wall
teaches you not to look. **Click any panel to change what it shows** (scope,
**aft**, orbit, target, nav, ship, cargo, autopilot, node, system). The band and
the console want the same pixels at the bottom of the screen and no window size
gives both, so the setting chooses: band, console instruments, or bare canopy.

**AFT is the one to try first.** It is a camera looking backwards — stars,
worlds, and every contact behind you boxed with its range, hostiles in red, with
a line underneath saying what is back there and whether it is closing. The
rear-left panel starts on it. It is not a second render of the world (that would
cost more than the rest of the frame); it is built from the same world data
through a reversed camera, so it is a real view rather than a diagram.

Look down and you will find **a window in the floor**, seen through a slot cut
down the middle of the console. It is there for the last hundred metres onto a
pad, which used to be flown with the thing you were landing on hidden behind
the dashboard the whole way down.

**2b. `F2` — the orbit map.** The view the game boots into, kept on its own key:
the system from outside with orbit lines forced on. Drag to turn it, wheel to
zoom, `Tab` walks the camera through the bodies, or click them in the list —
click again to lock one as your nav target. Leaving hands your camera back
exactly as you left it.

**3. `F9` — try mouse aim.** Two ways to fly, one switch: the mouse turns your
head, or the mouse points the nose — and with it on, the nose follows the mouse
with no button held, so mouse 1 and 2 become the two fire groups and the middle
button launches. `F9` again turns it off; the sensitivity is in Options.

**4. `F3` — local navigation.** Everything in the system, nearest first, with the
lock in detail beside it and the scope at full height. `[` and `]` cycle the lock
from anywhere; on this screen you can also just click a contact. **`\` locks
what is ahead:** the ship or station nearest the line of your nose, within 25°.
Press it again within four seconds to step to the next one out from the nose.

**5. Fly manually.** `W`/`S` prograde and retrograde, `A`/`D` radial, `R`/`F` normal.
`X` cuts thrust. Arrow keys and `Q`/`E` point the nose — attitude is independent of thrust. Watch for
the exhaust plume. `V` toggles the predicted trajectory, which is the best thing in
the game and has been there since the beginning.

**5b. The throttle.** A burn key is the whole engine; with `Shift` it is the **fine
burn**. Two more modes sit on `Shift` with `,` and `.`, and one pair of keys changes
whichever is live. A line at the top of the glass says what is firing.

| | |
|---|---|
| `Shift`+`=` / `Shift`+`-` | A bit more, a bit less. With neither mode on, that is the fine burn's strength (1% to 50%, 8% to start with). It stays where you put it. Without `Shift` the same keys zoom |
| `Shift`+`.` | **Held throttle.** The engines keep firing the way you were burning, or along the nose if no burn key is down, starting at the fine burn's strength. Up to 100%. Turning her turns the push. Any burn key cuts it, and so does `X` |
| `Shift`+`,` | **Set speed.** She keeps the speed she has. `W` and `S` fly her to a new one, and she keeps the one you leave her at |

**What the speed is against** is picked when you switch it on, named on the glass, and
never changes by itself. It is a station within 50 km, unless you are only tearing past
it, and otherwise the world, by its ground or its centre as the speed box has it.
Against a **station** she goes where the nose points, and goes backwards below zero. Hold
`A` `D` `R` `F` to slide; she stops sliding when you let go. It never pushes harder than
your fine burn. Against a **world** it holds how fast and not where, so an orbit stays
an orbit and a descent stays at the speed you gave it; with the vector assist
(`Shift`+`]`) the nose leads there too. At **0** she stays where she is.

Both let go at a berth, on the ground, while a station's autopilot has her, in cruise
and in the corridor, with a dry tank, or when you leave the seat with no pilot to take
her, and neither comes back by itself or with a save. Switching one on takes her back
from an autopilot, and switching an autopilot on lets go of both.

**6. Lock a station, `T`, then `T` again.** First press assigns the docking clamp,
second engages auto-dock. It should wind the clock up, fly the approach, wind it
back down and latch on. At a station it stops in front of the doors of the berth
you were given, going round the hull first if it has to (the readout says
AROUND), and the port draws you in from there. Any manual burn takes control back.

**From anywhere, now.** It used to refuse past 300,000 km, which made it a
parking assistant. It now spins the cruise drive up itself for the long leg,
winds the speed up and back down against the distance left, drops out near the
station and flies the approach it always flew — two million km away is a
four-second trip and then a normal docking. Two more autopilots on the same
idea: **`Shift+T` matches orbit** with whatever you have locked (kills the
relative velocity and stops — the manoeuvre that turns a flyby into a
rendezvous), and **`Shift+L` follows** it and holds station off it until you
cancel. Both work on ships as well as worlds.

**6a. Lock a planet or moon, `T`, then `T` again — into orbit.** Any world,
port or no port. The first press says where she will park: how high, and which
way round. The second flies her there (cruising the long leg) and lets go in a
circular orbit in the world's own plane. With it flying, `T` stands it down, `I`
swaps who is flying, and any stick input takes over. Round a moon close in to
its planet the orbit is **retrograde**, because the planet's pull tears a
prograde one apart that close; where no orbit holds at all she **holds station
over the moon on thrusters** instead, and says so (that burns reaction mass). `T`
on a star refuses: too hot to park beside.

**6b. The lead pip, and `I` — the intercept assist.** Lock anything (a
station, a world, a ship) and a **pink ring** appears on the glass: the
**pip**, where the target will be when you get there. A dashed line runs
from the target to it, along the way the target is moving, and the label
gives the time to intercept and the drive the estimate assumes:
**cruise** or **thrusters**, whichever is faster for this trip, with the
other drive's time in brackets. When thrusters win, it says why: *faster than
cruise*, *too close for the drive* (under 18 km), or the drive's own reason
(*mass locked by Mirven I*).
On the cruise drive the pip is the point in space itself. On thrusters it is
that point less your own drift, so it is where to point the nose from where
you are. Close in, or with a target that barely moves, the pip and the
target are the same point and the two markers merge into one (*INTERCEPT*
instead of *PIP*). Off the screen, an arrow on the edge points the way to it.

| | |
|---|---|
| `I` | engage the intercept assist on the lock |
| `I` again | swap who is flying: **AUTO** ⇄ **YOU** |
| `Shift+I` | stand it down altogether |

The assist does the flying: it turns onto the pip, spins the cruise drive
up, drops out alongside, and makes the final speed match on its thrusters.
It parks you at a sensible standoff: four capture radii off a station (`T`
docks from there in one press), 2 km off a ship, over a ground port at the
height its descent starts, or in a circular orbit about a world. **Any stick
or throttle input takes the controls at once.** The assist does not cancel.
It stands by, still showing the pip, and the banner at the top changes
from **AUTO** to **YOU**. `I` hands it back. It does not take the ship back by
itself when you let go, because in space letting go is a choice too.

**The match marker.** Near the end of any intercept (yours or the assist's)
a yellow diamond with a chevron shows **which way to burn** to match the
target's velocity, with the size of the burn in m/s beside it (*MATCH 300.0
m/s*). Put the nose on it and burn until the number runs out.

**7. `F4` while docked — trade.** Comms opens on the port you are standing in,
and its channel carries **Market**. At a distance the same row reads *Request
market data* and just tells you what the place deals in — you have to be on the
deck to open the exchange. Arrow keys buy and sell, `F` refuels.
Look for **Radioactive waste**: industrial worlds *pay you* to take it. Roughly
9,000 credits a run against your 7,000 starting balance, if you can find a
reprocessing plant to dump it at.

**7b. `Y` — the trade analyser** (1,000 cr at any yard, a utility slot).
Docked, `Y` — from the cockpit or from the market screen — opens a month of the
port you are on: every good it trades with its ask and bid and a small graph,
and one large graph of the good you pick. The **ask** (what you pay) is a solid
line with round markers, the **bid** (what you are paid) a dashed line with
square ones. Two averages are drawn — this port's and the whole system's — and,
with a target locked, your **break-even**: the ask plus the fuel for the trip
shared over a full hold. Lock a port (`T`) for an in-system run, or plot a star
for a jump (`Enter` on the chart, or on the analyser's own systems list).

| Key | In the analyser |
|---|---|
| `↑` `↓` | Pick the commodity |
| `Tab` | Flip between this port's graph and **other systems** (prices as last reported, aged by distance) |
| `PgUp` `PgDn` | Pick a system on the other-systems list |
| `Enter` | Plot that system as your trip, for the break-even |
| `Esc` or `Y` | Close (back to the market if it was open) |

In flight `Y` reads the port you have locked, anywhere in the system, but
does not cost a trip until you dock. **No fitting?** Walk out onto the station
(`O`, then down your ramp): the concourse has a **public trade terminal**. `E`
at it opens the same screen for that port, less the break-even — a public
terminal cannot see your ship's lock. The mouse works too: click a row, a
tab, or the close box.

**8. `F5` — throw something out of the airlock.** Every cargo line has EJECT 1t and
EJECT ALL beside it; `Del` and `Shift+Del` do the same from the keyboard. Fitted
equipment is listed on the same screen and deliberately has no button.
What you eject becomes a **canister on your old trajectory** — it falls, it shows
on the scope as a yellow cross, and it is still there if you come back for it.
The point is the mass budget: a full hold cannot outrun a pirate, and this is the
lever that argument leaves you holding.

**Salvage.** A ship you destroy comes apart, and some of the pieces still carry
what was in its hold. Drift onto one gently — the same 80 metres and 20 m/s a
canister wants — and it goes aboard. On the scope an **amber cross is worth
taking** and a **grey dot is scrap**; the scrap is drawn because a debris field
you cannot see is a debris field you fly into. Wreckage clears after about a
minute and a half, or the moment you leave the area.

**9. `Z` — cruise.** Only works well clear of a planet. `,` and `.` set speed. The
starfield should streak. **I suspect it is too fast to aim** — it tops out around
six times lightspeed and a turn takes seconds.

**10. `F6`, then `F8`.** The chart lays in a course (`Enter`, or click a star); the
drive screen engages it. Seven seconds of tunnel, and days of game time pass. Check
the market has moved when you arrive.

Coming out, the exit field has to stop you before the cruise drive, another jump or
the intercept assist will answer: about 11 seconds on balanced power. Your **shield
pips** (`Shift+3`) as you come out set it: none, 16 s; four, 8 s, paid for with half
the shield's charge, which then *rings* for 24 s, or up to twice that close to a
star (no recharge and no silent running until it stops). No generator, always 11 s. The drive screen quotes it
before you go; thrusters and guns are yours throughout.

**11. Find a surface starport.** Habitable worlds have them; high-gravity worlds are
not allowed any, because a laden ship could not take off again. Landing on a pad is
a dock, not a crash.

**Watch somebody else do it.** Traffic uses the ports the way you do now:
a freighter inbound to a pad flies a descent, stands on its tail as it gets
close, and sits ON the pad for its layover instead of hovering a few kilometres
above it — and one bound for an underground bay goes down the shaft and is not
there any more until it climbs back out. Park off a busy world and watch the
timetable arrive.

**11b. Find an underground bay.** Some surface ports — more often on the airless
and inhospitable worlds — are buried instead of built in the open: a collar and a
ring of lights mark a hole in the ground from orbit, with a shaft dropping away to a
chamber below. Comms and the nav list call these out as "Underground Bay" rather
than "Starport" so you know before you arrive. Lock one, fly it, or `T`-`T` to let
auto-dock line up over the mouth and take you straight down — same capture-and-land
as any pad, just tighter (2.4x radius, 18 m/s) because you are landing inside a
wall on every side rather than in the open. Undocking climbs back up the same shaft.

**Leaving a ground port.** `U` (or *Request transfer to exit pad* on `F4`) asks
for launch and the car in one: granted, the car carries her up the shaft and sets
her down on the launch pad, and `R` lifts her straight up. Lift-off is always
flown in the SHIP frame: if you were in the ORBITAL frame, where `R` is across your
orbit, leaving the ground switches you to SHIP and says so (`/` takes you back once
you are clear). Refused, the
port says why. **`Shift+G` aborts**: on the car, in its last metres, or standing on the pad
before you lift, the gear turns the launch round and the car takes her back down
to her berth. Once she is off the pad, `Shift+G` is the gear again.

**Riding the rail out of a station.** `U` on the rail lets go of her as soon as
there is room to: at the top of the lift, or once she is turned to the doors in a
launch bay. The doors open for her and she is yours; at a medium ring that is 37 s
from the berth against 77 s for the whole ride. `U` again before then keeps her on
the rail. **Going in by hand**, once you are cleared a glowing green outline her own
size lies on the deck she should land on, with chevrons running toward the nose.
Set her down inside it, level, and the lift takes her down to her berth. Nothing
takes hold of her before she is on the deck, and that goes for an auto-dock you have
interrupted too. **`T` while the port is bringing her in** stops her and gives her to
you, any time until she is down on the outline; after that it tells you it is too late.
**The landing guide** comes up
beside the glass from 4 km out. Its top line says what to do and the keys under it do
it: hold them until they change. Below that is the area from above with your hull to
scale and a diamond (hollow, where you will be in five seconds; solid, where you come
down if you touch nothing), the bottom of your hull against the deck from the side and
from behind, your height and your speed. Keep the diamond in the green box, slow down
as you close and then come down: it says GOOD: KEEP COMING DOWN once a landing is on
its way that would count and cost nothing. Facing any way will do. With part of the
station between you and the outline it says FOLLOW THE ARROW IN, and leads you round. The speed,
height and ladder on the glass read against the deck while it is up, and it stays up
until she is down.

**Burn gently in there.** Inside a station in orbit, doorways included, a meter over
the crosshair shows how hard you are burning against the limit: 5 m/s², about half a g.
Over it for half a second and the station tells you to ease off; three seconds more and
it fines you, 250 cr the first time and twice as much each time after, up to 2,000,
until you have gone 30 days clean with that faction. From the second it costs a point of
standing too. What you cannot pay is worked off, and no door shuts on you for it. Braking
never counts, however hard, and neither does the rail, an autopilot or the flight assist.

**11b'. Land on a sea platform.** On an ocean world (and on a few twilight worlds
whose living band is all water) the port is a rig on the open sea: a hub with the
bar in it, and eight pads round it on their own pontoons, each under a dome and
joined to the hub by a covered tube. Comms and the nav list call it a "Sea Platform".
Hail it and close in as for any pad: once you are cleared and inside its envelope
(2.5 km), the dome over YOUR pad swings open, and the pad catches you and carries you
down through the crown onto the deck. The dome shuts over you once you are standing
on the deck, and stays shut while you are berthed — that is what it is for. Pads 1
and 5 (north and south) are the large ones. The domes over other ships' pads open
and shut as they come and go; a dome never shuts on a ship still in the air.
Undocking: ask for launch clearance as usual — you sit on the stand while the dome
opens, are lifted up through it and handed over held above it; thrust to leave.
Step out (as at any port) and you are on your pad under the dome: the door in the
dome's wall leads into the 120 m tube, and the tube to the hub's concourse, the bar
and the crew hall. The `` ` `` cutaway at a platform cuts a cone through the dome
over you, the way a station's hull is cut, rather than a section through the street.
The tube's windows are real: through them you see the swell, the sky, the other
domes and the hub from where you are standing.

**Speed near a world is against its ground.** Inside a world's air, or within 30 km
of an airless one, the STATUS band reads `airspeed` (in the air) or `gnd speed` (on
an airless world), and the speed box on the glass carries `AIR` or `GND` under the
number: your speed against the ground turning under you, which is what you are about
to touch. Sitting still over a pad reads about 0. Out of the air and higher than
that, the band reads plain `speed`, against the world's centre, as an orbit is
measured; the orbit map (`F2`) always shows that orbital `speed`.
It is also the speed the ship is flown and judged by near the ground. Touchdown,
lift-off, the air's drag and heat, and the vector assist's hover all measure
against the ground and the air that turn with the world. Hold still over the
ground and nothing pulls you along. Run an entry the way the
world spins and you meet the air slower than your orbit, so there is less heat;
run it against the spin and there is more. A giant's air is retuned for that
(2026-11-03): a skim with its spin costs and pays what it always did, and one
against its spin runs about three times the heat.

**Under the weather.** At a ground port or a sea platform the sky is the weather
there: an overcast is a grey ceiling, broken cloud is broken, the sun goes behind
it and the light goes flat. A port's forecast (comms) names the same sky.

**11c. Set down away from a port** — on a claim, to plant a mining drone (`N`).
Gear down (`Shift+G`), come in slow, and she stands on her gear, nose where you
left it, turning with the ground. Open ground charges what a pad charges: under
20 m/s of `gnd speed`/`airspeed` is free, harder costs hull, rising steeply, and 90 m/s
wrecks her. The touchdown line says what a hard one cost. Gear up is a wreck at any
speed. Touchdown shuts the
drive down; the band reads **DRIVE COLD · R TO START**. `R` starts her — two
seconds of spool for a courier, longer for a bigger drive, that runs out once begun — and once the band says **DRIVE HOT**,
`R` lifts her. Hold `R` straight through and she goes the moment she is hot. The
ramp has to be up, and walking out of the seat shuts her down again.

**11d. Set down on a rock** — a belt or Trojan rock, with a **grav-drive** fitted (a utility
slot; sold where mining kit is). A rock pulls at a millionth of a g, so nothing settles on
one unaided. `Shift+K` switches the drive on. Inside 500 m of a rock big enough to stand a
hull on (about 100 m across and up) it takes hold: the line under the crosshair reads
**GRAV-DRIVE HOLDS** and the height left. Gear down (`Shift+G`) and hands off: it pulls her in
and brakes her to a 3 m/s settle, which costs nothing. It will not pull with the gear up, and
it brakes at one g, so a fast arrival is still charged for what it could not take off.
It holds one rock at a time, and only that rock is solid; it does nothing in a planet's ring
or beside a world heavy enough to land on without it, and says so. Down, she stays down
with the drive on or off; `R` lifts her as from any ground, and the drive lets go for three
seconds so she can leave. She stands square to the face under her, legs out to it, and the
ramp or the lift comes down to the surface (**11h**).

**11e. A drone on a rock** — file a claim on the **belt** (or Trojan group) at any Guild desk,
once a quarter of it is surveyed. Landed on one of its rocks, `N` sets a drone down and
`Shift+N` picks it up; the HUD marks it within 400 km. It digs at the belt's grade. If the
rock is cut up or torpedoed, the drone goes with it.

**11f. From orbit, one key** — over a world you hold a claim on (within the scanner's range):
`N` drops a drone in a pod, `Shift+N` sends the crewed pod to found an outpost. Both go to the
best ground your survey has read. To choose the ground yourself, use the map:

**Drop pips** — on the survey map (`Shift+F3`, or the SURVEY tab of `F5`), click a cell of
a world you hold a claim on, then `D`. From orbit that sets a **pip**: the pod goes by itself
on the pass that carries you over it, at closest approach, if you pass within 15 degrees.
`D` again clears it. `Shift+D` drops now from where you are. A wide pass says how far and
which way, once. The flat map names the cell X and Y; the globe (`O`) by latitude and longitude.

**11g. The crewed pod** — 42,000 cr at the Guild desk, one aboard. `E` on the survey map sends
it to the pinned cell the same way (`Shift+E` now). It takes **two of your crew** down and
founds an outpost that stands in five days. The ground must be **RICH** or better, and it says
what the ground is when it refuses. Land there to fetch them back.

**11h. Walk on a rock** — landed on one with the grav-drive **on**, cycle out and go down the
ramp or lift. `WASD` walks, `Shift` runs, the mouse looks; go as far round as you like, the
ramp is marked. `E` within 4 m of it takes you in. `N` plants a drone at your feet, or empties
the one you are standing beside; `Shift+N` picks it up. If the hold goes you are in your suit:
hold `H` to be reeled home.

**11i. An outpost on a rock** — on foot, 30 m or more from the ship, `F`. It wants a live claim
on the belt, a rock 100 m in radius, two of your crew and 15,000 cr, and says which is missing.
It stands in five days. `E` beside it, or **OUTPOST** top left from the seat, opens its page:
bins, crew, site, dig, stores; `1`-`5` press the buttons. Leave a drone on the same rock and it
levels a site beside it, ten days or so.

**11j. The port under it** — on a level site, **SET ENGINEERS DOWN**, with 40 t of structural
alloys unloaded or brought in by the Guild. When they are through, the rock has a pad. It is on
the nav list. Fly within 500 m, gear down, hands off: it takes any ship up to 55 m, grav-drive or
not. `U` lifts you off. On foot, `E` at the elevator on the pad's edge goes down to the quarters;
the board in the commons brings your people back aboard, or leaves two there.

---

## Fighting, robbing, and getting paid

**Guns.** `Space` fires down the nose, `B` launches a missile at the locked
ship. You start with a photon pulse laser; the yard sells nine, an auto-turret
that fires itself at hostiles, a self-charging shield, and Hawk missiles.
Everything upgradable is in the yard: `B` while docked, where hull repairs
are too.

**Fire groups.** A hull with more than one hardpoint has two triggers, because
a beam strips a shield and a pulse opens a hull, and carrying both is the point.
Every gun starts on group A; **click a gun on `F5` to move it to B** — from the
fitted list, in flight, not only at a yard. Then:

| | Group A | Group B |
|---|---|---|
| Keyboard | `Space` | `Shift`+`Space` |
| Cockpit, mouse aim (`F9`) | mouse 1 | mouse 2 |
| Exterior view | *(Space)* | mouse 2 |

Hold either; hold both. With mouse aim on, the mouse flies the ship with no
button held, which is what frees the buttons up to be triggers. In the
exterior view mouse 1 stays the camera, because swinging the view around
the ship is what that view is for.

**Missile mounts, one key each.** Most hulls have one to three racks and the
two warships six, each holding one kind of missile, and each fires straight from
the seat:

| Mount | Mouse | Key |
|---|---|---|
| 1 | mouse 3 (the wheel click) | `PgUp` |
| 2 | mouse 4 | `PgDn` |
| 3 | mouse 5 | `End` |
| 4, 5, 6 | | `Del`, `Ins`, `'` |

**Change them in Options (`Esc`) → Missile mount keys:** `Enter` on a mount, then
press the key or button you want. A key that already does something in flight is
refused, and says what it does. The number stays with the rack, so one running
dry never moves the others onto new buttons. The WEAPONS panel, the box on the
glass and `H` all show which button is which. `B` fires the last mount again and
`Shift`+`B` marks the next one. **A rock torpedo takes two presses:** the first
lifts the launch guard, the second launches, and the guard falls shut after six
seconds. Its panel on F5 → WEAPONS still works.

**Hold right `Alt` to look around** without letting go of the ship — the
mouse turns your head instead of the nose, and releasing it puts the view
back where it was. (Left `Alt` is the other one: it hands the mouse to the
interface.)

**The tracers tell you which gun is firing.** A pulse throws a bolt, an
intermittent a broken line, a beam a solid one — all of them widest and
brightest at the muzzle. They travel slowly enough to see, which is a lie
told only to your eyes: the weapon is hitscan and the shot has already
landed before the first pixel is drawn.

**No firing under time compression.** Drop to 1x (`,`) first — at warp your
guns cycle every frame and the shot cannot be aimed at anything.

**Beams heat your own hull.** Every shot puts its rated waste heat into the
ship, and the catalogue prints the figure. A bare hull sheds 18 units a second,
so a photon beam (12/s) can be held down forever, a kaon beam (26/s) gives you
about twelve seconds, and a muon beam (46/s) under four. The ablative heat
shield covers all of them, which quietly makes a re-entry module combat gear —
and a **heat sink** buys about ten seconds of continuous heavy fire per charge,
then goes overboard white-hot with your heat in it, where anyone can see it.

**Knowing what you are shooting at.** Two scanners in the utility slot, and
they differ in *precision*, not access. The **hull scanner** (2,200 cr) gives
you a bar — enough to answer "is this one nearly dead". The **combat scanner**
(9,500 cr) gives you the numbers, hull and shields both — which is what you
need to answer "can I break it before its escort arrives". One at a time; the
reading shows on the TARGET page. With neither fitted you get no row at all,
because a blank reading and an undamaged ship must not look the same.

**Getting shot.** Shields soak first and recharge when things go quiet; hull
does not — repairs cost credits at the yard. At zero hull you lose the ship,
the cargo and the fittings, never the credits or the reputation. Pirates whose
demands you stall for thirty seconds stop asking.

**And you feel it from the seat.** A hit that reaches the hull flares red
through the whole cabin, and can take a console screen out with it — cracked,
dark, flickering, and useless until a yard replaces the glass (240 cr a panel,
on the same invoice as the hull). Losing the scope mid-fight means losing the
thing that tells you where your attacker is, which is the point. It never takes
your last screen, and the damage survives a save the way a dented hull does.

**Missions (`F7`).** Every port keeps a board: freight hauls, sealed-parcel
couriers to neighbouring stars, waste disposal runs. Deadlines are real —
a blown one fines you and the faction remembers. Standing and warrants both
live on this screen.

**Trading with a ship (`F4` → pick a ship → `Trade…`).** Within 120 km.
Their hold and yours on one board, with the port market's keys: ↑↓ pick a
line, → buy, ← sell, Shift for ten, Home buys as much as you can, End sells
all you may, Esc backs out. A lawful hull will not deal with you if its own
flag wants you; outlaw hulls deal with anybody. Your standing with the flag
moves the prices, and a deal earns standing by its size — up to four points
a faction a day. Trading with a rival's hull in someone's space costs you
with them, and the board tells you who before you press anything.

**Piracy (`F4` → pick a ship → `Piracy…`).** Demand cargo or credits. Armed
threats work on freighters; empty ones amuse them; trying it on the law starts
a fight. The rules of getting caught are the whole game: a witness within
150,000 km reports you instantly, otherwise the victim needs ten seconds to
get its distress call out — and a ship destroyed before it transmits was never
robbed at all. Wanted means police shoot on sight and that faction's stations
refuse you dock (surface pads still work — the smuggler's route). Pay the
bounty off at 160% somewhere that still takes your calls.

**Forcing a ground panel (`F4` → pick a port → `H`).** (Beside its cabinet, and
not cleared there; the page's header says `H force the panel` when it will. Anywhere
else `H` is help.) A surface port's doors
are not commanded on the port. They answer to a control cabinet standing out
on the rock beside the works, and it is exposed — you can set down next to it,
and so can somebody who was never granted anything. Standing decides whether
you are *granted* clearance and has no bearing at all on whether the cabinet
can be *taken*, so this is the way into a port that will never clear you.

You have to be beside it (about sixteen pad radii), and it is loud: a failed
attempt trips the alarm, books a bounty with the cabinet's owner, and locks
the panel for 45 seconds. A developed world has better locks than a backwater,
the same lock every time you come back to it. A breach opens the doors you are
standing at — it is **not** a launch clearance, and it does not follow you to
the next system.

**Ships.** Four hulls at the yard: the Talon you fly, a Dart that outruns
everything and carries nothing, a Peregrine that compromises well, and a Mule
that is slow, vast, and worth robbing. Trade-in at 70% of list; every hull can
lift off every surface port that exists — the liftoff rule is enforced in the
catalogue and pinned by a test.

**The fleet has real hulls now.** All 24 of your .glb models are imported —
open `hulls.html` to see every one spinning, labelled with its ID. The game
casts models to roles by ID in `Render.HULL_ASSIGN` (defaults follow the
filenames: trader-m flies the trade runs, police-m the patrols, fighter-m the
pirates, tug-m the waste haulers; capital-\* is imported and waiting for a
job). Tell me what any ID should be and it's a one-line change — or live, via
`Render.assignHull('pirate', 'fighter-s')`. New models: drop .glb files in a
folder and run `node tools/glb2hulls.js <folder>`.

**Every ship carries a registration** — two letters, four digits, deterministic
forever (yours is on F5; theirs are on the target page and the comms channel).

**The career persists.** Auto-saved every dock and on closing the tab, per
seed. Starting over is `Esc` → *Quit to main menu* → *New career*, which takes
two deliberate steps because it discards one. *New career* asks only the
seed; the ship is chosen after Halloway's lessons (see the top of this card):
`▲ ▼` choose, `Enter` takes it, `Esc` or `◂` steps back one question, and out
of the first one closes it for later. Sound is synthesised live — thrust rumble,
lasers, the dock clunk — and unmutes on your first keypress. So is the music: four slow
tracks with long quiet between them. It fades out in a fight and in a bar. `Esc` → *Options*
has its level (*Music*, 0% for none) and which track plays (*Music track*).

---

## What is new and least tested

- **The star's field, and storm wind (2026-12-21).** On the scanner
  (**Shift+F3**, or F5 → SURVEY) press **J**: the star, its active regions as
  loops that wind up from blue to red, and what each would send you if it
  went now. When one goes, its flare is the same flash you see on the star,
  and the storm that follows pushes the ship: about 1 mm/s² at 1 P beam-on.
  A typical storm leaves a balanced ship 1 to 2 m/s off course, one in ten
  14 m/s or more. **Shift+3** to brace, nose to the star to cut the push to a
  quarter. Least tested: whether the push is the right size to matter, and
  whether the loops read as wound or slack at a glance.
- **Power, systems and the air (2026-11-09).** **Shift+1** weapons, **Shift+2**
  drive, **Shift+3** shields, **Shift+4** subsystems each push a pip of the
  reactor's eight into that channel; **Shift+5** balances. Four pips is +28%
  gun damage, +28% shield protection, +35% thrust and cruise, or +28% for the
  subsystems (air, repairs, turret tracking). The strip above the
  deck, bottom left, shows them and can be clicked. Get up (**;**) and press
  **E** at the life support console (its own room on M/L/XL hulls, a crawlspace
  behind the seat on S hulls) to see every system's health and the cabin air,
  start a field patch (to 70%), and move power. Flying without a shield up
  carries a 3% chance of a micrometeoroid strike per hundred million km; with
  the life support under 60% the air drains, your crew and passengers suffer,
  and any port takes you in without clearance and without a fine. The numbers
  (the 3% most of all) are first guesses and want your opinion.
- **Crew stations you can sit at (2026-12-24).** Get up (**;**) and press **E**
  at a gunnery station on the bridge, or at the turret's own seat. With a
  turret fitted and the ship clear of the port, the console's window is the
  mount's own sight: **mouse** or arrows aim, **click** or **Space** fire,
  **right click** or **Z** magnify, **E** or **Esc** stand up. Anything after
  you that is not in the glass has an arrow pointing the way to turn. Nobody
  needs to be hired to it, and while you have it the hired gunner leaves the
  mount alone. An engineering station opens the systems and power board; on a
  bridge with one console (the Tallyman, the Mule, the Dart and the other
  medium hulls) **Tab** there is the turret. If a hand is in the seat, **E**
  has them get up and **T** talks to them. Least tested: whether the aim is
  too quick or too slow for a mouse, and how a real fight feels from it.
- **The fleet room (2026-12-24).** A place aboard to run your other ships
  from. Medium hulls and bigger have a room for it, off the passage on the
  main deck: get up (**;**), sit at the desk with **E**. The Talon, Wren,
  Bollard and Lance have a console in the cockpit wall beside the seat, and
  so, for now, do the Capital and the Carrier; from the seat of those, F5 →
  FLEET works it too. **▲ ▼** pick a ship, **▶** or **Enter** her orders,
  **Enter** again gives the one picked, **◀** back to the ships, **Esc** or
  **E** stands up. Where a hull has one free space and a survey instrument,
  the science station and the fleet share the seat: **Tab** changes between
  them. She can be sent to a port, put to work, or called off, in the system
  you are in; one at another star still takes the FTL radio. With a fleet
  room aboard, the radio room is not always the last door along the passage.
  Least tested: walking to it on the Crawler, and the size of the text.
- **The science station (2026-12-24).** Fit any survey instrument (scanner,
  gravimeter, magnetometer, weather sounder) to a medium hull or bigger and
  she has a room for it: the last door along the passage, on the main deck.
  **E** at the console opens the planetary scanner in its own window;
  **Shift+M** switches the survey on, **Shift+B** steps the survey power
  boost (off, half or all of the reactor's spare power to the instruments,
  2027-01-01), **Enter** runs the field sweep, **Esc** stands you up. On the Capital, and a Meridian with no turret, it is on
  **Tab** at an engineering station. Least tested: how the new consoles run
  on the Crawler's own graphics card, since their screens are drawn by it.
- **The FTL radio.** Every ship has a radio room: the last door to starboard
  along the passage (the last but one, if she has a science station), or on a ship with a lift, a door in the port wall of
  the lift lobby on the bridge deck. Get up (**;**), walk there and press
  **E** at the set. It opens a window of its own, with an inbox and a call
  list (**Tab** changes between them, **Enter** opens a line, **Esc** or
  **E** leaves). No F-key opens it. (2026-12-21: it is wired, and there is
  somebody to call.)
  - **The lists.** **Tab** inbox / call, **▲ ▼** pick, **Enter** opens,
    **X** deletes a letter, **Esc** or **E** leaves. A dim line says under
    it why it cannot be called.
  - **A letter.** **Enter** gives the answer picked with **▲ ▼**, **C** calls
    back whoever wrote, **X** deletes, **Esc** back to the inbox.
  - **A call** is a line of text: type, **Backspace** deletes, **Enter**
    shows what it was read as, **Enter** again sends. **Esc** clears the
    read, then the line, then hangs up. When it says *did not follow*,
    **▲ ▼** picks one of the two readings offered and **Enter** takes it,
    or edit the line; that costs nothing. A weighty read (a threat, paying,
    an order to a ship) the model reached on its own asks once more: **Enter**
    is yes, **Esc** edits. The footer always says which reader is reading.
  - **Send to a registration** (the last line of the call list): type the
    code, AB-1234, **Enter**, then the message, **Enter** to read it and
    **Enter** to send. The answer comes back as a letter. **Esc** steps back.
  - **Your own ships.** Pick one in the call list: **Enter** calls her, **M**
    writes her a letter. Either way she takes questions and orders: *come to
    me*, *make for <port>* (a port where she is), *stand down*, *hold*.
    Under your own star she acts at once. At another star the order has to
    get there: about 10 s next door, 80 s right across the map, and the set
    tells you when she has it and when her answer is back.
  - **Come to me.** She comes to where you were when you sent it, in flight
    or on a clamp, and holds 5 km behind you on your orbit until you send
    her on. From another star she jumps on her own hydrogen, and her answer
    says when she gets there (a jump is hours a light year, so think in
    days). With too little in her tank she refuses, with the tonnes. She
    does not fight for you.
  - **A quicker radio.** Yards sell a **Fleet FTL set** (2.5 times the speed,
    medium hulls and up) and a **Command FTL array** (8 times, large and up).
    Utility slot, one at a time, on the ship you send from.
  - **What it costs.** A relay is 60 cr here, 120 cr plus 12 cr a light
    year elsewhere (at most 480), and 40 cr each price you ask. Your own
    ships, captains, the offices, the Syndicate and letters are free.
  - **Replies as mail (2026-12-24, a test, off by default).** `Esc`, Options,
    **FTL radio replies (test)**: *Live calls* is how it has been. *Mail,
    with a delay* sends what you type across to them and the answer comes
    back as a letter: a couple of seconds inside your own system, about 10
    seconds for the next star, 40 for a middling one, over a minute right
    across the map. A quicker radio shortens all of it. *Mail, written by a
    small model* is the same, and captains, offices and your own pilots
    answer talk the game has no line for, and add a word of their own under
    the facts. Orders to your ships work as above, and are answered in the
    game's own words. A letter still being written is held for up to 45
    seconds; in your own system the screen says *writing back* meanwhile.
    The second Tab page is then **WRITE TO**, an arrow on the screen shows a letter going ▶ and its answer coming back ◀, and
    **Esc** leaves without losing anything: every answer is in the inbox.
    The model needs `npm run models:writer` once (1.1 GB). The footer says
    who is writing, and if it is the game's own lines, why. Least tested:
    how fast the model is on the Crawler, and whether frames suffer while
    it writes.
  - **Knowing it is waiting.** A lamp on the right of the screen (bottom
    right in flight, top right on foot aboard): amber while letters or a
    call wait, red and blinking with the seconds left while a call rings.
    A chime with it, and a **RADIO** line at the foot of the **F4** contact
    list. A ringing call drops time warp to 1× and holds it there; walk to
    the set and **Enter** on the top line of the call list picks up. Left
    to ring out, it becomes a letter you can call back. None of the three
    opens the radio.
- **Combat balance.** 875 automated tests pin the mechanisms — witness logic,
  missile guidance, trade-in maths — but whether a pirate fight is FUN at these
  numbers is a judgement no test can make. Damage, ranges and prices all live at
  the top of `src/combat.js` and want your opinion.
- **The trader hull.** The ship you fly is the low-poly trader from Claude
  Design, per-part colour and all. Police, pirates, freighters and the rest still
  have their own silhouettes — say the word and they get the same treatment.
- **NPC gunnery is abstract** — a hit-chance roll per shot rather than simulated
  bolts, with your transverse speed genuinely making you harder to hit. Dodge by
  thrusting sideways, not by jinking the nose.
- **Underground bays are new.** The generation, docking and undocking are pinned
  by tests; the shaft and chamber are one shared low-poly mesh rather than a
  hand-built model per bay, and I have not yet flown one live in a browser myself
  to confirm the approach reads well at every window size — that is worth an
  honest look before calling it finished.
- **The console panels are a judgement call about legibility.** They were
  removed once for exactly this reason: instruments in perspective are harder
  to read than instruments drawn square. They are back because a lit console
  that is doing something is most of what makes a cockpit a cockpit — but the
  flat band still carries every number, and `K` is there because I do not think
  one answer suits everyone. Tell me which of the three you actually fly in.
- **The panel geometry was tuned at 800 × 697 in a browser**, not derived. The
  layout is angular so it holds at other sizes, but the arc is as wide as it can
  be before the outer screens walk off the side of a narrow window — if yours is
  much wider or much taller than that, I want to know what it looks like.
- **The autopilot's cruise leg burns real reaction mass** — about two tonnes
  for two million km in testing. That is a cost I picked by not thinking about
  it, and it wants your opinion more than my arithmetic does.
- **The predicted path is now a few frames old rather than a few frames long.**
  The integration was 8-25 ms landing inside one frame, four to twelve times a
  second — the stall you could feel while burning. It is the same arithmetic,
  now spent 3 ms at a time across frames and collected when it finishes.
  Measured here while thrusting: median frame 4.9 ms → 3.9 ms, worst 14 ms →
  9 ms, and the path itself is identical point-for-point (pinned by a test).
  If you can still feel a hitch under thrust, I want to know — the remaining
  spikes are the impact scan, which only runs with prediction OFF (`V`).
- **Traffic landing on pads is new and unproven at close range.** The approach
  is an interpolation, not a flown landing: it is right at both ends and
  plausible in between, but I have not watched one come down from the ground
  next to it. If it looks like a ship being dragged rather than flying, say so.

## What is most useful to tell me

Screenshots beat descriptions. Failing that:

- your window size, and whether anything overlaps
- anything unreadable — too small, wrong colour, behind something else
- anything that *feels* wrong even if it works: too slow, too fast, too fiddly
- anything you expected to be able to do and could not find

If it throws, the error is painted on the canvas in red rather than vanishing into
the console — but the browser console (`F12`) will have the stack.
