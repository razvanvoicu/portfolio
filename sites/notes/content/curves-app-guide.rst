A Practical Guide to Curves Studio
==================================

Everything discussed in this chapter—polar equations, inscribed-circle splices,
all three morph types, and multi-track animations—lives inside `Curves Studio
<https://curves.raz.sg>`_, a browser-based parametric curve workbench that runs
entirely client-side with zero sign-in and automatic local persistence.

This guide walks through the interface from left to right and ends with a
downloadable workspace containing all 27 curves featured across this chapter.

Workspace layout
----------------

Curves Studio is divided into three columns:

.. container:: shots wide-fig

   .. image:: /assets/curves/studio-overview.png
      :align: center
      :alt: Curves Studio desktop layout showing the curve library sidebar on the left, the Definition and Drawing inspector in the middle, and the live Canvas preview of loopy-morph on the right.

1. **Left sidebar — Curve library.** Click **+ New curve** to create a blank
   curve. Your curves appear in the list below alongside a live count; click any
   name to inspect or edit it. Each row can be **dragged by its handle** to
   reorder your library (handy for grouping building-block circles at the top
   and finished morphs at the bottom) or deleted with its remove button. At the
   bottom sit **Export**, **Import**, and **Clear workspace**.
2. **Center column — Inspector.** Contains three stacked cards for the active
   curve: **Definition** (name, type, formulas or derived-curve parameters),
   **Drawing** (colors and stroke thickness), and **Animations** (Shift,
   Rotation, and morph motion controls). Every edit updates the canvas
   immediately and saves automatically to browser ``localStorage``.
3. **Right panel — Live Canvas.** Renders the active curve on the square plane
   ``[-100, 100] × [-100, 100]`` with origin ``(0, 0)`` at the center and
   parameter ``0 ≤ t ≤ 1``. Use the top-right controls to toggle the coordinate
   **Grid** or expand **Background gradient** to pick a radial or directional
   linear gradient behind the drawing.

Writing equations with the point-and-click Formula Editor
---------------------------------------------------------

When **Define using** is set to **Equations**, choose between **Cartesian**
(``X(t)``, ``Y(t)``) and **Polar** (``R(t)``, ``θ(t)``). Clicking any formula
field opens the embedded **Formula Editor**—the same visual block builder from
`Formula Builder <https://formulas.raz.sg>`_:

.. container:: shots wide-fig

   .. image:: /assets/curves/studio-formula-editor.png
      :align: center
      :alt: The embedded Formula Editor dialog editing the R(t) formula 80 * (1 + 0.15 * sin(24 * t * pi)) for circle-wavy using snap-together blocks.

- The parameter ``t`` is pre-declared in the **Variables** bar (defaulting to
  ``0`` for live evaluation checks) and available under the **Vars** tab.
- Constants such as ``π``, ``π/2``, ``π/5``, ``2π/5``, ``π/7``, and ``3π/7``
  are single-click blocks in the **Num** strip—making inscribed polygon and star
  radii effortless to assemble without fighting parentheses or typos.
- Arithmetic operators, ``sin`` / ``cos`` / ``floor`` functions, and logic
  blocks snap directly into typed slots. The live numeric preview at the bottom
  evaluates your expression at the current test value of ``t`` as you build.
- Close the modal when finished and the curve updates immediately on the canvas.

Viewing and editing analytical JavaScript expressions
-----------------------------------------------------

Next to the **Curve name** field sits a pencil button that opens the **Edit
curve formula** dialog. Rather than showing only the high-level derived settings,
Curves Studio compiles the *entire dependency chain* of the current curve—even a
morph built on top of spliced stars built on top of polar circles—into a single
self-contained JavaScript expression returning ``[x, y]`` for any ``t``:

.. container:: shots wide-fig

   .. image:: /assets/curves/studio-js-dialog.png
      :align: center
      :alt: The Edit curve formula dialog displaying the compiled piecewise JavaScript expression for circle90-star4-morph with the With morph factor checkbox enabled.

This dialog works in both directions:

- **Exporting math out.** Copy the generated expression directly into your own
  Canvas, SVG, or shader code. On a **Simple morph**, checking **With morph
  factor** preserves the morph parameter ``m`` symbolically instead of baking in
  its current slider value, so you can animate ``m`` externally.
- **Pasting math in.** You can paste or edit a JavaScript expression directly
  and click **Done** to update or author an equation curve without clicking
  through blocks—useful when porting formulas from a paper or notebook.

Building derived curves safely
------------------------------

Selecting any derived operation from **Define using**—**Translation**,
**Rotation**, **Scaling**, **Reverse**, **Shift**, **Slice**,
**Concatenation**, **Iterated concatenation**, **Splicing**, **Simple morph**,
**Successive morph**, or **Sweep morph**—replaces the formula slots with that
operation's exact controls:

- Source dropdowns list every eligible curve in your workspace and
  automatically filter out the current curve and any curve that depends on it,
  preventing circular references.
- Numeric inputs like rotation angle ``α``, scale factor, splice count ``N``,
  and trim values accept clean expressions and validate bounds inline (for
  example, enforcing even ``N`` and ``dropStart + dropEnd ≤ 1 / N`` in
  Splicing).
- Changes cascade live through the dependency graph: if you tweak the amplitude
  of ``circle-wavy``, every morph that references ``circle-wavy`` updates on the
  spot.

Styling drawings and animations
-------------------------------

The **Drawing** card controls how the curve is stroked:

- **Color at t = 0** and **Color at t = 0.5** define the symmetric gradient
  painted along ``[0, 1]`` (returning smoothly to the start color at ``t = 1``).
- **Thickness** adjusts stroke width from delicate hairlines to bold ribbons.

The **Animations** card lets you enable any combination of **Shift**,
**Rotation**, and the active curve's **Morph** animation track, set durations,
speeds, and ranges, and toggle live playback directly on the canvas. Once an
animation looks right, click the download button (``⇩``) in the **Animations**
header to export a compact animation JSON snapshot containing the compiled curve
evaluator, colors, canvas gradient, and active animation phases—the exact format
used to feed `Screensavers <https://screensavers.raz.sg>`_.

Exporting, importing, and merging workspaces
--------------------------------------------

Everything you build stays saved in your browser's ``localStorage``, so closing
the tab never loses work. When you want to back up a library, move to another
device, or share a set of curves:

- Click **Export** in the sidebar to download a ``.json`` workspace file
  containing all curves, their Blockly formula states, drawing styles, canvas
  backgrounds, and animation settings.
- Click **Import** and choose any exported workspace file. If you already have
  curves open, the dialog lets you choose between **Replace** (clean slate) and
  **Merge** (appends the imported curves alongside yours while remapping IDs and
  renaming any collisions automatically).

Download the example workspace
------------------------------

Want to explore every single curve, inscribed circle, spliced polygon, star, and
morph from this chapter interactively? Download the workspace file below, open
`Curves Studio <https://curves.raz.sg>`_, and load it via **Import**:

.. raw:: html

   <a class="curve-dl-card" href="/assets/curves/curves-workspace.json" download="curves-workspace.json">
     <span class="curve-dl-title">Download Example Workspace</span>
     <span class="curve-dl-file">curves-workspace.json</span>
     <span class="curve-dl-desc">All 27 curves from this chapter—concentric inscribed circles, regular polygons, stars, <code>circle-wavy</code>, <code>circle-loopy</code>, and all three morph types ready to inspect and animate.</span>
   </a>
