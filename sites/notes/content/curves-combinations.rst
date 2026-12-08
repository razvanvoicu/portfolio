Combining and Transforming Curves
=================================

Writing every shape from scratch as a single formula quickly becomes tedious.
Try writing one closed-form polar equation for a five-pointed star, a six-petal
rosette, or a rounded pointer—you will end up fighting piecewise trigonometry
before you even begin.

Instead, `Curves Studio <https://curves.raz.sg>`_ treats curves as composable
values. Because every curve maps ``t ∈ [0, 1]`` to a point ``(x(t), y(t))``, you
can start with a handful of simple equations and transform or combine them into
complex geometry. This article covers all nine non-morphing operations built
into the app.

Rigid and affine transforms
---------------------------

The first three derived curve types move, turn, or stretch an existing curve
``C(t) = (x(t), y(t))`` without changing its parameter ``t``:

- **Translation (`translate`).** Adds a constant offset ``(ΔX, ΔY)`` to every
  point: ``(x(t) + ΔX, y(t) + ΔY)``. Useful for positioning components before
  concatenating them, or shifting a motif away from the origin before rotating
  it.
- **Rotation (`rotate`).** Rotates every point counter-clockwise around the
  origin ``(0, 0)`` by angle ``α`` (in radians):

  .. code-block:: text

     x'(t) = x(t) · cos(α) − y(t) · sin(α)
     y'(t) = x(t) · sin(α) + y(t) · cos(α)

  Because ``α`` accepts any formula expression, you can write ``Math.PI / 5``
  for an exact 36° turn without approximating decimals.
- **Scaling (`scale`).** Multiplies coordinates by a factor ``k`` along
  ``Both`` axes (uniform zoom), ``X`` only, or ``Y`` only. Scaling a circle
  uniformly changes its size (the workspace creates ``pentagon-small`` by
  scaling ``polygon5-pentagon`` by ``0.5``); scaling along a single axis turns
  a circle into an ellipse, or stretches a star into a diamond.

Reparameterizing without changing shape: Reverse and Shift
----------------------------------------------------------

Two operations leave the drawn pixels completely unchanged in position, yet
fundamentally alter *how* ``t`` walks along the curve:

- **Reverse (`reverse`).** Evaluates ``C(1 − t)``. Visually, a static curve
  looks identical (even its symmetric color gradient looks the same), but the
  traversal direction flips from counter-clockwise to clockwise. That matters
  enormously when concatenating two paths head-to-tail or morphing two shapes
  that were originally drawn in opposite directions—without reversing one of
  them, a morph collapses through the origin and turns itself inside out.
- **Shift (`shift`).** Moves the starting point ``t = 0`` forward by ``S``
  along the curve, wrapping modulo ``1``:

  .. code-block:: text

     C_shift(t) = C((t + S) mod 1)

  On a closed loop, Shift slides the color-gradient seam around the perimeter
  and lets you align corresponding corners of two shapes before morphing them.
  On an open curve, Shift introduces a jump where ``t + S`` wraps past ``1``,
  which the renderer handles cleanly as two separate continuous pieces rather
  than drawing a stray chord across the canvas.

.. container:: shots wide-fig

   .. image:: /assets/curves/affine-ops.png
      :align: center
      :alt: Four panels illustrating Translation, Rotation by pi/5, X-axis Scaling turning a circle into an ellipse, and Shift moving the t=0 color seam around a pentagon.

Cutting and stitching: Slice, Concatenation, and Iteration
----------------------------------------------------------

Once curves share the ``[0, 1]`` domain, cutting them apart and gluing them
together becomes pure arithmetic on ``t``.

.. container:: shots wide-fig

   .. image:: /assets/curves/slice-concat-iterate.png
      :align: center
      :alt: Three panels illustrating Slice of a circle from t=0.10 to 0.65, Concatenation of three curves forming a closed pointer shape, and Iterated concatenation of six rotated petals.

- **Slice (`slice`).** Extracts the portion of a curve between ``from`` and
  ``to`` (where ``0 ≤ from < to ≤ 1``) and stretches that sub-interval back onto
  ``[0, 1]``:

  .. code-block:: text

     C_slice(t) = C(from + t · (to − from))

  Notice in the left panel above that the color gradient now spans only the
  extracted arc—because from the outside, the slice is a full-fledged
  ``[0, 1]`` curve of its own.
- **Concatenation (`concat`).** Chains ``N ≥ 2`` curves ``C₁, C₂, …, Cₙ`` in
  sequence, allocating a time fraction ``fᵢ`` to each curve such that
  ``f₁ + f₂ + … + fₙ = 1`` (the app automatically computes the final fraction
  ``fₙ = 1 − (f₁ + … + fₙ₋₁)``). When ``t`` falls inside slot ``i`` of width
  ``fᵢ``, it is rescaled linearly to ``[0, 1]`` and passed to ``Cᵢ``. In the
  middle panel above, a semicircle (``f₁ = 0.45``) and two straight segments
  (``f₂ = 0.275``, ``f₃ = 0.275``) join seamlessly into a closed pin shape. The
  pieces do not even have to meet end-to-end: if one ends somewhere different
  from where the next begins, the renderer lifts the pen cleanly between pieces.
- **Iterated concatenation (`iterate`).** Repeats a single base curve ``N``
  times, giving each copy an equal ``1 / N`` slice of ``t``. Starting from the
  original curve as copy ``0``, each successive copy applies a rotation by
  ``α`` around the origin followed by a translation ``(ΔX, ΔY)``. In the right
  panel above, a single polar petal ``r = 82 sin(πt), θ = 0.5πt`` iterated
  ``N = 6`` times with ``α = π / 3`` and ``ΔX = ΔY = 0`` blooms into a complete
  six-petal flower in one step.

Splicing: alternating two curves to build polygons and stars
------------------------------------------------------------

The most versatile combination in Curves Studio is **Splicing (`splice`)**.
Given two curves ``A`` and ``B``, an **even** count ``N ≥ 2``, trim margins
``dropStart`` and ``dropEnd``, and a join width ``ε``, splicing divides
``[0, 1]`` into ``N`` equal slots of width ``h = 1 / N``:

- Even-numbered slots (``k = 0, 2, 4, …``) draw a segment from curve ``A``.
- Odd-numbered slots (``k = 1, 3, 5, …``) draw a segment from curve ``B``.
- Within each slot ``[kh, (k+1)h]``, you can trim ``dropStart`` off the
  beginning and ``dropEnd`` off the end (requiring ``dropStart + dropEnd ≤ h``).
- Between consecutive slots, a straight **linear bridge** of width ``ε`` (where
  ``0 ≤ ε ≤ h``) connects the exit point of slot ``k`` directly to the entry
  point of slot ``k + 1``, wrapping around from the last slot back to slot
  ``0``.

At moderate trim values, splicing braids arcs of two curves together with
beveled straight connectors. Something magical happens, however, when you set
``dropStart + dropEnd = 1 / N``: every curved arc shrinks down to a **single
point** sampled from ``A`` or ``B``, and the entire shape consists purely of the
straight linear bridges joining those alternating sample points!

That single insight builds every regular polygon and star in the example
workspace out of nothing more than concentric circles:

.. container:: shots wide-fig

   .. image:: /assets/curves/splicing-gallery.png
      :align: center
      :alt: Six spliced polygons and stars from the workspace: square, hexagon-side, polygon5-pentagon, star4-90, star5-2-pentagram, and star7-3.

Even-sided regular polygons
~~~~~~~~~~~~~~~~~~~~~~~~~~~

To draw an even-sided regular polygon with ``2m`` sides—such as a square
(``N = 4``), hexagon (``N = 6``), octagon (``N = 8``), or decagon
(``N = 10``)—you splice ``circle90`` with **itself**:

- **Corner at the top (`hexagon-corner`, `polygon8-octagon-corner`,
  `polygon10-corner`).** Set ``dropStart = 1 / N`` and ``dropEnd = 0``. The
  sample points land at ``t = 0, 1/N, 2/N, …``, putting a sharp vertex directly
  at 12 o'clock.
- **Flat side at the top (`square`, `hexagon-side`, `polygon8-octagon-side`).**
  Split the trim evenly: ``dropStart = dropEnd = 1 / (2N)`` (for example,
  ``0.125`` each on a square, or ``0.08333`` each on a hexagon). Now every
  sample point sits at the *midpoint* of its slot, rotating the entire polygon
  by half a side so a horizontal edge rests squarely on top.

Odd-sided regular polygons
~~~~~~~~~~~~~~~~~~~~~~~~~~

Because splicing alternates between two curves, ``N`` must always be even—so you
cannot splice a circle with itself using ``N = 5`` or ``N = 7``. The trick in
the workspace is to double the slot count to ``N = 2p`` and splice ``circle90``
with the inscribed apothem circle ``r = 90 · cos(π / p)`` from the previous
article:

- ``polygon3-equilateral``: ``N = 6``, ``circle90`` spliced with ``circle45``
  (since ``90 · cos(π / 3) = 45``).
- ``polygon5-pentagon``: ``N = 10``, ``circle90`` spliced with
  ``circle-polygon5``.
- ``polygon7``: ``N = 14``, ``circle90`` spliced with ``circle-polygon7``.

Even slots pick the ``p`` outer vertices on ``circle90``; odd slots pick the
exact midpoints of the polygon's ``p`` sides on the inscribed circle. The linear
bridges connect each vertex to the midpoint and onward to the next vertex in a
perfectly straight line!

Regular star polygons
~~~~~~~~~~~~~~~~~~~~~

Keep the exact same ``N = 2p`` splice and swap the inscribed polygon circle for
an inner star circle, and the collinear midpoints pull inward to form razor-sharp
star valleys:

- ``star4-90``: ``N = 8``, ``circle90`` spliced with ``circle45``—a four-pointed
  compass star.
- ``star5-2-pentagram``: ``N = 10``, ``circle90`` spliced with
  ``circle-star5-2``—a classic five-pointed star whose opposite edges are
  collinear.
- ``star7-2`` and ``star7-3``: ``N = 14``, ``circle90`` spliced with
  ``circle-star7-2`` (broad 7-pointed star) or ``circle-star7-3`` (needle-sharp
  7-pointed star).

Notice one practical detail about ``ε`` when ``dropStart + dropEnd = 1 / N``:
the geometric path is identical whether ``ε`` is tiny (``0.0001``) or fills the
entire slot (``1 / N``), because the curved segments have collapsed to single
points. Choosing ``ε = 1 / N`` (as in ``star4-90`` with ``ε = 0.125`` or
``polygon5-pentagon`` with ``ε = 0.1``), however, distributes the parameter
``t`` *uniformly along the straight edges* instead of bunching almost all of
``t`` at the corners. That even parameterization pays off immediately when we
start morphing shapes in the next article.
