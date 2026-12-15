How We Learn a New Language
===========================

A language worth the detour
---------------------------

Indonesian is, by a comfortable margin, the most welcoming major language I have
ever opened a textbook on. Verbs do not conjugate. Nouns have no gender and no
cases. There are no tenses in the European sense—no imperfect, no subjunctive, no
agreement to keep in your head while you assemble a sentence. *Saya makan* is "I
eat", "I ate", "I am eating" and "I will eat", and the difference, when it
matters, is carried by a separate little word: *sudah* for already done, *belum*
for not yet, *sedang* for in progress, *akan* for still to come. Plurals, when
you need them, are often just the word said twice.

For someone whose mother tongue is Romanian, and who has spent years in English,
French and Italian with a little German and enough Spanish to follow a
conversation, this should be a holiday. Romance languages charge you rent in
morphology: every verb a table, every noun a gender, every adjective an
agreement. Indonesian hands you an almost bare grammar and says, go on.

And yet it is genuinely hard, which is the interesting part. It is hard in a way
that has nothing to do with difficulty as European languages measure it.

The first problem is that nothing is free. Between English, French, Italian,
Spanish and Romanian there is a vast shared warehouse of Latin and Greek: when I
meet *constitutionnel* or *costituzionale* I already know the word. Indonesian
gives you almost none of that. *Makan*, *minum*, *pergi*, *rumah*, *orang*—to eat,
to drink, to go, house, person—are simply new facts about the world. The
vocabulary has to be built from nothing rather than recognised.

The second problem is that Indonesian moves its complexity somewhere unfamiliar.
Where Romance languages inflect, Indonesian **affixes**, and it does so with a
productivity that feels alien. From the root *beli* (buy) you get *membeli* (to
buy), *dibeli* (to be bought), *pembeli* (buyer), *pembelian* (purchase),
*membelikan* (to buy for someone). The *meN-* prefix changes shape depending on
the consonant it meets: *mem-beli*, *men-dengar*, *meng-ambil*, *me-lihat*. None
of this is difficult in the way the French subjunctive is difficult, but there is
no scaffolding from any language I already speak. Add classifiers that you must
choose correctly when counting, *yang* doing the work of a relative pronoun, and
a politeness register that shifts with who you are talking to, and a confident
European polyglot is suddenly a beginner again.

That combination—a grammar simple enough to make real sentences in week one, and
differences deep enough to keep you honest—is exactly what makes it worth
building a learning app around.

What actually has to be learned
-------------------------------

Strip away the marketing and language learning is three problems that interact
badly.

**Vocabulary** is a memory problem. You need thousands of arbitrary
sound-to-meaning pairings, and you need them available fast enough to be useful
mid-sentence. Memory is the easy part to model and the slow part to do.

**Grammar** is a pattern problem. You need to internalise constructions until
they stop being rules you apply and start being shapes you reach for. Knowing
that *meN-* marks an active verb is not the same as producing *mengirim* without
stopping to think.

**Composition** is where the two meet, and it is the part most courses fudge. You
can know every word in a sentence and still be unable to build it. Going from
simple to complex is not a matter of longer sentences; it is a matter of adding
one new thing at a time to a base you can already produce without effort.

The trap is that these three pull in different directions. Introduce vocabulary
fast and grammar has nothing stable to attach to. Drill grammar hard and the
learner stalls for want of words to put in the slots. Push composition before
either is secure and the learner guesses, succeeds by accident, and learns
nothing.

Modelling the learner
---------------------

To teach adaptively you need a model of what the learner currently knows, and it
has to be a model of *words and patterns*, not of lessons completed.

For vocabulary, the useful abstraction is a per-word memory state: for every
lexeme the learner has met, how stable that memory currently is, how difficult
that particular word has proven for this particular person, when it is next due
for review, how many times it has been seen, and how many times it has been
forgotten. That is essentially the FSRS family of spaced-repetition models, and
its central insight is worth stating plainly: **the best moment to review
something is just before you would have forgotten it.** Review earlier and you
waste the repetition; review later and you are relearning from scratch.

.. container:: shots wide-fig

   .. image:: /assets/ulangi/spaced-repetition.svg
      :align: center
      :alt: Two curves of recall probability over sixteen days. A dashed curve left without review decays from 100% to almost nothing by day eight. A solid curve is lifted back to full at days one, four and ten, and each segment decays more slowly than the last, so the gaps between reviews widen from three days to six days and longer.

A word answered correctly and quickly earns a longer interval. A word that lapses
has its interval cut and its difficulty raised, so it comes back sooner and more
often. The practical effect is the widening gaps in the diagram above: a word
you keep getting right demands less and less of your attention, which is what
frees room for new ones.

For grammar, the equivalent is a mastery score per construction—*bukan* before a
noun, *tidak* before a verb, the *meN-* active, the *di-* passive, *yang*
relative clauses—accumulated from whether the learner gets exercises that
exercise that construction right.

Alongside both sits a third structure that turns out to matter more than I
expected: a **taxonomy of mistakes**. Not "wrong", but *which kind of wrong*—a
wrong affix, a wrong classifier, a wrong negator, a wrong aspect marker, a wrong
preposition, wrong word order. A learner who confuses *tidak* and *bukan* has a
specific, nameable gap, and a system that knows which gap can aim the next
exercise at it instead of serving generic review.

Measuring the learning, not the session
---------------------------------------

Here is the part I would argue is the real engineering problem, and the one I got
wrong first.

It is easy to measure sessions: exercises completed, streaks, minutes spent,
percentage correct. All of it is comfortable to display and nearly useless as a
measure of learning. The thing you actually want to know is narrower and much
harder: *for each individual word and pattern, is this person's grip on it
getting stronger or weaker?*

That question only has a meaningful answer if every wrong answer is charged to
the right account. And that is where the subtlety lives. Consider an exercise
where the learner assembles a sentence from word tiles and puts the words in the
wrong order. Every individual word was known. The vocabulary was fine. What
failed was the arrangement. If you record that failure against each of the six
words in the sentence, you have just told your memory model that six perfectly
solid words are shaky—and the spaced-repetition scheduler, doing exactly what you
asked, will drag all six back for urgent review while the actual problem, word
order, goes untouched.

My first implementation did precisely this, and the symptom was a "words to
review" list that filled up with the most common words in the language—the ones
that appear in every sentence and therefore absorb the blame for every
word-order mistake. The fix was a rule that sounds obvious once stated and is
easy to violate: **a mistake may only be charged to a word when it can be
pinpointed to exactly that word.** A wrong answer on a gap-fill, where there is
one blank and one wrong choice, is evidence about that word. A wrong arrangement
is evidence about arrangement and about nothing else; it updates the pattern
score and leaves every word's memory state alone. If a mistake cannot be
attributed to a single lexeme with confidence, it is attributed to none.

.. container:: shots wide-fig

   .. image:: /assets/ulangi/attribution.svg
      :align: center
      :alt: Two panels comparing how one word-order mistake is recorded. On the left, arrows fan from the wrongly ordered sentence down to six word-memory bars, all knocked down, captioned "six solid words reported as shaky". On the right, a single arrow goes to a word-order pattern bar, which drops, while the six word-memory bars stay full.

.. container:: caption

   The same mistake, recorded two ways. On the left the blame fans out across
   every word in the sentence; on the right it lands on the one thing that
   actually failed. Only the right-hand version leaves the memory model able to
   tell you anything true about those six words.

There is a general principle hiding in that bug, and it applies well beyond
language apps. A measurement system that attributes outcomes carelessly does not
merely produce noisy data—it produces confident, specific, actionable
wrongness, and then the rest of your system faithfully acts on it. The
spaced-repetition scheduler was never broken. It was being fed a lie in exactly
the format it trusted.

What that buys you
------------------

With a per-word memory model, a per-pattern mastery score, and an error taxonomy
that only records what it can honestly attribute, a few things become possible
that a fixed curriculum cannot do.

You can introduce new material at a rate tuned to how the learner is coping,
rather than at the rate the syllabus author imagined. You can bring a word back
precisely when it is about to fade, instead of on a schedule. You can notice that
someone reliably confuses two affixes and aim at that specific confusion. And you
can tell the difference between a learner who is advancing and one who is merely
accumulating sessions.

What it does *not* buy you is content. A model that knows exactly which word to
practise next is useless without an exercise that practises it—one the learner
has not already memorised the shape of. That turns out to be the expensive
problem, and it is the subject of the next two chapters.
