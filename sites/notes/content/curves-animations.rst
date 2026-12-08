Bringing Curves to Life
=======================

A static parametric curve is already a pleasant object to look at, but the real
magic starts when its parameters move with time. Because every curve in
`Curves Studio <https://curves.raz.sg>`_ is evaluated live on every animation
frame, animating a curve is not a matter of pre-rendering keyframes—it simply
advances a few numbers and redraws the math.

Even better, animations compose independently. You can spin a curve slowly,
stream its color gradient briskly along its perimeter, and morph its silhouette
at a completely different tempo—all at once. Because the three periods rarely
share a small common multiple, the result feels hypnotic and never seems to
repeat on a rigid loop.

The five animation tracks
-------------------------

Curves Studio offers two universal tracks available on every curve, plus one
morph-specific track matching whichever morph type the curve uses:

1. **Shift animation.** Advances a phase ``φ ∈ [0, 1)`` linearly over
   ``duration`` seconds and shifts the parameter origin ``t = 0`` around the
   curve by ``φ``. Because the curve itself does not move, the visual effect is
   a luminous ribbon of color chasing itself endlessly around the outline.

   .. raw:: html

      <figure class="curve-demo">
        <div class="curve-demo-frame">
          <canvas data-curve-demo="demo-shift-only" aria-label="Animated color-shift ribbon flowing along a five-pointed star"></canvas>
          <button class="curve-demo-toggle" type="button" aria-pressed="false">Pause</button>
        </div>
        <figcaption>Pure Shift animation on <code>star5-2-pentagram</code>: geometry stays fixed while the symmetric two-color gradient streams continuously around the path.</figcaption>
      </figure>

2. **Rotation animation.** Spins the rendered curve around the canvas origin at
   a constant angular speed (in turns per second, positive or negative). Even a
   gentle drift—such as ``0.007`` to ``0.02`` turns per second, taking one to
   two minutes per full revolution—keeps a symmetric shape from ever feeling
   frozen.
3. **Simple morph animation.** Rather than bouncing linearly like a triangle
   wave, the morph factor ``m`` follows a smooth cosine ease between ``min`` and
   ``max`` over ``duration`` seconds:

   .. code-block:: text

      m(φ) = min + (max − min) · (1 − cos(2πφ)) / 2

   That cosine curve slows gently into ``min`` and ``max`` so your eye gets a
   moment to register both pure shapes before the transition pulls them apart
   again.
4. **Successive morph animation.** Two window boundaries ``s₁`` and ``s₂``
   travel around the ``[0, 1)`` loop at different periods (``speed1`` and
   ``speed2``). Because one boundary moves faster than the other, the gap
   ``d = (s₂ − s₁) mod 1`` continuously expands or contracts. Whenever ``d``
   reaches a configurable ``trigger`` margin near ``0`` or ``1 − trigger``, the
   two boundaries **swap speeds**, reversing whether the morphed patch is
   growing or shrinking. At the same time, the ramp softness ``ε`` oscillates
   sinusoidally around ``midpoint ± amplitude`` over its own ``period``—so the
   edges of the travelling wave sharpen and soften organically as it glides.
5. **Sweep morph animation.** Advances the sweep frontier ``p`` linearly from
   ``0`` to ``1`` over ``duration`` seconds. Each time ``p`` crosses ``1``, it
   wraps back to ``0`` and flips the ``swapped`` flag, so the curtain sweeps
   cleanly from ``A`` to ``B``, then immediately sweeps back from ``B`` to ``A``
   in the same direction around the loop.

From Curves Studio to Screensavers
----------------------------------

All six morphing animations below come directly from
`Screensavers <https://screensavers.raz.sg>`_, exported straight out of Curves
Studio. On the screensaver site they float freely across the full viewport; here
each one is pinned inside a compact static square frame so you can watch the
geometry without losing your place in the text. Click any canvas (or its corner
button) to pause or resume it.

Sweep morph screensavers
~~~~~~~~~~~~~~~~~~~~~~~~

.. raw:: html

   <div class="curve-demo-grid">
     <figure class="curve-demo">
       <div class="curve-demo-frame">
         <canvas data-curve-demo="saver-loopy-morph" aria-label="Loopy Morph screensaver animation"></canvas>
         <button class="curve-demo-toggle" type="button" aria-pressed="false">Pause</button>
       </div>
       <figcaption><strong>Loopy Morph</strong> — Sweep morph between <code>circle-loopy</code> and <code>circle-wavy</code> (<code>ε ≈ 0.071</code>, 5.95 s sweep, 4.94 s shift).</figcaption>
     </figure>
     <figure class="curve-demo">
       <div class="curve-demo-frame">
         <canvas data-curve-demo="saver-wavy-heptagon-sweep" aria-label="Wavy Heptagon Sweep screensaver animation"></canvas>
         <button class="curve-demo-toggle" type="button" aria-pressed="false">Pause</button>
       </div>
       <figcaption><strong>Wavy Heptagon Sweep</strong> — Sweep morph between acute 7-pointed star <code>star7-3</code> and <code>circle-wavy</code> with automatic closed-loop closure (<code>ε ≈ 0.248</code>, brisk 0.95 s color shift).</figcaption>
     </figure>
   </div>

Compare the two sweep morphs side by side. In **Loopy Morph**, both endpoints
start at ``(0, 80)``, so the sweep frontier unravels the 24 braided loops into
12 gentle waves and weaves them back with zero seam. In **Wavy Heptagon
Sweep**, the sharp star apex sits at ``(0, 90)`` while the wavy circle begins at
``(0, 80)``—and the wider transition band (``ε ≈ 0.25``) creates a softer,
slower ripple where star spikes melt into rounded lobes while the closing
segment keeps the outline intact.

Successive morph screensavers
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

.. raw:: html

   <div class="curve-demo-grid">
     <figure class="curve-demo">
       <div class="curve-demo-frame">
         <canvas data-curve-demo="saver-pentagon-wavy" aria-label="Pentagon Wavy screensaver animation"></canvas>
         <button class="curve-demo-toggle" type="button" aria-pressed="false">Pause</button>
       </div>
       <figcaption><strong>Pentagon Wavy</strong> — Successive morph between <code>pentagon-small</code> and <code>circle-wavy</code>: crisp red-to-yellow edges bloom outward into waves.</figcaption>
     </figure>
     <figure class="curve-demo">
       <div class="curve-demo-frame">
         <canvas data-curve-demo="saver-sineflower" aria-label="Sineflower screensaver animation"></canvas>
         <button class="curve-demo-toggle" type="button" aria-pressed="false">Pause</button>
       </div>
       <figcaption><strong>Sineflower</strong> — Successive morph between a 10-petal polar sine flower <code>r = 50(1 + 0.4 sin(20πt))</code> and a circle of radius 80, with wide soft ramps (<code>ε ≈ 0.29 ± 0.08</code>).</figcaption>
     </figure>
     <figure class="curve-demo">
       <div class="curve-demo-frame">
         <canvas data-curve-demo="saver-pentagram" aria-label="Pentagram screensaver animation"></canvas>
         <button class="curve-demo-toggle" type="button" aria-pressed="false">Pause</button>
       </div>
       <figcaption><strong>Pentagram</strong> — Successive morph between the 10-petal sine flower and a self-crossing 5-stroke pentagram, with zero rotation so the star frame stays upright.</figcaption>
     </figure>
   </div>

Notice how dramatically the choice of ramp width ``ε`` changes the character of
a Successive morph. **Pentagon Wavy** uses a razor-thin ramp (``ε ≈ 0.04``), so
there is a sharp, dramatic jump between the compact inner pentagon and the wide
wavy ring. **Sineflower** and **Pentagram**, by contrast, use wide ramps
(``ε ≈ 0.30``), letting petals fold smoothly into circles or straight star
chords like ribbons floating in water.

Simple morph on a compound spiral
~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~~

Simple morph does not have to pair a circle with a polygon. **Spiral Morph**
starts with a single concatenated closed loop built from four pieces—an outward
3-turn spiral, a tiny outer turnaround semicircle, a 4-turn inward return
spiral, and an inner turnaround semicircle—and morphs it smoothly into its own
reversed, 180°-rotated twin:

.. raw:: html

   <figure class="curve-demo">
     <div class="curve-demo-frame">
       <canvas data-curve-demo="saver-morph" aria-label="Spiral Morph screensaver animation"></canvas>
       <button class="curve-demo-toggle" type="button" aria-pressed="false">Pause</button>
     </div>
     <figcaption><strong>Spiral Morph</strong> — Simple morph (14.8 s cosine cycle) blending a 4-piece concatenated spiral loop into its reversed 180° reflection.</figcaption>
   </figure>

Because the two curves are traversed in opposite directions, the midpoint of the
morph collapses the coils into an intricate symmetric web before unfurling them
back out on the opposite side.

In the final article of this chapter, we will walk through `Curves Studio
<https://curves.raz.sg>`_ step by step so you can inspect every curve in the
example workspace, tweak parameters live, and design animations of your own.
