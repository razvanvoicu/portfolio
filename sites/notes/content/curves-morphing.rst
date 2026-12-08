Morphing Between Curves
=======================

Once every curve—whether an analytical polar formula, a spliced star, or a
concatenated rosette—is simply a function ``P(t)`` on ``t ∈ [0, 1]``, morphing
one shape into another needs no mesh matching or geometry-specific special
cases. Given two curves ``A(t)`` and ``B(t)``, you pick a blending weight
``w(t) ∈ [0, 1]`` and linearly interpolate their coordinates at every ``t``:

.. code-block:: text

   M(t) = (1 − w(t)) · A(t) + w(t) · B(t)

When ``w(t) = 0``, the point lies on ``A``; when ``w(t) = 1``, it lies on ``B``;
for values in between, it travels along the straight line connecting ``A(t)`` to
``B(t)``.

What makes morphing visually rich is **how ``w(t)`` varies across ``t``**.
`Curves Studio <https://curves.raz.sg>`_ provides three distinct morphing
operations—**Simple morph**, **Successive morph**, and **Sweep morph**—each
defined by a different weighting profile ``w(t)``.

.. container:: shots wide-fig

   .. image:: /assets/curves/morph-types-static.png
      :align: center
      :alt: A 3 by 3 grid comparing three snapshots each of Simple Morph (circle90 to star4-90), Successive Morph (moving window wrapping around t=1), and Sweep Morph (curtain advancing across circle-loopy to circle-wavy).

1. Simple morph: one global blend
---------------------------------

In a **Simple morph (`morph`)**, the weight is a single constant
``w(t) = m ∈ [0, 1]`` across the entire curve, with an optional parameter shift
``s`` applied to the second curve:

.. code-block:: text

   M(t) = (1 − m) · A(t) + m · B((t + s) mod 1)

Every part of ``A`` transforms toward ``B`` in lockstep. At ``m = 0.25`` a
circle begins pulling inward at four points to hint at a star; at ``m = 0.50``
it is a rounded diamond; by ``m = 0.85`` the sharp star tips have nearly locked
into place.

The optional **Shift (`s`)** parameter is small but vital. Imagine morphing a
square into a star whose ``t = 0`` corner starts 90° out of phase: without a
shift, every point has to fly sideways across the canvas to reach its target,
causing the intermediate shape to twist and pinch. Adjusting ``s`` aligns the
parameterization of ``B`` with ``A`` so each point takes the shortest, cleanest
path.

.. raw:: html

   <figure class="curve-demo">
     <div class="curve-demo-frame">
       <canvas data-curve-demo="demo-simple-morph" aria-label="Animated Simple Morph oscillating smoothly between circle90 and star4-90"></canvas>
       <button class="curve-demo-toggle" type="button" aria-pressed="false">Pause</button>
     </div>
     <figcaption>Simple morph between <code>circle90</code> and <code>star4-90</code>, oscillating smoothly across <em>m</em> ∈ [0, 1].</figcaption>
   </figure>

2. Successive morph: a localized travelling window
--------------------------------------------------

Transforming the whole outline at once is clean, but watching one shape *flow*
into another locally feels far more organic. A **Successive morph
(`successiveMorph`)** restricts the morph to an active window ``[s₁, s₂]`` on
the cyclic circle ``[0, 1)``, softened at both ends by a linear ramp of width
``ε``:

- Outside the cyclic arc from ``s₁`` to ``s₂``, ``w(t) = 0`` (pure curve ``A``).
- Inside the arc, ``w(t)`` ramps linearly from ``0`` to ``1`` over the first
  ``ε`` after ``s₁``, stays at ``1`` (pure curve ``B``) across the middle of the
  window, and ramps linearly back down to ``0`` over the final ``ε`` before
  ``s₂``.

In code, working modulo ``1`` keeps the math remarkably compact:

.. code-block:: text

   dist = (s₂ − s₁) mod 1
   off  = (t  − s₁) mod 1
   if off ≥ dist:
       w(t) = 0
   else:
       w(t) = min(1, off / ε, (dist − off) / ε)

Because both ``dist`` and ``off`` wrap modulo ``1``, there is nothing special
about a window that crosses the ``t = 1 → 0`` boundary! Look at the middle row
of the static figure above: in the third snapshot (``s₁ = 0.75, s₂ = 0.25``), the
circular arc sits cleanly across the top of the star, spanning ``t ∈ [0.75, 1]``
and ``[0, 0.25]`` with no seam whatsoever.

When ``s₁`` and ``s₂`` both glide around the loop at slightly different speeds,
the morphed patch stretches, shrinks, and chases itself around the outline like
a living wave:

.. raw:: html

   <figure class="curve-demo">
     <div class="curve-demo-frame">
       <canvas data-curve-demo="demo-successive-morph" aria-label="Animated Successive Morph with a circular wave gliding around a four-pointed star"></canvas>
       <button class="curve-demo-toggle" type="button" aria-pressed="false">Pause</button>
     </div>
     <figcaption>Successive morph between <code>star4-90</code> and <code>circle90</code>: a circular window glides and breathes around the star.</figcaption>
   </figure>

3. Sweep morph: a one-way curtain
---------------------------------

Sometimes you do not want a moving patch that leaves ``A`` behind it—you want
curve ``B`` to *replace* curve ``A`` progressively from start to finish, like a
curtain sweeping across the drawing. That is **Sweep morph (`sweepMorph`)**.

A single progress parameter ``p ∈ [0, 1]`` drives a transition band of width
``ε`` from ``t = 0`` to ``t = 1``:

.. code-block:: text

   w_raw(t) = clamp((p · (1 + ε) − t) / ε, 0, 1)
   w(t)     = 1 − w_raw(t)   if swapped, else w_raw(t)

Notice the ``p · (1 + ε)`` scaling factor—it is a neat boundary trick:

- At ``p = 0``, the transition band sits at ``[-ε, 0]``, so ``w_raw(t) = 0``
  everywhere on ``[0, 1]`` (100% curve ``A``).
- As ``p`` increases, the leading edge advances at ``t = p · (1 + ε)`` and the
  trailing edge follows ``ε`` behind it. Everything behind the band has finished
  becoming ``B``; everything ahead of the band is still ``A``.
- At ``p = 1``, the trailing edge reaches ``t = 1``, so ``w_raw(t) = 1``
  everywhere on ``[0, 1]`` (100% curve ``B``).

When a sweep animation reaches ``p = 1``, toggling the **Swapped** flag reverses
``w`` into ``1 − w`` and resets ``p`` to ``0``. On the next pass, curve ``A``
sweeps back in from ``t = 0`` to overwrite ``B``, turning a one-way wipe into an
endless seamless cycle.

Closing the gap on mismatched closed loops
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

There is one subtle edge case in Sweep morph. Suppose both ``A`` and ``B`` are
closed loops (``A(0) = A(1)`` and ``B(0) = B(1)``), but their starting points do
not coincide (``A(0) ≠ B(0)``). Mid-sweep, at ``p = 0.5``, the start of the curve
has already become ``B(0)`` while the end is still at ``A(1) = A(0)``. Because
``B(0) ≠ A(0)``, the loop temporarily springs open!

Curves Studio detects this automatically whenever both inputs are closed curves
with ``p ∈ (0, 1)``: it compresses the main sweep onto ``t ∈ [0, 0.999]`` and
uses the final ``0.001`` sliver of the parameter to draw a crisp closing segment
from ``M(1)`` back to ``M(0)``. When the two curves already share a starting
point—as ``circle-loopy`` and ``circle-wavy`` do at ``(0, 80)``—no closure is
needed and the braided loops simply unravel into smooth waves and re-braid right
around the ring:

.. raw:: html

   <figure class="curve-demo">
     <div class="curve-demo-frame">
       <canvas data-curve-demo="saver-loopy-morph" aria-label="Animated Sweep Morph between circle-loopy and circle-wavy"></canvas>
       <button class="curve-demo-toggle" type="button" aria-pressed="false">Pause</button>
     </div>
     <figcaption>Sweep morph (<code>loopy-morph</code>): the frontier sweeps around the ring, unraveling <code>circle-loopy</code> into <code>circle-wavy</code> and weaving it back again.</figcaption>
   </figure>

Each morph type has its own personality: Simple morph is sculptural and
symmetric, Successive morph feels restless and organic, and Sweep morph tells a
clear directional story. Next, we will look at how Curves Studio animates these
parameters—and explore a gallery of live morphing screensavers built with them.
