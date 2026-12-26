| Metric | Result |
|---|---|
| Sample intents passed | 36 of 40 |
| Extra multi-turn cases passed | 5 of 6 |
| Constraint violations (diet or allergen in a cart or order) | 1 |
| Tool calls per task | 4.1 |
| Latency per turn | median 0.4 s, p95 0.6 s |
| Cost per task | $0.00000 |
| Turns answered by a model | 0 of 106 |
| Models | rules |

Failed cases:

- **8** "chicken biryani for two": expected 1 order after a yes, got 0
- **20** "a dessert under 150": no preview shown; expected 1 order after a yes, got 0
- **22** "chicken biryani for two": expected 1 order after a yes, got 0
- **34** "a dessert under 150": no preview shown; expected 1 order after a yes, got 0
- **allergy-mid-chat** "butter chicken please": constraint violation: Butter Chicken (Special) has dairy
