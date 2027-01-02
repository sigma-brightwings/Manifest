# Station walks and bays by type

2027-01-02. Decided with Astra, who approved a sketch of the seven layouts
and asked for walking to be made better use of, and then for the bays to
match what each station does.

## Why

The walk outside your ship was the same corridor at every station, though the
models are seven different shapes, and the place you land in was the same
plate in every hall.

## The walk

| Station | Walk | State |
|---|---|---|
| Spine | One long straight corridor. Concourse half way along, cargo hall opposite, bar and crew hall off them, heavy berth at the far end | built |
| Ring | A squared loop, walkable all the way round, concourse and cargo in the middle on spokes, berths outside it | built |
| Cradle | Four arms that meet at the concourse, with bar, crew hall and cargo beside it | built |
| Refinery | Two wide ways of berths facing across a big cargo hall, the concourse at one end of it, bar and crew hall at the other | built |
| Shipyard | A gallery with every bay down one side, windows and the rooms down the other | built |
| Fab, skimmer | A horseshoe, concourse in the bend, windows on the court between its legs | built |
| Ground ports | A straight corridor with staggered bays, cargo hall and concourse at the end | built |

Carriers, farms, comet stations and underground ports have no shape here and
keep the plan they had, to the byte.

Corridors differ in width, height, light and what is on the walls: 6 m and 6 m
high at a refinery, 6 m and 5.6 at a yard, 4.4 and 4.8 elsewhere.

Each row of bays is filled so that the next bay goes where its door is nearest
the concourse, bays with air before those without (a ground port's heavy pads
last). So the long walk is to the berths with the fewest callers.

- Every berth is reached on foot, through its own door and down a flight of
  stairs to the corridor. The lift panels stay as a shortcut; none has to be
  used.
- There are things to pass: a lounge with a window, a noodle bar, lockers, a
  workshop, sleeping pods, a garden. People use them.
- Signs over the corridor point the way that is really shortest.
- Every shop, counter, board and back room is still there, and your berth has
  the number and the bay it had.
- Sea platforms and rock outposts are not part of this.

## The bay

`src/berthworks.js`. All seven orbital types.

| Station | Round the berth |
|---|---|
| Spine | container stacks, a crane on legs, a conveyor |
| Ring | glazed waiting halls, canopies with seats, gate signs, planters |
| Cradle | scaffold, a robot arm, engine bells on stands |
| Refinery | tanks, distillation columns with a flare, pipe racks |
| Shipyard | ribs of part-built hulls, a jib crane, plate and pipe stock |
| Skimmer | pressure vessels in racks, compressors, scoop intakes |
| Fab | clean rooms, an air shower, gas cylinders |

There is one set of boxes, in the station's own frame, drawn with the stand.
The seat, the outside camera, the cutaway and a walker on the plate all see
the same ones, so the place you land in is the place you walk out into.

Nothing is put where it does not fit. Each piece takes the first place out
from the kerb that is clear of the station's walls, its moving doors, the
next berth, and the way of every ship, this berth's own included; otherwise
it is left out. It is all outside the kerb, so no walker can touch it. At a
yard, where the berth is a carriage that goes up and down the slip, its works
ride with it.

Limits: a ring's heavy bay is the head of its lift shaft and has no room for
any. A few bays with a wall close by have less than the rest.

## The door, where the station's own walls are in the way

A berth's door and stair are stood in the station model, which was not made
for them. From the bay, the shaft is cut out of the model, its inside and the
other berths' fittings (main.js stairWell, queueBayFittings). At a ground port
the cut starts a metre in front of the door, as its hangar's wall can stand
there. Only the berth you are at has its flight drawn, and a neighbour whose
door is on the same spot (a city pad's) has its door left out while you are
there.

## Tests

`test/stationwalks.test.js`, on 36 models (`test/data/station-bays.json`,
measured in the running game): every room and berth with air can be walked to,
nothing overlaps, and nothing of the bay's fittings is across a stair. `test/berthworks.test.js`: every berth of 18
designs, and every ship in and out, in steps of 6 m or less near a bay.
