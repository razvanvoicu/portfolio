Generating Challenges
=====================

Once you understand the concentric circles of Ackermann steering, the natural
way to internalize them is practice—lots of tight corners, narrow bays, awkward
pillars, and restricted clearances where you have to plan your turns ahead of
time rather than relying on brute-force trial and error.

Building a great progression of parking puzzles raises three practical design
questions: how do you guarantee every tight layout is physically solvable, how
do you structure difficulty so players build intuition step by step, and how do
you make static levels work identically across wide desktop monitors and tall
portrait phones?

Why random mazes do not work for cars
-------------------------------------

If you were building a grid puzzle for a character that can step north, south,
east, or west on the spot, generating a solvable maze would be textbook: drop
obstacles, run a breadth-first search, and check whether the goal is reachable.

A car is **non-holonomic**—it cannot slide sideways, and its turning radius is
strictly bounded from below by its wheelbase and maximum steering lock. If you
scatter walls and pillars at random across a canvas and drop a parking spot in
the corner, two bad things happen almost immediately:

1. **Most dense layouts are unsolvable.** A gap slightly wider than the car
   itself might look open, yet be physically impossible to round because the
   swept annular width ``r_max − r_min`` exceeds the corridor width.
2. **Verifying solvability after the fact is expensive.** Checking whether *any*
   sequence of Ackermann arcs and reversals gets from start to goal requires a
   continuous motion planner (such as Hybrid A* over ``(x, y, θ)``), which is
   heavy to run synchronously in a browser every time a new level starts—and
   still offers no clean way to control how many direction changes or steering
   adjustments a human ought to need.

A canonical 16:9 arena across every device
------------------------------------------

Early prototypes sized each parking lot directly to the player's browser window.
That filled the screen nicely, but it made **shared static levels** impossible:
a puzzle sculpted for a ``16:9`` laptop monitor would either squash into tiny
letterboxed strips on a phone or leave half of a desktop display empty.

The solution in `Parking Skill <https://parkingskill.raz.sg>`_ is a **canonical
16:9 parking lot** (``24.0 m × 13.5 m`` for a standard ``4.50 m`` sedan, scaled
proportionally if the player configures a longer or shorter car):

- On **landscape screens** (desktops, laptops, tablets), the ``16:9`` arena
  scales proportionally to fill the usable playfield.
- On **tall portrait phones**, the renderer automatically rotates the arena
  **90° clockwise** so the long axis runs vertically down the display—using the
  entire phone screen edge to edge while keeping the exact same puzzle geometry,
  car-relative steering controls, and upright ``ICR`` labels.

Because every device renders the exact same ``16:9`` coordinate space, static
levels play identically whether you practice at a desk or on a phone.

Difficulty tiers: classics first, then stretches
------------------------------------------------

To guide a beginner from familiar maneuvers into multi-reversal obstacle
courses, difficulty increases **every 10 puzzles**:

- **Difficulty 0 (Levels 1–10): Classic driving-school scenarios.** The first
  ten levels cover timeless real-world drills—wide and tight-aisle 90°
  perpendicular bays (forward and reverse), curbside parallel parking, angled
  ``45°`` mall bays, pillar-flanked garage stalls, and narrow driveway turn-ins.
  Each starts with **1 initial token**.
- **Difficulty ``n ≥ 1`` (Levels 11–20, 21–30, …): Stretch-based challenges.**
  Define a **stretch** as a continuous sequence of moves in one travel
  direction—between the start and the first direction change, between two
  consecutive direction changes, or between the last direction change and the
  final park. Within a single stretch, the driver can adjust the steering angle
  multiple times without reversing.

  For Difficulty ``n`` (where ``n ≥ 1``), the generator carves puzzles that
  require:

  - **``n + 1`` stretches** (meaning ``n`` direction reversals along the carved
    solution),
  - **at most ``n + 3`` steering changes per stretch**, and
  - **``n + 1`` initial tokens** (so Difficulty 1 starts with 2 tokens,
    Difficulty 2 with 3, Difficulty 3 with 4, Difficulty 4 with 5, and so on).

Completing the 10th puzzle of any difficulty tier celebrates with a flashing
**LEVEL UP** banner alongside **SUCCESS!** before stepping into the next tier.

Carving backwards from the solution
-----------------------------------

For every procedural puzzle (Difficulty ``n ≥ 1``), solvability relies on a
single physical symmetry of Ackermann kinematics: **motion along any circular
arc is strictly time-reversible.**

If you start at pose ``P`` with steering angle ``δ``, advance forward by
``+Δs`` to reach ``P'``, and then reverse by ``−Δs`` at the exact same steering
angle ``δ``, you land back at ``P`` down to floating-point precision.

That turns level generation inside out. Instead of building an obstacle course
and hoping a car can squeeze through it, we **start with the car already parked
cleanly inside the parking spot and drive it out**:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/diagram-corridor-carving.png
      :align: center
      :alt: Three-stage level generation pipeline on a 16:9 arena. Stage 1 places the bay and carves n+1 stretches (with at most n+3 steering changes per stretch) outward from the bay to a distant start pose while granting n+1 initial tokens. Stage 2 inflates every sampled pose and full-lock reversal junction by +0.15 m to form a protected safety tube. Stage 3 places shortcut blockers, bay walls, dividers, and freehand pillars strictly outside that corridor with zero overlap.

Here is how each stage works:

1. **Anchor the bay toward one end of the 16:9 arena.** The parking spot—sized
   ``1.10×`` larger than the car in both length and width—is placed near one end
   of the ``24.0 m × 13.5 m`` lot across four bay archetypes (**parallel**,
   **perpendicular**, **angled/diagonal**, or **chicane**), leaving the full
   length of the arena open for the approach.
2. **Carve ``n + 1`` stretches outward.** Starting neatly parked inside the bay,
   the generator alternates forward and reverse stretches ``n + 1`` times. Each
   stretch consists of ``1`` to ``n + 3`` legal Ackermann arcs chosen from
   candidate steering angles that push away from the bay, stay well clear of the
   perimeter walls, and leave enough room at every reversal junction to swing
   the front wheels cleanly to full left and right lock. Across candidate
   rollouts, it picks a route with a wide start-to-bay span.
3. **Inflate a human-playable safety tube.** Placing walls flush against the
   exact carved path would make a level solvable only by a robot matching exact
   floating-point angles. Instead, the generator samples poses along every
   stretch (roughly every ``0.65 m``) plus every reversal junction and wraps
   each sample in an **inflated safety car** padded by ``+0.15 m`` on every
   side, while also protecting full-lock steering sweeps at the start pose and
   inside the parking spot.

Blocking shortcuts and packing non-overlapping obstacles
--------------------------------------------------------

Everything outside that protected safety tube is available for geometry. To keep
players from ignoring an interesting multi-stretch route and cutting straight
across an empty lot, the generator populates the arena in **five layered
passes**:

1. **Concave corner fillets** at the four perimeter corners with randomized
   radii, softening the bounding box into realistic curved garage corners.
2. **Shortcut-blocking walls and pillars** placed deliberately along the direct
   line of sight between the start pose and the parking bay (and between
   consecutive reversal cusps), forcing the player to engage with the geometry
   of the carved route rather than driving straight across open space.
3. **Parking bay flanking walls**—rounded blocks positioned beside the parking
   spot to recreate neighboring parked cars or structural bay dividers.
4. **Structural dividing walls**—horizontal and vertical rounded rectangles with
   independently randomized corner radii that create aisles, bends, and tight
   corridors.
5. **Freehand organic pillars**—smooth 28-vertex closed curves built from
   harmonic radial modulation (combining 2nd, 3rd, and 4th angular harmonics
   with random stretch and rotation), placed in primary and filler passes to
   tuck irregular pillars into leftover open pockets.

Every single candidate obstacle must pass **two strict gates** before it is
accepted:

- **Corridor clearance:** none of the car's five rounded-rectangle collision
  primitives (the car body plus all four independently rotated wheels) may touch
  the obstacle at any sampled pose along the padded corridor, at any reversal
  junction, at the start pose, or inside the parking spot.
- **Zero overlap:** an exact polygon-vs-polygon test (vertex containment, edge
  intersection, and minimum boundary separation of ``0.10 m``) rejects any
  obstacle that overlaps or grazes an already-placed obstacle, and keeps all
  interior walls and pillars clear of the perimeter frame.

50 bundled static levels—plus endless procedural tiers
------------------------------------------------------

Using this pipeline, we generated and end-to-end verified **50 static 16:9
levels**—10 classic drills for Difficulty 0 plus 10 curated stretch puzzles each
for Difficulties 1, 2, 3, and 4—and bundled them directly into the game's source
code:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/diagram-archetypes.png
      :align: center
      :alt: Four-panel showcase of real bundled 16:9 static Parking Skill levels across four difficulty tiers: Level 1 (Difficulty 0 Classic Parallel Park, 7 obstacles, 1 token), Level 11 (Difficulty 1, 2 stretches, 28 obstacles, 2 tokens), Level 22 (Difficulty 2, 3 stretches, 32 obstacles, 3 tokens), and Level 32 (Difficulty 3, 4 stretches, 34 obstacles, 4 tokens).

Every one of the 50 bundled levels is automatically tested by replaying its
stored solution step by step through the live game engine at **0 m parking
tolerance**, guaranteeing zero collisions and a clean park on every device.

Beyond Level 50 (Difficulty 5 and higher)—or whenever you configure custom car
dimensions in Settings—the exact same ``16:9`` generator runs live in the
browser in roughly **50–100 milliseconds**, producing fresh, dense,
non-overlapping challenges tailored to your custom vehicle.

Why levels and progress are persisted verbatim
----------------------------------------------

Whether a level comes from the 50 bundled ``16:9`` puzzles or from the live
procedural generator beyond Level 50, every played level—its exact polygon
vertices, parking spot, start pose, solution path, token allowance, and car
configuration—is serialized directly into browser ``localStorage``. Replaying a
previous level never re-generates it; it reloads the exact arena down to the
millimeter so every attempt to beat your best direction-change count and time is
a genuine apples-to-apples test of your steering skill.
