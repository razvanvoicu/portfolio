A Gamified Learning Experience
==============================

Ulangi—*ulangi* is Indonesian for "repeat it"—is a small web app that teaches
Indonesian. This chapter is about what it actually puts in front of a learner,
and about the rules it refuses to break while doing so.

The shape of the app
--------------------

The app is organised around **topics**: thirty-two of them, each a domain of
ordinary life—food and eating out, directions, markets and bargaining, banks,
pharmacy and medicine, the beach, celebrations and customs. A topic is not a
difficulty tier. It is a slice of vocabulary you would plausibly need on a
particular afternoon, and a learner picks one because they want it.

Within a topic there are two kinds of session, and the distinction matters more
than it looks.

A **lesson** teaches. It introduces new words and, every so often, a new piece of
grammar, and it builds exercises around them. Lessons are the spine of the
course: twelve per topic, each one assuming the one before it.

**Practice** consolidates. It introduces nothing new. It takes what the learner
already knows and recombines it—across topics, deliberately—so that words stop
being tied to the lesson that taught them. Practice is also where
spaced-repetition review surfaces: words that are due come back here, in
sentences the learner has not seen before.

Inside a session, the app moves through phases: new material first, then review
of words that are due, then an error drill aimed at the learner's live mistake
types, then a mixed round that draws on everything. How much time each phase gets
depends on how the learner is coping—keeping up earns more new material, falling
behind earns more review.

Nine ways to be asked
---------------------

A single exercise format gets boring and, worse, teaches only one skill. The app
has nine, and each exists because it tests something the others cannot.

**Gap fill** puts one blank in a sentence and offers five words. It is the
cleanest possible test of a single lexical or grammatical choice, which also
makes it the most honest to measure.

**Affix picker** is a gap fill where all five options share a root—*beli*,
*membeli*, *dibeli*, *pembeli*, *pembelian*—so the only question is which
derivation the sentence needs. This is the workhorse for Indonesian's affix
system.

**Word bank build** and **scramble** hand over the words of a sentence as tiles
to be arranged. These test composition, which no multiple-choice format reaches.

**Tap pairs** matches Indonesian to English across several pairs at once: pure
vocabulary, fast, low effort.

**Dialogue choice** sets a situation—"the waiter asks what you want to drink"—and
asks for the natural reply. It tests whether the learner can select register and
idiom, not just grammar.

**Listen and tap** plays the sentence and asks which one was heard. Listening is
the skill most neglected by text-first courses and the one most needed on arrival.

**Minimal pair** isolates two words that differ in one sound.

**Error detective** shows a sentence with exactly one wrong word and asks the
learner to point at it. This is the only format that tests recognition of
incorrectness rather than production of correctness, and it is remarkably good at
exposing shaky grammar.

.. container:: shots wide-fig

   .. image:: /assets/ulangi/exercise-formats.svg
      :align: center
      :alt: Four phone screens side by side. A gap fill with one blank and five single-word options. A build-the-sentence screen with two tiles already placed and six remaining in a tile bank. A matching screen with Indonesian words in one column and English in the other, one pair joined by a curve. A spot-the-mistake screen with a five-word sentence where the word "bukan" is highlighted.

.. container:: caption

   Four of the nine formats. Note what is absent from all of them: a text field.
   Every answer is a tap on an option, a tile or a pair.

Three axes of difficulty
------------------------

Difficulty in this app increases along three separate axes, and keeping them
separate was a deliberate decision.

**Vocabulary** grows in frequency order. Each topic has a committed list of
starting words, ordered by how soon a learner will actually need them, and the
course works through that list before inventing anything of its own. The common
words come first because they are the ones that unlock sentences.

**Grammar** follows its own curriculum, and this is the axis that took the most
thought. Constructions are sequenced across the whole course rather than per
topic: basic word order, then negating verbs with *tidak*, then negating nouns
with *bukan*, then *mau* and *bisa*, then *ke* and *di*, then classifiers, then
aspect markers, then obligation, then the *meN-* active, the *di-* passive, the
*ber-* and *ter-* prefixes, *yang* relative clauses, conditionals, and the
causative and applicative suffixes. One new construction arrives roughly every
three lessons and stays in focus for that whole window—introduced, then
practised—before the next one begins.

Crucially, each construction brings its own function words with it. *Di* arrives
with *di+LOCATION*. *Yang* arrives with the relative clause. *Sudah*, *belum*,
*sedang* and *akan* arrive together with the aspect marker. A word is never
taught before the grammar that gives it meaning, which sounds obvious and is
surprisingly easy to get wrong: my first version scheduled all the common
function words in lesson one, where a learner had no construction to use them in
and the first lesson consisted entirely of *itu, ini, yang, dan, atau, di, ke*
with no content words to build a sentence from.

**Sentence complexity** then follows from the other two. It is not a dial anyone
sets; it is what you get when the vocabulary and the available constructions both
grow.

.. container:: shots wide-fig

   .. image:: /assets/ulangi/difficulty-axes.svg
      :align: center
      :alt: Three horizontal tracks across twelve lessons. Vocabulary shows bars rising steadily to about 140 cumulative words. Grammar shows four three-lesson blocks, each naming a construction and the function words it brings with it. Sentence complexity shows widening bars, from "Saya makan nasi." at lesson one to a longer sentence with a relative clause at lesson twelve.

.. container:: caption

   The three axes over one topic's twelve lessons. The grammar track is the one
   that needed the most care: each construction holds the floor for its whole
   window, and brings its own function words with it rather than having them
   arrive early and sit unused.

The guardrails
--------------

The difference between a language app that works and one that merely looks
finished is almost entirely in what it refuses to ship. These are the rules the
app enforces in code, not in hope.

**No tells.** An exercise must not be answerable without reading the Indonesian.
Two versions of this bug shipped before I caught them. First, capitalisation: the
model would write the correct option as a natural capitalised sentence and the
distractors as lower-case fragments, so the answer was the one with the capital
letter—visible at a glance, and surviving any shuffle. Now every choice is forced
to lower case, with one deliberate exception for *error detective*, where the
option must match a token in the displayed sentence exactly. Second, length: a
full sentence among four one-word options is equally obvious. The app now refuses
any multiple-choice exercise that mixes word-length and sentence-length options.

**Decoys must be wrong grammar, never misspellings.** A distractor like *flim*
for *film* teaches nothing—recognising a typo is not a language skill. Every
wrong option has to be a mistake a learner would plausibly make: a wrong affix, a
wrong classifier, a wrong negator, a wrong aspect marker, a wrong word order.
Every word in every field, including the wrong options, has to be spelled
correctly.

**Sentences must be things a person would say.** Grammatical is not the bar. "I
like reading this book today" is perfectly grammatical and nobody has ever said
it—it welds a habitual *like* onto a one-off *today*. The authoring prompt names
this failure explicitly and the proofreading pass is instructed to reject
sentences that read like grammar-book examples rather than something overheard
at a warung.

**No verbatim repetition.** This is the guardrail with the most machinery behind
it. A learner who sees the same exercise twice does not practise the word; they
remember the exercise. The symptom is unmistakable once you have felt it: you see
*bukan* among the options and you know it is the answer without reading the
sentence. The app therefore keeps any exercise out of circulation for a cooling
period after it is asked, and—more importantly—when a word is due for review it
asks for a *new* sentence built around that word rather than replaying the stored
exercise that happens to contain it. Spaced repetition has to retest the word,
not the puzzle.

**Phone-friendly, minimal typing.** Every exercise is answerable by tapping.
Nobody is going to type Indonesian on a phone keyboard on a bus, and an app that
demands it will be abandoned. Tiles, options and pairs; no free-text fields.

**A steady rate of new material.** At most a handful of new words per lesson, one
new construction per three lessons. The temptation to dump vocabulary is strong
and the result is a learner who recognises much and can produce nothing.

Adapting, and what adaptation costs
-----------------------------------

The first dozen lessons of every topic are identical for everybody, and that is
not a limitation—it is the honest answer to a real constraint. On lesson one there
is no learner model worth the name. There is no error history, no memory state,
no evidence of what this particular person finds hard. A system that
"personalises" at that point is making things up.

So the opening of every topic is a fixed, pre-written course: the same
frequency-ordered vocabulary, the same grammar sequence, the same exercises for
every learner. It is served instantly and costs nothing to serve.

Past that point, enough has accumulated to be worth acting on—which words have
lapsed, which affixes get confused, how fast new material is being absorbed—and
the app switches to generating content on demand: new sentences aimed at this
learner's due words and live mistake types. Practice works this way from the
start, because recombining *this* learner's vocabulary is precisely what it is
for.

That switch has a price, and it is a real one: every dynamically generated
exercise is a model call, and model calls cost money per learner per session in a
way that static content does not. The boundary between the written course and the
generated one is therefore not just a pedagogical decision but an economic one.
Getting that boundary right—and making the generated side cheap enough to be
viable—is what the next chapter is about.

Try it
------

Ulangi lives at `ulangi.raz.sg <https://ulangi.raz.sg>`_. Pick whichever topic
you would actually use first—food, directions, markets—and take the opening
lesson; it is written, so it starts straight away. The app is built for a phone,
so it is worth opening it there rather than on a desktop.

It is a work in progress, and the parts most likely to disappoint are the ones
only a real learner would notice: a sentence that no Indonesian speaker would
say, an exercise whose answer is guessable without reading it, a word that comes
back too often or not often enough. If you hit any of those—or you speak
Indonesian and something is simply wrong—I would genuinely like to hear about it.
Find me on
`LinkedIn <https://www.linkedin.com/in/razvan-voicu-89061711/>`_.
