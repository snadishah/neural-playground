# Demo script and résumé lines

## 30 seconds

| Time | Do | Say |
| --- | --- | --- |
| 0:00 | Press **Train** | This is a real network learning in my browser. The line is where it is undecided. |
| 0:05 | Press **Pause**, drag back along the curve and forward again | Every stop is a state it really passed through. Each square is what one unit has learned to see. |
| 0:10 | Click a point in brackets | I pick a point it gets wrong. |
| 0:13 | Press **Trace**, then **Forward** a few times | Trace freezes it and explains the forward pass, the error and the gradient with the actual numbers. |
| 0:20 | Stop on **Update** | Here is what Adam will do to this one weight. |
| 0:24 | Press **Apply one batch** | One real step, and all 67 parameters match the prediction exactly. |

## Résumé

- Built a browser-based neural network laboratory in TypeScript with a from-scratch Float64 engine (backpropagation, SGD, Adam) in a Web Worker. Matched PyTorch reference updates to within 1e−12 + 1e−10·|value| and kept p95 pause latency at 18 ms for the default network on an M1 Mac.
- Designed a trace view that explains a single weight update and verifies it against the live optimizer. Piloted with ____ classmates, whose correct update-sign predictions went from ____ to ____ out of 4.

Fill the blanks only with recorded pilot results. Remove the second sentence if there is no pilot.
