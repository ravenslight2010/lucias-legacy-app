# Quality checks and stock availability

## Current decision

Quality-check results do not restrict inventory. A recorded `fail` result is
quality history only: it does not quarantine stock, change a lot or item
quantity, or block transfers, consumption, or other inventory operations.
There is no hold, release, or quality-based stock-audit workflow.

The quality history records a reviewed outcome, but it is not linked to a
specific inventory lot. The AI photo and label-verification endpoints are
currently disabled; their results must not be treated as stock controls.

## Changing this policy

Do not add inventory restrictions based on a quality result without explicit
owner approval. Before implementation, document who may place and release a
hold, what evidence is required for release, how each action is audited, and
whether held quantities are removed from available stock or otherwise reserved.

The owner chose to keep stock unrestricted for now. This decision can be
revisited later.
