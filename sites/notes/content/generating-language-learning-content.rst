Generating Language Learning Content
====================================

A language course is a content problem wearing an engineering costume. Thirty-two
topics at twelve lessons each, roughly eleven exercises per lesson, every
exercise carrying a sentence, five glossed options, a tagged mistake type, a word
list and often a line of audio text—that is a few thousand carefully constrained
artefacts. Writing them by hand is a career. Generating them is a system.

This is an **AI-native** app in a specific and slightly uncomfortable sense: it
does not use a model as a feature bolted onto a working product. The content
*is* model output. Without a model there is no course. That shifts the engineering
problem from "call an API" to "build the gates that make the output safe to ship".

The pipeline
------------

Every exercise passes the same path, whether it was written months ago for the
static course or generated for one learner thirty seconds ago.

First, **composition**. The authoring model receives a brief: the topic, the
words this learner already knows, the specific words this lesson must introduce,
the grammar constructions unlocked so far, the one currently in focus, the
learner's live mistake types, and the register. It returns a batch of exercises
as structured JSON against a strict schema, so a response either parses into the
expected shape or is an error—the backend never interprets prose.

Second, **deterministic gates**, in code. Does the exercise use only permitted
vocabulary? Does a tapped exercise have exactly five options with exactly one
correct? Is every Indonesian word spelled correctly? Is any field accidentally in
English? Does any choice carry a capital letter that would give the answer away?
Do the options mix single words with whole sentences? Does the construction it
claims to teach match one the learner has reached? Each of these is a rule that
can be checked without judgement, so it is checked without judgement.

Third, **proofreading**: a second model pass that reads the exercises as a
learner would and drops the ones whose English does not hold up, whose sentence
nobody would say, or whose gloss quietly omits a word.

The gates run both at authoring time *and* at serving time. That detail earns its
keep: when I discovered the capitalisation tell, fixing the gate immediately
stopped broken exercises from being served, without waiting on a data migration.
The stored content was still wrong, but no learner saw it.

.. container:: shots wide-fig

   .. image:: /assets/ulangi/pipeline.svg
      :align: center
      :alt: A left-to-right pipeline. The brief feeds a compose model call of about fourteen thousand output tokens, then a dashed box of six deterministic code gates, then a proofreading model call of about sixty-four output tokens with thinking off, then the kept exercise. Failed items drop out at the gates and at proofreading, and an arrow loops back to show the same gates running again at serving time.

.. container:: caption

   The path every exercise takes. The two model calls look symmetrical and are
   not: compose accounts for almost all the spend, proofreading for almost none.

The cost problem
----------------

Then the bills arrived, and the architecture changed.

The first thing I learned is that I had no idea what anything cost. The app
logged nothing about token usage, and with thinking enabled that is a serious
blind spot—**thinking tokens are billed as output and never appear in the
response.** You cannot see them by inspecting what came back. I added a single
log line reporting input, cached input, and output tokens per call, and
immediately had numbers instead of opinions.

They were clarifying. A compose call averaged **just over 14,000 output tokens**.
A proofreading call averaged **64**. Two-thirds of all calls accounted for a fifth
of a percent of the output. Every intuition I had about where the money went was
wrong, and the fix followed directly from the measurement: thinking was switched
off for the proofreading pass, which does not need deliberation to check a
sentence against a short rubric. That one change cut the cost of a third of all
calls to nearly nothing.

The measurement corrected me twice more. I had confidently reported that prompt
caching was not engaging, on the grounds that the system prompt looked just under
the minimum cacheable size—an estimate I had made by dividing characters by four.
The usage log showed cached reads covering roughly 85% of the compose prompt. It
had been working the whole time. And I had reported lesson sizes as declining with
depth, having watched one round produce more thin lessons than usual; measured
across all twelve levels, the average sat between 9.1 and 10.3 exercises with no
trend at all. I had pattern-matched on a single round.

Batching, and the bug it exposed
--------------------------------

The largest saving was structural. Batch APIs offer a **50% discount** for work
that does not need an immediate answer, which describes pre-generating a course
perfectly—nobody is waiting.

My first reading was that batching did not fit, because each lesson depends on
the vocabulary the previous lesson taught, making a topic's twelve lessons
strictly sequential. That reading was wrong, and the correction came from asking
the obvious question I had skipped: lesson five of *Travel* depends on lesson four
of *Travel*, but it has no relationship whatsoever to lesson five of *Markets*.
The dependency runs down each topic, not across them. So the unit of work is a
**level across all topics**: thirty-eight requests—nineteen topics, two halves
each—submitted as one batch, at half price. Only the next lesson of the same topic
has to wait.

.. container:: shots wide-fig

   .. image:: /assets/ulangi/batching-waves.svg
      :align: center
      :alt: Two panels. The left shows one topic's lessons in a row with curved arrows chaining each to the next, concluding that a topic cannot be batched. The right shows nineteen topic rows as a grid, with a vertical band enclosing the same lesson column across every row, labelled one batch of thirty-eight requests. A footnote records that two requests took 187 seconds while thirty-eight took 219.

.. container:: caption

   The same twelve lessons, read two ways. My first reading saw only the
   left-hand panel and ruled batching out; the saving was entirely in noticing
   that the right-hand panel describes the same work.

Batching then exposed a bug that had been hiding for weeks. The first batched
level produced usable lessons for only ten of nineteen topics, with seven replies
truncated outright. The per-request shape was byte-identical to the sequential
path, so nothing about batching had broken it—what had changed was that the old
path retried each lesson up to three times and kept the best attempt, which had
been quietly masking frequent truncation. ``max_tokens`` caps thinking *and*
written output together, and with 14,000 tokens of typical output a 16,000 ceiling
left almost no headroom.

The resolution was to recognise that the ceiling had been set for the wrong
reason. A live request is held open while it runs, so its budget has to be small
enough to answer before the connection times out. A batched request is collected
later; no connection is waiting. Splitting the two—16,000 for live, 48,000 for
batched—took the next level from ten of nineteen topics with seven truncations to
eighteen of nineteen with none. And because only generated tokens are billed, the
higher ceiling costs nothing until it is used.

Two further lessons came from operating the thing. First, **batch latency is
almost entirely queue time**: one topic's two requests took 187 seconds, nineteen
topics' thirty-eight took 219. A batch of one costs nearly what a batch of
nineteen costs. My initial design grouped requests by lesson *index*, which meant
any topic that fell behind got stranded in a submission containing only itself.
Rebuilding it to batch every topic that still owed a lesson—each request carrying
its own topic's index—meant stragglers caught up inside the main batch and no run
was ever wasted again.

Second, **a batch is billed the moment it is submitted**. When a run was
interrupted while polling, the work was already paid for and sitting on the
server; rerunning would have bought it twice. Adding a path to collect an
already-submitted batch turned that from a loss into a 31-second recovery, and it
is now permanent, because any interruption during a multi-minute poll strands a
paid batch.

Static to a point, then generated
---------------------------------

All of which leads to the decision that shapes the app's economics.

The opening twelve lessons of every topic are **pre-generated and committed as
data**. They are identical for every learner, because on a first lesson there is
no learner model to personalise against—so personalising would be invention, not
adaptation. They are written once, reviewed, and served thereafter at the cost of
reading a file: no model call, no latency, no per-learner spend. Nearly four
thousand exercises are now in that committed course.

Past that point, the app generates. By then there is a real profile—lapsed words,
confused affixes, an absorption rate—and generated content is genuinely better
than anything a fixed syllabus could offer. It also costs money per session,
which is exactly the right trade: pay nothing for the part that is the same for
everyone, and pay for the part that is specific to one person.

The numbers that made this tractable: a full level across nineteen topics measured
**$2.78**, so the nineteen incomplete topics cost roughly **$28** to finish—against
about $56 unbatched, and against a per-learner cost that would have recurred
forever had the opening lessons been generated on demand.

What the experience taught me
-----------------------------

Three things, none of them specific to language learning.

**Measure before optimising, and then believe the measurement over yourself.**
Every cost intuition I had was wrong, and two of my confident public claims were
wrong in ways only a log line could reveal. The thinking tokens were invisible by
construction; the caching I declared broken was working; the trend I reported did
not exist.

**Constraints belong in code, not in prompts.** Asking a model nicely not to
capitalise the correct answer is a hope. Lower-casing every choice is a
guarantee. The prompt explains the intent; the gate enforces it; and when the
gate also runs at serving time, fixing it fixes the past as well as the future.

**Retries hide defects.** The truncation bug existed for weeks behind a
best-of-three retry loop that made the symptom intermittent instead of visible.
Removing the retry did not cause the bug—it revealed it. Resilience that papers
over a systematic failure is worse than a clean failure, because it converts a bug
you would fix into a cost you keep paying.
