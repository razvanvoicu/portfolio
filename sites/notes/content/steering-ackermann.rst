Ackermann Steering
==================

On an open highway, steering a car feels almost trivially linear: turn the wheel
a little to the left, and the car drifts gently to the left. Because highway
curves have radii measured in hundreds of meters, all four wheels follow nearly
identical paths, and the few centimeters separating the front and rear tracks
barely register.

Pull into a cramped multi-storey parking garage, however, and that intuition
breaks down immediately. Suddenly the back of the car refuses to follow the
front, the side mirror clears a concrete column while the rear door scrapes it,
and backing out with the wheel turned swings the nose sideways into a wall that
was safely beside you a second ago.

What looks like black magic to a beginner is simply **Ackermann steering
geometry**—and once you see the circles underneath the motion, every tight-space
maneuver stops being guesswork.

Four wheels, one center of rotation
-----------------------------------

When a four-wheeled car rolls around a bend without skidding its tires sideways,
every wheel must travel perpendicular to its own axle. Since the two rear wheels
do not steer, they share a single fixed axle line extending outward to the left
and right of the car.

For all four wheels to roll smoothly together, the perpendicular axes of the two
*front* wheels must meet the rear-axle line at the exact same point—the
**Instantaneous Center of Rotation (ICR)**:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/diagram-ackermann-icr.png
      :align: center
      :alt: Top-down Ackermann steering diagram showing all four dotted red wheel axes meeting at the ICR on the rear-axle line, the inner front wheel angled more sharply than the outer front wheel, four dotted purple concentric wheel paths, and pink inner and outer clearance arcs defining a 2.72 m swept width for a 1.85 m wide car.

That single geometric requirement has an immediate consequence: **when turning,
the front wheels are not parallel.** Because the inner front wheel sits closer
to the ICR than the outer front wheel, it must turn at a sharper angle. For a
car with wheelbase ``L``, track width ``T``, and rear-axle center turning radius
``R = L / tan(δ)``:

.. code-block:: text

   tan(δ_inner) = L / (R − T / 2)
   tan(δ_outer) = L / (R + T / 2)

In the diagram above—a typical ``4.50 m × 1.85 m`` sedan with a ``2.70 m``
wheelbase at a ``28°`` center steering angle—the outer front wheel turns
``24.7°`` while the inner front wheel turns ``32.3°``. Every wheel, and every
corner of the bodywork, then rides on its own concentric circle centered at the
ICR.

Notice the pink shaded band in the diagram. Even though the car is only
``1.85 m`` wide when driving straight, while turning at ``28°`` its innermost
point (on the inner flank right beside the rear axle, ``r_min = 4.15 m``) and
its outermost point (the outer front bumper corner, ``r_max = 6.87 m``) carve a
swept corridor **2.72 meters wide**—almost a full meter wider than the car
itself. At full lock (``36°``), the swept band swells wider still.

Why tight spaces feel counterintuitive
--------------------------------------

Static driving-school sketches rarely convey how aggressively those concentric
circles diverge at full steering lock. Two effects catch almost every beginner
off guard—one moving forward, and an even trickier one moving backward:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/diagram-offtracking-tight.png
      :align: center
      :alt: Two-panel top-down comparison. Panel A shows a forward right turn around a corner wall where the front clears the obstacle while the inner rear flank cuts inward and clips the corner. Panel B shows a reverse right turn beside a wall where backing the rear to the right swings the outer front bumper sharply left into the adjacent pillar.

1. **Forward inner rear cut-in (off-tracking).** In Panel A, the driver turns
   tightly around a corner wall. From the driver's seat, the hood and front
   wheels swing cleanly past the gray corner—yet the inner rear wheel and the
   inner flank alongside the rear axle sit on the smallest circle ``r_min`` and
   cut straight across the corner. To clear a sharp turn moving forward, you
   must either start wider or delay steering until the rear axle has nearly
   drawn level with the corner.
2. **Reverse outer front swing-out.** Panel B shows the classic multi-storey
   car-park scrape—and the single most counterintuitive maneuver in everyday
   driving. The car sits parallel to a pillar on its left with comfortable side
   clearance. The driver shifts into Reverse, turns the steering wheel to the
   right, and starts backing away. Because the rear of the car moves down and
   to the right around the ICR, the entire rigid body rotates counter-clockwise:
   **the outer front corner swings sharply to the left**, slicing straight into
   the pillar you were trying to leave behind.
3. **Protruding angled tires.** There is one more detail beginners rarely think
   about: a front wheel sits close to the edge of the fender. When you turn the
   wheel sharply around its steering pivot, its leading and trailing edges swing
   *outside* the rectangular silhouette of the car body—meaning an angled front
   tire can strike a curb or low wall even when the bodywork itself would clear.

Why backing in fits tighter parking spots
-----------------------------------------

Ask experienced drivers why they almost always reverse into tight perpendicular
or garage spots, and many will mention better visibility when leaving. That is
true—but there is a much deeper **purely geometric** reason: **backing in lets a
car fit into spaces that are physically unreachable nose-first in a single
sweep.**

The difference comes down to where the steerable wheels sit relative to the
narrowest part of the environment:

.. container:: shots wide-fig

   .. image:: /assets/parkingskill/diagram-forward-vs-reverse-parking.png
      :align: center
      :alt: Side-by-side simulation of the exact same tight perpendicular parking bay and narrow 5.1 m aisle. Panel A shows driving forward nose-in at full lock hitting the far adjacent vehicle crooked before straightening. Panel B shows backing in at full lock placing the ICR near the bay corner so the rear enters first while the front sweeps freely in the open aisle, completing the park in one smooth arc.

Both panels above use the exact same ``4.50 m`` car, the exact same ``2.04 m``
wide bay flanked by parked obstacles, and the exact same narrow ``5.1 m`` aisle:

- **Nose-in (Panel A).** When you drive forward into the bay, the *steerable*
  front wheels enter the narrow gap first, while the *unsteerable* rear axle
  remains out in the aisle. As you turn sharply to align with the bay, the rear
  cuts inward toward the near flanking vehicle while the outer front bumper
  sweeps across the far side of the bay. Because the aisle is too narrow to
  swing wide beforehand, the ICR is trapped inside the bay wall and the car
  wedges crooked against the opposite corner before it can finish turning. You
  are forced to stop, reverse, realign, and try again.
- **Backing in (Panel B).** Reversing flips the roles of the two ends. Now the
  *fixed rear pivot* enters the tight bay first, while the *steerable front
  wheels* stay out in the open aisle where there is plenty of lateral room. By
  placing the ICR right beside the near bay corner, the inner rear flank hugs
  that corner on a tiny radius ``r_min``, the wide-swinging front end sweeps
  harmlessly across the open aisle, and the car straightens neatly into the
  green bay in **one continuous arc**.

The exact same principle applies to **parallel parking**: backing into a tight
curbside gap puts the fixed rear axle near the curb first and uses the open
traffic lane outside to swing the front end smoothly into line. Attempting to
pull nose-first into a gap only slightly longer than the car leaves the rear
sticking out into the lane with nowhere left ahead to pull forward and
straighten it.

Understanding this geometry on paper is a useful first step—but building real
spatial intuition takes watching the ICR, the four wheel circles, and the inner
and outer car sweeps respond live as you steer and inch forward or backward.
That is what led to the next question: how do you automatically generate tight,
guaranteed-solvable challenges to practice on?
