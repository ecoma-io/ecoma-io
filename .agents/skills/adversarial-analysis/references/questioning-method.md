# Questioning method

Use to construct, select, and stress-test adversarial question batteries, including batteries produced by other agents or reviews.

A question earns its place in a battery only when it is:

- Falsifiable: some answer could refute something material.
- Diagnostic: answers differ between the leading hypotheses or directions.
- Decision-relevant: the answer can change the decision, not just the commentary.
- Concrete: names a claim, path, input, actor, or condition in the target — not a generality.
- Answerable: the cheapest reliable way to answer it is identifiable.

Building and pruning:

- Diverge before evaluating: one attack surface per question, no compound questions.
- Sequence: framing → premises → evidence → alternatives → consequences → the question itself.
- Attack premises before conclusions; when a premise falls, retire the questions that depend on it.
- Converge to the smallest set whose answers decide the matter.

Stress-testing an existing battery:

- What conclusion is this battery structurally unable to challenge?
- Which questions presuppose the answer, merge two questions, or can be answered yes while missing the intended meaning?
- Which questions would every reasonable respondent answer identically?
- What does the ordering prime, and what does it avoid asking until commitment has formed?
- Who is competent to answer each question, and is that party reachable in the process?

Anti-patterns: disagreement theater (contradiction without stake), question inflation, motivated questioning (questions selected to confirm), and premature convergence on the first plausible attack.

Output: a pruned, sequenced battery with the decision each surviving question can change, and discarded questions with the reason.
