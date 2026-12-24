# Demo script and résumé lines

## 30 seconds

| Time | Do | Say |
| --- | --- | --- |
| 0:00 | On **Train**, press **Train** | This is a real network learning in my browser. The colors are its guesses, the black line is where it cannot decide. |
| 0:05 | Press **Pause**, drag the time slider back and forward again | Every stop is a state it really passed through. |
| 0:10 | Press a dot in brackets | I pick a dot it gets wrong, and it says how sure it was. |
| 0:13 | Press **See why**, then **Next** a few times | It walks me through its own reasoning, in plain words, with the actual numbers. |
| 0:20 | Stop on **Change the line** and tick **Show the math** | Here is what the optimizer will do to this one weight. |
| 0:24 | Press **Make this change** | One real step, and all 67 numbers match the prediction exactly. |

## Résumé

- Built a browser-based neural network laboratory in TypeScript with a from-scratch Float64 engine (backpropagation, SGD, Adam) in a Web Worker. Matched PyTorch reference updates to within 1e−12 + 1e−10·|value| and kept p95 pause latency at 18 ms for the default network on an M1 Mac.
- Designed a beginner-first interface and a step-by-step view that explains a single weight update and verifies it against the live optimizer. Piloted with ____ classmates, whose correct update-sign predictions went from ____ to ____ out of 4.

Fill the blanks only with recorded pilot results. Remove the second sentence if there is no pilot.
