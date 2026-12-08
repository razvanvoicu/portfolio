Parametric Curves on [0, 1]
===========================

Most school graphs are functions of a single horizontal coordinate: you hand in
``x``, and the formula hands back one height ``y = f(x)``. That works well for
parabolas and sine waves, but it breaks down the moment a shape loops back on
itself, crosses its own path, or draws a simple circle. A circle has two ``y``
values for almost every ``x``, so it cannot be written as ``y = f(x)``.

Parametric curves sidestep the problem by introducing an independent parameter
``t``—think of it as time—and describing both coordinates as functions of ``t``:

.. code-block:: text

   P(t) = (x(t), y(t)),   for t ∈ [0, 1]

As ``t`` walks smoothly from ``0`` to ``1``, the point ``P(t)`` traces out a
path on the canvas. It can turn corners, loop back over itself, pause, speed
up, or close neatly where it began.

Why every curve lives on [0, 1]
-------------------------------

In `Curves Studio <https://curves.raz.sg>`_, every curve—whether a simple line
segment, a 24-loop braid, or a multi-stage morph—is defined on the exact same
normalized domain ``0 ≤ t ≤ 1`` and drawn inside a square coordinate plane
spanning ``[-100, 100]`` on both axes with ``(0, 0)`` at the center.

Fixing the parameter interval to ``[0, 1]`` turns out to be a superpower when
you start combining curves:

- **Concatenation becomes trivial.** To join three curves back to back, you do
  not need to remember whether the first ran from ``0`` to ``2π`` and the second
  from ``-1`` to ``1``. You simply assign time fractions—say ``0.45``,
  ``0.275``, and ``0.275``—and rescale each sub-interval linearly back onto
  ``[0, 1]``.
- **Reversing, slicing, and shifting are one-liners.** Running a curve backward
  is ``P(1 − t)``; taking a sub-arc from ``a`` to ``b`` is
  ``P(a + (b − a) · t)``; sliding the starting seam around a closed loop by
  ``S`` is ``P((t + S) mod 1)``.
- **Morphing works between any two curves.** Because every curve answers to the
  same ``t ∈ [0, 1]``, you can blend a circle into a seven-pointed star or a
  spiral simply by interpolating ``A(t)`` and ``B(t)`` at matching values of
  ``t``.
- **Coloring is automatic.** The renderer paints a symmetric two-color gradient
  that starts at ``Color at t = 0``, reaches ``Color at t = 0.5`` halfway along
  the path, and returns smoothly to the starting color at ``t = 1``—so closed
  loops never show an abrupt color seam.

Cartesian and polar equations
-----------------------------

When you define a curve by equations, you can work in whichever coordinate
system makes the geometry simplest:

- **Cartesian mode** specifies ``x(t)`` and ``y(t)`` directly.
- **Polar mode** specifies a radius ``r(t)`` and an angle ``θ(t)`` in radians,
  which the app converts to canvas coordinates via
  ``x(t) = r(t) · cos(θ(t))`` and ``y(t) = r(t) · sin(θ(t))``.

Three building blocks show both modes at work:

.. container:: shots wide-fig

   .. image:: /assets/curves/basic-primitives.png
      :align: center
      :alt: Three parametric primitives rendered on a dark coordinate grid: a polar circle with t markers at 0, 0.25, 0.5, and 0.75; a Cartesian line segment from P0 to P1; and a three-turn Archimedean spiral.

1. **Circle (Polar).** Setting ``r(t) = R`` and ``θ(t) = (2t + 0.5) · π`` traces
   a full counter-clockwise circle of radius ``R``. The ``+ 0.5π`` offset is a
   deliberate convention used throughout the example workspace: it places
   ``t = 0`` (and ``t = 1``) straight up at 12 o'clock rather than at 3 o'clock,
   so polygons and stars derived from circles automatically stand upright.
   Setting ``R = 1`` gives the unit circle; ``R = 90`` fills the canvas nicely
   with room to spare.
2. **Line segment (Cartesian).** Any straight segment from ``P₀ = (x₀, y₀)`` to
   ``P₁ = (x₁, y₁)`` is just linear interpolation:

   .. code-block:: text

      x(t) = (1 − t) · x₀ + t · x₁
      y(t) = (1 − t) · y₀ + t · y₁

   At ``t = 0`` you are at ``P₀``, at ``t = 0.5`` at the midpoint, and at
   ``t = 1`` at ``P₁``.
3. **Spiral segment (Polar).** Letting both radius and angle grow linearly with
   ``t`` produces an Archimedean spiral: ``r(t) = 12 + 76t`` and
   ``θ(t) = 6πt`` sweeps three full turns outward from radius ``12`` to radius
   ``88``. Changing the coefficient on ``θ`` controls the number of turns, while
   the range of ``r`` controls how tightly the coils pack.

Beyond circles: inscribed radii, waves, and loops
-------------------------------------------------

Even without derived operations, polar equations on ``[0, 1]`` can encode
surprisingly rich geometry. The downloadable example workspace for this chapter
contains three families of equation-defined curves that serve as ingredients for
the polygons, stars, and morphing animations in later articles.

.. container:: shots wide-fig

   .. image:: /assets/curves/equation-curves.png
      :align: center
      :alt: Three equation-defined curves from the workspace: concentric inscribed-radius circles (circle90, circle-polygon5, circle-star5-2, circle-star7-3), the 12-lobed circle-wavy, and the 24-loop braided circle-loopy.

Inscribed polygon and star circles
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

Why does the workspace define plain circles with formulas like
``90 · cos(π / 5)`` or ``(90 · sin(π / 14)) / sin(3π / 14)``? Because in the
next article we will splice pairs of concentric circles to construct exact
regular polygons and stars—and those trigonometric radii are the exact distances
from the center to the edge midpoints or inner star valleys.

Suppose an outer circle has radius ``R = 90`` and holds the ``p`` outer vertices
of a regular ``p``-gon spaced by central angle ``2π / p``:

- **Regular polygon apothem (`circle-polygon5`, `circle-polygon7`).** Dropping a
  perpendicular from the center to the midpoint of a side bisects the central
  angle into ``π / p``, forming a right triangle with hypotenuse ``R``. The
  inscribed circle tangent to all ``p`` sides therefore has radius:

  .. code-block:: text

     r_poly(p) = R · cos(π / p)

  For a pentagon (``p = 5``) this gives ``90 · cos(π / 5) ≈ 72.81``; for a
  heptagon (``p = 7``) it gives ``90 · cos(π / 7) ≈ 81.09``.
- **Regular star inner valleys (`circle-star5-2`, `circle-star7-2`,
  `circle-star7-3`).** A regular star polygon ``{p / q}`` connects every
  ``q``-th vertex around a ``p``-gon. Consider the triangle formed by the center
  ``O``, an outer vertex ``A`` at radius ``R``, and the adjacent inner valley
  ``B`` at radius ``r`` along the ray halfway between neighboring outer vertices
  (angle ``π / p`` from ``OA``). The star edge from ``A`` spans ``q`` steps
  around the circle, so its chord subtends ``2qπ / p`` at the center and meets
  ``OA`` at interior angle ``π / 2 − qπ / p``. The remaining angle at ``B`` is
  ``π / 2 + (q − 1)π / p``. Applying the law of sines to triangle ``OAB`` yields:

  .. code-block:: text

     r / sin(π / 2 − qπ / p) = R / sin(π / 2 + (q − 1)π / p)
     r = R · cos(qπ / p) / cos((q − 1)π / p)

  Plugging in the three workspace stars recovers their exact formulas:

  - ``circle-star5-2`` (pentagram ``{5/2}``):
    ``r = (90 · cos(2π / 5)) / cos(π / 5) ≈ 34.38``.
  - ``circle-star7-2`` (obtuse heptagram ``{7/2}``):
    ``r = (90 · cos(2π / 7)) / cos(π / 7) ≈ 62.28``.
  - ``circle-star7-3`` (acute heptagram ``{7/3}``):
    ``r = (90 · cos(3π / 7)) / cos(2π / 7)``, which simplifies via
    ``cos(α) = sin(π / 2 − α)`` directly to
    ``(90 · sin(π / 14)) / sin(3π / 14) ≈ 32.16``.

Modulating the radius: ``circle-wavy``
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

Once ``θ(t) = (2t + 0.5) · π`` carries us cleanly around one full turn, adding a
harmonic oscillation to ``r(t)`` turns the circle into a smooth rosette:

.. code-block:: text

   r(t) = 80 · (1 + 0.15 · sin(24πt))
   θ(t) = (2t + 0.5) · π

Because ``24πt`` completes ``12`` full periods as ``t`` goes from ``0`` to
``1``, the radius breathes gently between ``68`` and ``92`` twelve times per
revolution, closing smoothly with zero kink at ``t = 0`` and ``t = 1``.

Folding angle back on itself: ``circle-loopy``
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

Radial ripples can never self-intersect as long as ``θ(t)`` increases
monotonically. To make a curve cross over itself and tie actual loops around the
perimeter, ``θ(t)`` has to briefly move *backward* while ``r(t)`` is swinging
between its inner and outer extremes. That is exactly how ``circle-loopy``
works:

.. code-block:: text

   r(t) = 80 · (1 + 0.2 · sin(48πt))
   θ(t) = (2 · (floor(48t) / 48) + 0.04 · (48t − floor(48t)) + 0.5) · π
          + 0.1 · sin(96πt)

At first glance the angle formula looks intimidating, so it helps to read its
three terms separately:

1. **The staircase (`2 · floor(48t) / 48 · π`).** This divides the full circle
   into ``48`` discrete angular stations. Within each station ``k``,
   ``floor(48t)`` stays constant, anchoring the curve near angle
   ``(2k / 48 + 0.5)π``.
2. **The gentle forward creep (`0.04 · (48t − floor(48t)) · π`).** Inside a
   single station, the fractional part ``48t − floor(48t)`` runs from ``0`` to
   ``1``, advancing the angle by just ``0.04π``—almost matching the
   ``2π / 48 ≈ 0.0417π`` spacing between adjacent stations so the handoff from
   one station to the next is nearly seamless.
3. **The back-and-forth swing (`+ 0.1 · sin(96πt)`).** Notice the frequency
   ratio: ``r(t)`` oscillates at ``48πt`` (24 radial cycles around the ring),
   while the angular wobble runs at ``96πt`` (48 cycles—exactly twice as fast!).
   Just as a Lissajous figure-eight arises from a ``1 : 2`` frequency ratio
   between two axes, pairing one radial swing with two angular swings bends
   every lobe into a crisp figure-eight loop as the staircase carries it around
   the circle.

Watch the white dot below trace ``circle-loopy`` as ``t`` advances from ``0`` to
``1``—you can see it dart forward, curl back through each crossing, and step
steadily around all 24 loops:

.. raw:: html

   <figure class="curve-demo">
     <div class="curve-demo-frame">
       <canvas data-curve-demo="trace-loopy" aria-label="Animated tracer moving around circle-loopy as t advances from 0 to 1"></canvas>
       <button class="curve-demo-toggle" type="button" aria-pressed="false">Pause</button>
     </div>
     <figcaption>Tracing <code>circle-loopy</code> as <em>t</em> runs from 0 to 1 (click canvas or button to pause).</figcaption>
   </figure>

Everything we need for the rest of the chapter rests on this single abstraction:
a curve is a function from ``[0, 1]`` into the plane. In the next article we
will see how nine simple operations turn basic circles and arcs into polygons,
stars, rosettes, and compound paths.
