# Math and conventions

All engine numbers are Float64.

## Shapes

Layer `l` maps `nIn` values to `nOut` values. A batch has `B` rows.

| Array | Shape | Index |
| --- | --- | --- |
| Inputs `X`, activations `a` | B × n | `a[s*n + i]` |
| Weights `W` | nOut × nIn | `W[j*nIn + i]`, from unit i to unit j |
| Biases `b` | nOut | `b[j]` |
| Preactivations `z`, errors `δ` | B × nOut | `z[s*nOut + j]` |

Everything is row-major. Names in the interface count from 1, arrays from 0.

## Forward

`z = W·a_prev + b`, then `a = f(z)`. The output unit is linear and its `z` is the logit. Prediction is `σ(z)`, class 1 (triangle) when `z ≥ 0`. The network table lists that prediction as the output unit's `a`.

ReLU uses slope 0 at `z = 0`, as PyTorch does. Sigmoid is evaluated from the side that cannot overflow.

## Loss

Binary cross entropy from the logit:

`ℓ = max(z, 0) − y·z + log1p(exp(−|z|))`

The reported loss is the mean over a split and leaves out the penalty. A coin flip scores ln 2 ≈ 0.693 nats.

## Backward

For the mean loss of a batch, `∂L/∂z = (σ(z) − y)/B`. The division by B happens here and nowhere else. A smaller final batch divides by its own size.

`δ_j = f′(z_j) · Σ_k W_next[k,j] · δ_next[k]`, `∂L/∂W[j,i] = Σ_s δ_j · a_i`, `∂L/∂b[j] = Σ_s δ_j`

All gradients are computed with the old weights before any weight changes.

## Penalty

The objective adds `(λ/2)·‖W‖²`, so each weight's gradient gains `λ·W`. Biases are not penalized. With Adam this is the coupled form, the same as `weight_decay` in `torch.optim.Adam` and different from AdamW.

## Optimizers

SGD: `w ← w − η·g`

Adam, with β₁ = 0.9, β₂ = 0.999, ε = 1e−8 and t counted from 1:

`m ← β₁m + (1−β₁)g`, `v ← β₂v + (1−β₂)g²`, `m̂ = m/(1−β₁ᵗ)`, `v̂ = v/(1−β₂ᵗ)`, `w ← w − η·m̂/(√v̂ + ε)`

Switching optimizer clears `m`, `v` and `t`. Changing η, λ or batch size keeps them.

## Initial weights

He normal, std `√(2/nIn)`, for ReLU layers. Xavier uniform, bound `√(6/(nIn+nOut))`, otherwise. Biases start at 0.

## Data

Generators share one seed but use separate random streams for position, noise, split, weights and shuffle order, so changing the noise does not move the split. The split keeps class balance. Inputs are centered and scaled with training statistics only.

## What is checked

- Central differences, `h = 1e−5`, on every weight and bias of 32 small networks. The error is `|numeric − exact| / max(1, |numeric| + |exact|)` and must stay under 1e−8. The worst one and its coordinate are in [engine.json](evidence/engine.json).
- Logits, loss, gradients and three SGD and Adam updates against PyTorch in float64, within `1e−12 + 1e−10·|value|`. Eleven cases include inputs near ±1000, a dead ReLU, zero input, batch size one and five hidden layers.
- Exported checkpoints continue bit for bit in the same browser. The documented tolerance is zero, because JSON round-trips Float64 exactly.
