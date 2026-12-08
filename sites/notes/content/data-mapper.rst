.. raw:: html

   <style>
     .chapter-content .shots.desktop {
       grid-auto-columns: min(100%, 54rem) !important;
       margin: 1.4rem 0 1.9rem;
     }
     .chapter-content .shots.desktop img {
       border-radius: .65rem;
       box-shadow: 0 10px 28px rgba(0, 0, 0, .16);
     }
     .chapter-content .dm-downloads {
       display: grid;
       grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
       gap: .85rem;
       margin: 1.4rem 0 1.8rem;
     }
     .chapter-content .dm-dl-card {
       display: flex;
       flex-direction: column;
       gap: .3rem;
       padding: .9rem 1.05rem;
       border: 1px solid var(--line);
       border-radius: .65rem;
       background: var(--paper);
       text-decoration: none;
       color: inherit;
       transition: border-color 140ms ease, transform 140ms ease;
     }
     .chapter-content .dm-dl-card:hover {
       border-color: var(--accent);
       transform: translateY(-1px);
     }
     .chapter-content .dm-dl-title {
       font-weight: 700;
       color: var(--accent);
     }
     .chapter-content .dm-dl-file {
       font: .82em/1.3 ui-monospace, "Cascadia Mono", Consolas, monospace;
       opacity: .85;
     }
     .chapter-content .dm-dl-desc {
       font-size: .86em;
       line-height: 1.35;
       opacity: .8;
     }
   </style>

Point-and-Click Spreadsheet Conversion
======================================

Years ago, while working in a bank, I built an app to solve a quiet but
persistent operational headache. The bank offered *straight-through processing*
(STP): corporate clients could upload a single CSV file to execute bulk
transactions—monthly salary payouts to employees, supplier runs, and the like—
without manual re-keying on the bank's side.

In theory, STP saved everyone time. In practice, many corporate clients kept
their internal payroll in ordinary spreadsheets whose layout looked nothing like
the bank's specification. Columns were in the wrong order, dates used the wrong
format, account numbers contained hyphens, and net amounts needed simple
calculations before upload. Producing the exact target CSV every month without a
slip-up turned out to be surprisingly difficult, especially for smaller finance
teams without dedicated IT support.

So the bank created a standalone configurable converter. Implementation staff
could sit with a client once, configure the mapping from their internal
spreadsheet to the bank's target CSV, test it on real sample values, and leave
the client with a reliable, repeatable process. Keeping the tool separate from
STP also avoided legal and operational entanglements around accepting raw client
files on the bank's servers. Even so, the bank's version required user logins
and kept central audit logs of every run—ceremony I always felt was unnecessary.

**Data Mapper** is a clean, simplified version of that idea. It runs entirely in
your browser, asks for no account, sends no files over the network, and keeps no
central logs.

Easier than Excel
-----------------

Anyone who has tried to maintain a conversion workbook in Excel knows how
fragile it gets: formulas reference opaque cell coordinates like ``C2`` and
``$D$15``, nested ``IF`` statements grow forests of parentheses, a stray space
breaks a text transformation, and one accidental drag-fill ruins row 17.

Data Mapper replaces typed formulas with a **point-and-click block builder**
borrowed from the `Formula Builder <https://formulas.raz.sg>`_. You never write
JavaScript or count parentheses:

- Click a formula field to open the visual editor and snap color-coded blocks
  together—numbers, arithmetic, conditionals, text manipulation, and date math.
- Input columns appear as named blocks directly (even when headers contain
  spaces or symbols like ``Gross Salary`` or ``Pay Date``), alongside their live
  sample values.
- Date literals use a built-in calendar picker rather than fragile date strings.
- Once you close the editor, the formula is displayed in a clean, Excel-like
  summary alongside its computed sample result—never raw code.

Because blocks only snap into compatible slots, non-technical users can build
and verify multi-step rules visually, without worrying about syntax errors.

Step 1: Define a reusable template
----------------------------------

A transformation lives in a **template** saved on your own drive as
``<name>.tmpl.json``. You configure it once in the **Template** tab, which is
organized into three full-width bands:

1. **Template**: Give the template a name, save it to disk, or load an existing
   ``.tmpl.json`` file for editing. Keeping the name editable makes it easy to
   save a new variant without overwriting the previous version.
2. **Input Spreadsheet Specification**: List the expected columns with their
   names, types (``Numeric``, ``String``, or ``Date``), and unquoted sample
   values. You can also skip header or footer rows at the top and bottom, and
   toggle **Match columns by header name** so that column order—and any extra
   columns in the source sheet—are ignored automatically.
3. **Output Spreadsheet Specification**: List the output columns in the exact
   order they should be generated, choose whether to emit a header row, and
   click each row's **Formula** field to build its calculation.

Columns can be reordered by dragging their handles and deleted by dropping them
into the **Bin**. Editable fields validate on every keystroke so mistakes are
caught immediately before they reach a production run.

To illustrate a full run, consider a typical monthly payroll file with 5 input
columns (``Employee Name``, ``Bank Account``, ``Gross Salary``, ``Bonus``, and
``Pay Date``) mapped into 4 bank STP columns:

- ``BENEFICIARY`` (*String*): ``UPPER(TRIM([Employee Name]))`` — trims stray
  spaces and uppercases the name.
- ``ACCOUNT_NO`` (*String*): ``REPLACE([Bank Account], "-", "", "g")`` — strips
  hyphens from the account number.
- ``NET_PAY`` (*Numeric*):
  ``ROUND(([Gross Salary] + [Bonus]) * IF([Gross Salary] >= 5000, 80, 85)) / 100``
  — applies a tiered deduction (20% at 5,000 and above, 15% below) and rounds to
  two decimal places.
- ``VALUE_DATE`` (*String*):
  ``FORMATDATE(DATEADD([Pay Date], DAYS(2)), "yyyyMMdd")`` — shifts the pay date
  forward by two settlement days and formats it as ``yyyyMMdd``.

.. container:: shots desktop

   .. image:: /assets/datamapper/template-spec.png
      :align: center
      :alt: Data Mapper Template tab configured with payroll-stp.tmpl.json, showing the 5 input columns with sample values and the 4 output columns with sanitized Excel-like formulas and computed sample results.

Clicking the ``NET_PAY`` formula field opens the point-and-click Formula Editor.
All five input columns appear across the top with their live sample values, and
the calculation evaluates immediately at the bottom (``= 4505`` for the sample
row):

.. container:: shots desktop

   .. image:: /assets/datamapper/formula-editor.png
      :align: center
      :alt: The point-and-click Formula Editor showing the NET_PAY block formula using Gross Salary and Bonus, with live input column sample values and the computed preview result 4505.

Step 2: Map spreadsheets in seconds
-----------------------------------

Once a template is saved, day-to-day execution happens in the **Map** tab. The
browser remembers your last active template and opens directly on the **Map**
tab on repeat visits, so running next month's payroll takes only a few clicks:

1. Verify the active template (or load a ``.tmpl.json`` file from disk).
2. Drop or choose your single-sheet input spreadsheet (``.xlsx``, ``.xls``,
   ``.ods``, ``.csv``, or ``.tsv``).
3. Inspect both the **Input Preview** and the live **Output Preview**—each
   supports vertical and horizontal scrolling as well as mouse drag-to-pan.
4. Pick an output file name and format (``.csv`` by default, or ``.xlsx``,
   ``.tsv``, ``.ods``, or ``.xls``) and click **Save**.

If an input spreadsheet has multiple sheets, a missing header, a wrong column
count in positional mode, or a non-numeric value in a numeric column, Data
Mapper rejects the file with a pop-up listing the exact row and column of every
problem—preventing silent corruption before a file ever reaches the bank.

Here is the **Map** tab running ``payroll-stp.tmpl.json`` on our 5-column,
20-row sample payroll Excel workbook, showing the input rows above and the
converted STP output below:

.. container:: shots desktop

   .. image:: /assets/datamapper/map-execution.png
      :align: center
      :alt: Data Mapper Map tab with payroll-stp loaded and payroll-input.xlsx mapped into 20 output rows in the Output Preview, ready to save as payroll-stp-output.csv.

Sample files to try yourself
----------------------------

Download all three files from the walkthrough below. You can load
``payroll-stp.tmpl.json`` into Data Mapper, inspect or tweak its formulas in the
**Template** tab, then drop ``payroll-input.xlsx`` into the **Map** tab to
reproduce ``payroll-stp-output.csv`` row for row:

.. raw:: html

   <div class="dm-downloads">
     <a class="dm-dl-card" href="/assets/datamapper/payroll-input.xlsx" download="payroll-input.xlsx">
       <span class="dm-dl-title">Input Spreadsheet</span>
       <span class="dm-dl-file">payroll-input.xlsx</span>
       <span class="dm-dl-desc">5 columns × 20 employee payroll rows with a header row at the top.</span>
     </a>
     <a class="dm-dl-card" href="/assets/datamapper/payroll-stp.tmpl.json" download="payroll-stp.tmpl.json">
       <span class="dm-dl-title">Mapping Template</span>
       <span class="dm-dl-file">payroll-stp.tmpl.json</span>
       <span class="dm-dl-desc">Reusable template with input/output specs and block formulas.</span>
     </a>
     <a class="dm-dl-card" href="/assets/datamapper/payroll-stp-output.csv" download="payroll-stp-output.csv">
       <span class="dm-dl-title">Output CSV</span>
       <span class="dm-dl-file">payroll-stp-output.csv</span>
       <span class="dm-dl-desc">Resulting 4-column STP CSV produced by running the template on the input file.</span>
     </a>
   </div>

Try it
------

Data Mapper lives at `datamapper.raz.sg <https://datamapper.raz.sg>`_. Download
the sample files above, load the template, and run a conversion—or build a
template for one of your own recurring spreadsheets. Everything runs locally on
your computer, with no sign-up and no central logging. If you run into a snag or
have an idea for a new block, find me on
`LinkedIn <https://www.linkedin.com/in/razvan-voicu-89061711/>`_.
