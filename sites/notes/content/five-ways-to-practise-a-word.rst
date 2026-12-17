Five Ways to Practise a Word
============================

The previous chapter ended on an uncomfortable number. Every dynamically
generated exercise is a model call, and model calls are charged per learner, per
session, for as long as the app is used. A course that only knows how to teach by
writing new sentences has a cost floor it cannot get under, and that floor rises
with every learner who turns up.

This chapter is about the part of the app that sits entirely below that floor.
**Word Practice** is a set of five drills assembled by the server at the moment
they are asked for, out of the words the learner has already met. No model is
involved at any point—not when the exercise is built, not when it is marked. They
cost nothing to serve and nothing to repeat, and a learner can do them all
afternoon.

They are also, deliberately, not lessons. A drill introduces nothing. It takes
vocabulary the learner has met in a lesson and comes at it from five angles,
which is the one thing a static course cannot do: a written exercise asks its
question the same way forever, while a drill assembled on demand asks about
*this* learner's weakest words today.

Choosing the word
-----------------

All five drills answer the same question before anything else: which word to ask
about. The rule is identical in each, which matters more than it sounds—if the
drills disagreed, a learner could dodge a word they find hard by switching
drills.

A word's chance of being drawn is **inversely proportional to how often the app
has already practised it**. The weight is a constant divided by one plus the
practice count, so a word met once carries roughly ten times the weight of one
drilled ten times. The weight never reaches zero: a well-drilled word becomes
rare, not unreachable. Nothing in the vocabulary is ever retired, and nothing is
ever certain to come up, which is what keeps the drills from narrowing to the
same handful of words.

Words **due for review** carry double that weight—enough to bring a refresh
forward, not enough to crowd everything else out. On a ten-pair board at most
five may be due words, a hard cap that exists for one reason: a drill is practice,
and the scheduler already has whole sessions of its own for review. Without the
cap, a learner returning after a week would find every drill turned into a review
queue.

Two further rules apply to what can be asked at all. A word with no translation
anywhere cannot be drilled—there is nothing to ask for—and a word that is
somebody's name is not vocabulary. The glossary marks names itself, so *Budi* and
*Ani* stay in the sentences the course writes, where a sentence needs somebody to
be about, without ever becoming words to learn.

The five drills
---------------

**Word Pairing** puts ten pairs on the board: English down one column,
Indonesian down the other, both shuffled, and the Indonesian column deranged
against the English so that no row is its own answer and reading straight down
fails. Tap one side then the other to join them; each pair takes its own colour
across both columns, so the pairing can be read back off the board, and tapping a
joined tile takes it apart again. An arrows control swaps the columns, because
recognising *air* when you see "water" and producing it are not the same skill.

**Match Indo** shows an Indonesian phrase with one word marked, and offers ten
English meanings. The phrase is not written for the occasion—it is lifted from
the course's own exercises, from the accept-sets rather than the prompts, so what
the learner reads is Indonesian that was already judged correct rather than
anything invented on the spot. Among the phrases that contain the word, those
built from words the learner has already met come first: context is only context
if it can be read. The ten options are all meanings of other known words, which
is what makes them plausible—a wrong option that is obviously not a word teaches
the learner to spot the odd one out rather than to read.

**Match English** is the reverse, and the harder direction: the meaning on its
own, against ten Indonesian words. No two options may mean the same thing, or two
of them would be right. When the learner names a different word that genuinely
also means it—the course teaches both *daring* and *online*—that counts, and the
word they named is the one credited.

**Indo Spelling** gives the meaning and the letters, to be tapped in order. The
tiles are the word's own letters, duplicates and all, plus one decoy per four of
them rounded up, so even a two-letter word has something to choose between. The
decoys are drawn only from letters the word does not itself use, so no tile is
redundant, and only from letters that actually occur in Indonesian: a *q* or an
*x* among the tiles would give itself away rather than distract. A letter already
placed is taken back by tapping it, and Check goes live from the first letter
rather than the last—a Check that woke up only on completion would have announced
how many letters the word has.

**Listening Comprehension** is the same board with the word spoken instead of
written. A Play control repeats it as often as it takes. This is the drill that
most resembles the thing a learner actually has to do on arrival: hear a word,
once, with no text to fall back on. It is also the only drill the app will
sometimes refuse to offer, because it asks the device whether it can speak
Indonesian aloud at all, and a drill that cannot play its own question is worse
than no drill.

.. container:: shots wide-fig

   .. image:: /assets/ulangi/word-practice.svg
      :align: center
      :alt: Five phone screens side by side. Word Pairing shows two columns of words, English on the left and Indonesian on the right, with one pair joined and highlighted. Match Indo shows a short Indonesian sentence with the middle word boxed, above a grid of four English options with one tapped. Match English shows the word "water" above a grid of Indonesian options with "air" tapped. Indo Spelling shows the prompt "water", two letters placed in the answer row with one empty dashed slot, and a bank of four letter tiles of which two are greyed out as used. Listening Comprehension shows a Play button above three empty dashed slots and the same bank of letters.

.. container:: caption

   The five drills. Four of them hand out the same thing—a board of options to
   tap—and differ only in what is being asked for; the fifth hands out the same
   board as the fourth and speaks the question instead of writing it.

What a wrong answer costs
-------------------------

The rule the whole app is built on is that a mistake may only be charged to a
word when it can be pinned on exactly that word. The drills are where this is
easiest to get wrong, and where getting it wrong does the most damage.

On a pairing board, each pair is graded on its own. Cross one pair and it costs
the two words in it; the other nine pairs are untouched. The tempting
implementation—mark the board, and if it is not perfect, charge all ten words
with a lapse—is precisely the bug that once drove the commonest words to the
bottom of this learner's list, because the commonest words appear in everything
and so collect everybody else's mistakes.

In the four one-word drills the question names exactly one word, so exactly one
word is charged, right or wrong. When Match Indo shows a phrase, the rest of that
phrase was context to read, not vocabulary under test, and it moves nobody's
schedule. When Match English is answered with the wrong Indonesian word, the
lapse belongs to the word that was *asked for*—naming *minum* when asked for "to
eat" is evidence about *makan*, not about *minum*.

A correct answer is worth the same as a correct answer inside a lesson: the same
scheduler, the same intervals. There is no bonus for drilling and no discount for
it either. A drill is not a game mode sitting beside the course; it is another
way of asking the same question, and the learner's memory model cannot tell where
the answer came from.

What they cannot do
-------------------

It is worth being plain about the limits, because five drills on a menu look like
more than they are.

They test vocabulary, and only vocabulary. Nothing here touches composition,
word order, affix choice or register—the things the nine lesson formats exist
for. A learner who did nothing but drills would end up with a large passive
vocabulary and no ability to say anything, which is the exact failure mode of
flashcard apps.

They also cannot introduce. Every drill draws on words already met, so they
amplify a course rather than replace one: do no lessons and there is nothing to
practise. That is a feature of where the cost went. Teaching is the expensive
part because teaching is what needs sentences written; practising is cheap
because practising needs only what the learner already has.

Try it
------

Ulangi lives at `ulangi.raz.sg <https://ulangi.raz.sg>`_. The drills are behind
the **Word Practice** button on the home screen, and they open as soon as a first
lesson has taught a few words. Each one keeps a count of how many you have
finished, which is the only score the app keeps.

If you try them, I would like to know which of the five actually helps and which
is just movement—my suspicion is that Listening Comprehension and Match English
do the real work and that pairing is the comfortable one. Suggestions for a sixth
are welcome too, as are bug reports, and if you speak Indonesian and something is
simply wrong, that is the most useful message of all. Find me on
`LinkedIn <https://www.linkedin.com/in/razvan-voicu-89061711/>`_.
