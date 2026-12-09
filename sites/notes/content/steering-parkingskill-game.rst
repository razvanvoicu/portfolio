The "Parking Skill" Game
========================

All of the geometry and level design discussed in the previous two articles
comes together in `Parking Skill <https://parkingskill.raz.sg>`_, a top-down 2D
browser game and installable Progressive Web App (PWA) designed to make
Ackermann steering visible, interactive, and tactile on both desktop and mobile
screens.

Unlike arcade driving games built around speed and drifting, Parking Skill is
deliberately **step-based**. You alternate between adjusting the steering angle
and nudging the car forward or backward in small, precise increments, watching
the instantaneous center of rotation, wheel paths, and predicted contact points
update live before you commit to the next move.

Classic driving-school levels and progressive difficulty
--------------------------------------------------------

Parking Skill ships with **50 curated 16:9 static levels** stored directly in
the app, organized into difficulty tiers that step up every 10 puzzles (with
endless procedural tiers continuing seamlessly from Level 51 onward):

- **Difficulty 0 (Levels 1–10)** opens with ten familiar driving-school drills—
  curbside parallel parking, wide and tight-aisle perpendicular bays, angled
  ``45°`` mall spots, and pillar-flanked garage stalls—each granting **1 initial
  token**:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/shot-classic-level.png
      :align: center
      :alt: Parking Skill Level 5 (Difficulty 0) showing a classic tight-aisle perpendicular bay between parked cars, with the car steered 22 degrees left, haloed ICR marker, clipped purple and pink trajectories ending at a red X impact marker, and the rotating steering-wheel HUD pill.

- **Difficulty ``n ≥ 1`` (Levels 11–50 and beyond)** introduces dense obstacle
  courses carved from ``n + 1`` stretches (at most ``n + 3`` steering changes
  per stretch) and grants **``n + 1`` initial tokens** (Difficulty 1 gives 2
  tokens, Difficulty 2 gives 3, Difficulty 3 gives 4, and so on).

The main arena, live overlays, and collision preview
----------------------------------------------------

Every arena uses a **canonical 16:9 parking lot** rendered in a calm,
high-contrast architectural palette: a warm light-stone grid floor, raised
medium-gray walls and freehand pillars with subtle drop shadows, a dark-green
**PARK HERE** bay, and a translucent light-blue sedan whose four dark-gray
grooved tires remain visible as they pivot around their own centers:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/shot-desktop-icr.png
      :align: center
      :alt: Parking Skill Level 11 (Difficulty 1) showing the car steered 28 degrees right with dotted red wheel axes meeting at the haloed ICR inside the arena, soft dotted lavender wheel paths, vivid pink extreme-point clearance arcs clipped cleanly at a red X collision marker on the bottom wall, raised gray walls and freehand pillars, the green PARK HERE spot, top status bar, and bottom 4-button control bar.

As soon as you turn the front wheels off ``0°``, four visual cues make the
underlying geometry unmistakable:

- **Dotted red lines and a haloed ICR badge** appear whenever the instantaneous
  center of rotation falls inside the arena, visually demonstrating that all
  four wheel axes stay strictly concurrent on the rear-axle line.
- **Soft dotted lavender arcs** trace the circular trajectories of all four
  wheels.
- **Vivid pink arcs** trace the exact nearest and furthest points on the car
  (including any protruding angled front tire), showing immediately whether your
  current steering angle will clear an upcoming pillar or clip it.
- **Predicted collision preview (red ``×``):** rather than drawing trajectories
  blindly through walls, the renderer clips the projected arcs at the **first
  obstacle contact** along the current steering circle and marks that impact
  point with a crisp red **``×``**.
- **"Almost in" parking hint:** once the car overlaps the green parking bay, any
  corner or protruding angled wheel that still sits slightly outside the green
  rectangle glows subtly **amber**, showing at a glance whether a small nudge or
  straightening the wheels will finish the park.

Direction-aware trajectories and Reverse mode
---------------------------------------------

Every trajectory—lavender wheel paths, pink clearance arcs, and the red ``×``
impact marker—is drawn **strictly in the current direction of travel**,
reinforcing whether the car is about to move forward or backward.

Pressing ``Space`` (or tapping the back-and-forth arrow button on the right)
toggles between **▲ FWD** (blue) and **▼ REV** (orange). The car's reverse
lamps light up, the direction chevron flips, and all trajectories swing behind
the car along the exact reverse arcs:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/shot-reverse-trajectories.png
      :align: center
      :alt: Parking Skill Level 11 switched into Reverse mode showing the orange REV pill in the status bar, highlighted direction-toggle button, white reverse lamps on the car, and all lavender and pink trajectories extending behind the car to a red X impact marker on an adjacent vertical wall.

The scoring objective is to **minimize direction changes**:

- Each level starts with an initial **token allowance** of ``n + 1`` for
  Difficulty ``n`` (``1`` token on Difficulty 0, ``2`` on Difficulty 1, ``3`` on
  Difficulty 2, and so on).
- Every time you actually *move* in the opposite direction of your previous
  move, **1 token is deducted**.
- Toggling direction back and forth *without* moving in between is never
  penalized—so you can freely preview both forward and reverse trajectories from
  any position before committing.
- Tokens may drop below zero (highlighted in red); the game never kicks you out
  of a level, letting you finish, learn from the maneuver, and replay to beat
  your best score.

Fine-grained controls, one-tap straighten, and collision feedback
-----------------------------------------------------------------

Every tap or keypress adjusts the car in fine, controllable increments while
staying fast over longer open stretches:

- ``←`` / ``→`` (or the left/right arrow buttons) turn the steering angle by
  **0.5°** per press (up to full lock at ``±36°``).
- ``Enter`` (or the blue upward-triangle button) pushes the car **5 cm**
  (``0.05 m``) along its Ackermann arc.
- ``Space`` (or the back-and-forth button) toggles Forward / Reverse.
- **One-tap straighten:** the **Steer** pill in the status bar displays a live
  rotating mini steering-wheel icon alongside the angle (such as ``R 28°``).
  Clicking that pill—or pressing ``C``, ``0``, or ``↑``—immediately centers the
  front wheels back to ``0°`` (stopping cleanly if an obstacle blocks a tire).
- **Hold acceleration & coarse steps:** press-and-holding any driving button
  starts at a gentle cadence and smoothly accelerates after ``650 ms`` for
  gliding down straight aisles; on desktop keyboards, holding ``Shift`` jumps in
  coarse **4°** steering or **25 cm** driving increments.

Collision checks test all five rounded-rectangle primitives—the car body plus
all four independently angled wheels—against every obstacle polygon using swept
sub-steps, stopping the car cleanly flush on contact. A subtle translucent
**swept breadcrumb trail** (toggleable in Settings) shows the exact corridor
your car has traced so far:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/shot-collision-feedback.png
      :align: center
      :alt: Car stopped flush against the bottom wall on Level 11 with a translucent blue swept path trail behind it, red contact outline around the car, and a bottom toast reading Car hit obstacle — steer or reverse.

There is no artificial point penalty for bumping a wall or pillar—the natural
penalty comes from having to change steering or reverse out, which costs a
token. If an angled front wheel itself contacts an obstacle while turning or
moving, the red outline highlights that specific tire.

Completing a level and leveling up
----------------------------------

A level completes the instant the entire car—body and all four angled wheels—
lies inside the green **PARK HERE** rectangle (expanded by the configurable
parking tolerance). Containment is checked after **every movement step and every
steering increment**, so straightening a protruding front wheel inside the box
triggers completion immediately, and the **PARK HERE** label fades subtly into
the background once parked.

Rather than blocking the view with a modal pop-up, completion flashes a large
orange **SUCCESS!** banner directly over the parking lot for 3 seconds. When you
finish the 10th puzzle of a difficulty tier (Levels 10, 20, 30, …), a bold gold
**LEVEL UP · DIFFICULTY N!** banner flashes right alongside it:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/shot-success-banner.png
      :align: center
      :alt: Car neatly parked inside the green bay on Level 10 (last puzzle of Difficulty 0) with a large flashing orange SUCCESS! banner and a bold gold LEVEL UP DIFFICULTY 1! banner overlaid on the arena, with Next Level active in the top bar.

Once the 3-second celebration clears, a green **Level Completed** badge appears
in the status bar and the green **Next Level →** button stays active right next
to **↺ Restart** until you choose to move on:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/shot-level-completed.png
      :align: center
      :alt: Completed Level 10 state after the 3-second banner fades, showing the green Level Completed pill in the status bar, faded PARK HERE label beneath the parked car, and the green Next Level button next to Restart.

While playing an uncompleted current level, **Next Level →** stays hidden so the
top bar remains uncluttered.

Watching the solution with "Solve"
----------------------------------

Because every bundled and procedural level stores a verified, time-reversible
Ackermann path, the app always knows a guaranteed collision-free solution. If
you ever get stuck—or simply want to study how a multi-stretch maneuver threads
through tight pillars—press the **Solve** button in the top-right corner next to
**↺ Restart**.

Pressing **Solve** resets the car to its starting pose and animates the complete
maneuver at an easy-to-follow pace while displaying a floating playback control
bar at the top of the arena with **Pause / Resume** and **1× / 2×** speed
controls:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/shot-solve-playback.png
      :align: center
      :alt: Parking Skill mid-Solve animation on Level 1 with the floating Solving bar at the top of the arena offering Pause and 1x/2x speed controls, while the car curves smoothly along its swept trail toward the green bay.

When playback finishes, the level is recorded with the status **Revealed**
rather than **Completed**:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/shot-level-revealed.png
      :align: center
      :alt: Level 1 after Solve completes, showing the car parked straight inside the green bay with its swept path trail behind it, the purple Level Revealed pill in the status bar, and Restart and Next Level active.

- The status bar displays a purple **Level Revealed** pill (with no orange
  **SUCCESS!** celebration), and the level selector marks it **Revealed**.
- **Next Level →** becomes active immediately so you can advance whenever you
  like, while your **Performance** table only logs runs you completed yourself.
- Pressing **↺ Restart** cancels playback at any time (or resets a revealed
  level back to the start pose), and solving a **Revealed** level manually
  upgrades its status to **Completed** and records your best performance.

Replaying previous levels and tracking performance
--------------------------------------------------

Every level and your live progress are saved automatically to browser
``localStorage``. Clicking the **Lvl N · D# ▾** pill in the status bar opens the
**Select Level** dialog listing all 50 curated 16:9 levels (plus any higher
procedural levels you have reached), showing each level's difficulty tier,
classic drill title, token budget, and status badge:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/shot-level-selector.png
      :align: center
      :alt: Select Level dialog opened from the Lvl 11 D1 pill showing Levels 9 through 13 across Difficulty 0 and Difficulty 1, with Level 10 marked Completed with best direction changes and time, and Level 11 marked Current.

Selecting a previously completed level loads the **exact stored arena** without
regenerating it and opens it in its **Completed** state so you can inspect your
finished park. From there, **↺ Restart** resets the car to the start pose to
attempt a better score, while **Next Level →** stays active at all times so you
can jump forward whenever you like without being forced to finish the replay.

Opening **Performance** from the hamburger menu shows your best recorded run on
every completed level—ranked first by **fewest direction changes** and broken on
ties by **shortest completion time**:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/shot-performance-dialog.png
      :align: center
      :alt: Performance dialog showing summary stats and a table of completed levels with best direction changes, tokens remaining, best completion time, and an Open button.

Menu, settings, Dark Night Asphalt theme, and audio
---------------------------------------------------

The top-right hamburger menu provides quick access to **Settings**,
**Performance**, **Help ↗** (linking straight here), **About**, **↺ Restart
level**, and **New environment**:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/shot-hamburger-menu.png
      :align: center
      :alt: Top-right hamburger menu expanded over the parking arena listing Settings, Performance, Help, About, Restart level, and New environment.

Inside **Settings**, you can configure the exact physical dimensions of the
vehicle—**car length**, **car width**, **front and rear wheel offsets**, **wheel
diameter**, and **wheel width**—with a live preview of the resulting wheelbase
and ``1.10×`` parking spot dimensions. Car dimensions are locked while a level
is underway and unlocked before your first move (or after completing the
frontier level); applying custom car dimensions immediately generates a fresh
``16:9`` environment tailored to your updated vehicle.

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/shot-settings-dialog.png
      :align: center
      :alt: Settings dialog displaying editable Car Dimensions in meters with live wheelbase and parking-spot preview, Parking Check Tolerance input, and the Display and Audio section.

Settings also includes:

- **Parking Check Tolerance** (default ``0.05 m``, editable at any time), which
  expands the parking spot's checked length and width by the chosen margin.
- **Display & Audio** preferences:

  - **Arena theme:** switch seamlessly between **Light Architectural** and
    **Dark Night Asphalt** (shown below), which pairs a deep charcoal-asphalt
    grid with luminous cyan bodywork, bright emerald bay markings, and glowing
    pink/lavender trajectories for comfortable night play.
  - **Show swept path trail:** toggles the subtle translucent path ribbon behind
    the car.
  - **Subtle sound effects:** optional synthesized Web Audio cues (soft steering
    ticks, gear-shift clunk, muted obstacle thud, and completion chime) paired
    with gentle mobile haptics—off by default so the game stays silent until
    enabled.

- A password-protected **Record moves** switch used temporarily while
  fine-tuning gameplay.

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/shot-dark-theme.png
      :align: center
      :alt: Parking Skill Level 21 (Difficulty 2) rendered in the Dark Night Asphalt theme with dark slate-blue asphalt grid, luminous light-blue car, raised dark slate obstacles, glowing pink and lavender trajectories clipped at a red X impact marker, and upright dark-pill ICR badge.

Portrait mobile layout and installable PWA
------------------------------------------

On phones and narrow portrait touch screens, the renderer automatically rotates
the canonical ``16:9`` parking lot **90° clockwise** so the entire vertical
screen is used edge to edge—while keeping the **ICR** label upright, hiding
desktop keyboard hints, and placing all four driving controls on a single
thumb-friendly bottom row in exact order: **left arrow**, **upwards triangle**
(Go), **right arrow**, and **back-and-forth arrow** (direction change):

.. container:: shots

   .. image:: /assets/parkingskill/shot-mobile-view.png
      :align: center
      :alt: Parking Skill Level 11 running on a 390x780 portrait mobile viewport with the 16:9 parking lot automatically rotated 90 degrees clockwise to fill the tall screen, upright haloed ICR badge, clipped pink and lavender arcs with red X impact marker, and the single-line four-button touch bar at the bottom.

Parking Skill is also packaged as an **installable Progressive Web App (PWA)**
with a web app manifest, offline service-worker caching, and a custom
**side-view sedan profile icon** centered inside Android's round adaptive icon
safe circle—so adding it to your home screen on a Pixel or other Android/iOS
phone gives you a crisp, unclipped standalone app icon and full-screen offline
play.

Give it a try at `parkingskill.raz.sg <https://parkingskill.raz.sg>`_—work
through the ten classic drills in Difficulty 0, watch how the red ``×`` collision
markers and pink sweep arcs behave around tight pillars, and see how many
difficulty tiers you can conquer without going negative on tokens.
