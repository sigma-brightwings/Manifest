# Fewer screens

2027-01-01. Astra chose fewer screens over tidying each one in place, and left
the arrangement open: related things together, the most used first. The
arrangement below is this design's. There are no usage figures, so "most used"
is a judgement, and the order is one list that is easy to change.

## Why

Ten screens and eight tabs on F5. F9 was a settings page whose two controls were
already in Options. F10 listed the hold that F5 lists. GUNS and ORDNANCE were two
mostly empty tabs about one thing, and PANELS is set once. The same key hints were
written in up to three places, and the scanner's were cut off.

## The bar: eight

F1 FLIGHT, F2 ORBITS, F3 NAV, F4 COMMS, F5 SHIP, F6 GALAXY, F7 MISSIONS, F8 JUMP.
Keys and order as they were: the lessons, the flight card and players' hands
know them.

The two keys that lose their screens keep their use:

- F9 (and 9) switches mouse aim on or off where you are, and says which. No page.
  Sensitivity stays in Options; what each way does is said in Options and in help.
- F10 (and 0) opens F5 on its first tab, where the manifest now is.

## F5: six tabs, most used first

| Tab | id | Holds |
|---|---|---|
| SHIP & CARGO | `status` | the ship, her equipment, the hold, and all the manifest said |
| WEAPONS | `weapons` | the guns board and the ordnance panel side by side |
| FLEET | `fleet` | as it was |
| SURVEY | `survey` | as it was; Shift+F3 is its own way in |
| NOTES | `notes` | as it was |
| DECKS | `decks` | as it was |

Tab steps forward, Shift+Tab back. One table, `Screens.SHIP_TABS`, feeds the strip,
the keys and the hints. The old ids `guns` and `ordnance` mean `weapons` wherever
something still asks for them; `panels` opens the page below.

**The hold keeps what the manifest had:** what is on contract, what is contraband,
what each cargo is worth here (or the best price in the system and where, under
way), the contracts with their time left, and the totals. Ejecting, TO TANKS and
TO DRIVE stay. Value and status give way first in a small window; the eject
buttons never do.

**WEAPONS has the ordnance keys**, guard and all: C lifts it, Enter launches only
with it up, D disarms, X detonates. The guard still drops on leaving the tab.
Delete and Backspace do nothing there. On the two old tabs they threw out cargo
that was not on the screen, which was a fault.

## Panels

The console panel picker leaves F5 for Options, as COCKPIT PANELS, and is a page
off the bar (a hidden entry in `MODES`, like the scanner). Esc goes back to
Options if it was opened from there. Not offered from the title card, where there
is no cockpit yet.

## Hints

Each screen says its keys once, in its header, and only what fits: the least
needed drop first, whole, never cut mid word. Panels stop repeating them. The
full list for every screen is in help, and H opens help at the part about the
screen you are on. Help's own mistake is put right (F10 was never manoeuvre
planning again after it became the manifest).

## The yard

FITTING opens on the ship's own fittings. Dockside business (bribe, bounty)
goes under them, so it is not the row Enter would take on arrival. Repair, when
she is hurt, stays first.

## Text cut off

The orbit map's BODIES heading, and on the galaxy chart the star's metal line and
the remote spectroscopy line, fit their panels.

## Not touched

The fleet tab's order list (another pull request has it), prices, saves and the
save version, generation. Nothing a player can do now is lost.
