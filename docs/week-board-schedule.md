# Week board schedule

The week board shows Monday to Friday on one screen so managers can plan the week and move runs between days. It opens from More > Schedule. Everyone signed in can look at it; only schedule managers can change it. Managers who open Schedule start on the list view and use the "Week board" button.

## What each day shows

- The runs in order, with start and end times worked out from each run's plan.
- The planned line stop: the press stops by the Line Stop Target (default 7:15 pm), then the freeze tunnel and frontline drain and packaging finishes.
- A marker between runs for the changeover, and the total changeover time in the day header.
- Whether the day finishes before or after the line stop target.

Crust runs skip the press and oven section. The line stop target is the same for dough and crust days.

## Moving runs (managers)

- Drag a card to another day, or use the Move to menu.
- Use the up and down buttons to reorder within a day.
- Reordering within a day works on future days only.
- Saves are checked against the day's revision, so a change made from an out-of-date board is refused instead of overwriting someone else's edit.
- A schedule import overwrites a manual move on the same day.

## Changeover times

A changeover is the line time between one run ending and the next run beginning. Managers set the five values in Settings > Times > Changeover between runs.

| Setting | Default | When it applies |
| --- | --- | --- |
| Fast | 10 min | Every topping on the previous run is also on the next run |
| Average | 15 min | Something has to be cleared out, or toppings are unknown |
| Sauce change extra | 5 min | The sauce (frontline recipe) differs |
| Die change extra | 10 min | The die differs |
| Allergen deep clean | 60 min | Allergen to a different allergen, or allergen to non-allergen |

- Non-allergen to allergen is a standard changeover.
- When sauce and die both change, the longer extra applies, not both.
- An allergen deep clean replaces all the other times.
- Cheese blend ingredients count as toppings.
- A run with no topping data uses the average time.

### Measured times

Under each value, managers see the time measured from finished runs: the median gap between one run ending and the next starting, using days already in the completed history. A suggestion appears after 5 finished changeovers of that type. "Use" copies it into the setting; nothing changes on its own.

- Gaps the app marked as a break, gaps under 1 minute, and gaps over 3 hours are ignored.
- Sauce and die extras are measured as the time beyond the average changeover.
- Gaps where both sauce and die changed are left out.
