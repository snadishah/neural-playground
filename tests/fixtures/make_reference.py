"""Independent float64 reference values for the engine tests.

Test-only. Run once offline; the JSON output is committed.
    uv run --python 3.12 --with torch --with numpy tests/fixtures/make_reference.py
"""
import json
import pathlib

import torch

torch.set_default_dtype(torch.float64)
ACT = {"relu": torch.relu, "tanh": torch.tanh, "sigmoid": torch.sigmoid, "linear": lambda z: z}


def case(name, hidden, act, batch, seed, l2=0.0, scale=1.0, bias_shift=0.0, zero_input=False, steps=3, lr=0.05):
    gen = torch.Generator().manual_seed(seed)
    sizes = [2, *hidden, 1]
    W = [torch.randn(o, i, generator=gen) * 0.7 for i, o in zip(sizes, sizes[1:])]
    b = [torch.randn(o, generator=gen) * 0.3 + (bias_shift if k < len(hidden) else 0.0) for k, o in enumerate(sizes[1:])]
    X = torch.zeros(batch, 2) if zero_input else torch.randn(batch, 2, generator=gen) * scale
    y = (torch.rand(batch, generator=gen) > 0.5).double()

    def run(params):
        a = X
        for k in range(len(sizes) - 1):
            z = a @ params[2 * k].T + params[2 * k + 1]
            a = z if k == len(sizes) - 2 else ACT[act](z)
        return a[:, 0]

    def fresh():
        out = []
        for w, c in zip(W, b):
            out += [w.clone().requires_grad_(True), c.clone().requires_grad_(True)]
        return out

    flat = lambda ts: [t.detach().flatten().tolist() for t in ts]
    params = fresh()
    logits = run(params)
    loss = torch.nn.functional.binary_cross_entropy_with_logits(logits, y)
    loss.backward()
    result = {
        "name": name, "hidden": hidden, "activation": act, "batch": batch, "l2": l2, "lr": lr, "steps": steps,
        "weights": flat(W), "biases": flat(b), "x": X.flatten().tolist(), "y": y.tolist(),
        "logits": logits.detach().tolist(), "loss": loss.item(),
        "gradW": flat([p.grad for p in params[0::2]]), "gradb": flat([p.grad for p in params[1::2]]),
    }
    for kind in ("sgd", "adam"):
        params = fresh()
        groups = [{"params": params[0::2], "weight_decay": l2}, {"params": params[1::2], "weight_decay": 0.0}]
        opt = torch.optim.SGD(groups, lr=lr) if kind == "sgd" else torch.optim.Adam(groups, lr=lr)
        trail = []
        for _ in range(steps):
            opt.zero_grad()
            torch.nn.functional.binary_cross_entropy_with_logits(run(params), y).backward()
            opt.step()
            trail.append({"W": flat(params[0::2]), "b": flat(params[1::2])})
        result[kind] = trail
    return result


cases = [
    case("linear baseline", [], "linear", 5, 1),
    case("tanh one layer", [3], "tanh", 4, 2),
    case("relu two layers", [4, 3], "relu", 6, 3),
    case("sigmoid two layers with L2", [3, 2], "sigmoid", 5, 4, l2=0.03),
    case("tanh with L2", [4], "tanh", 7, 5, l2=0.1),
    case("inputs near 1000", [3], "relu", 4, 6, scale=1000.0, lr=0.001),
    case("saturated tanh near 1000", [3], "tanh", 4, 7, scale=1000.0),
    case("dead relu", [4], "relu", 4, 8, bias_shift=-50.0),
    case("zero input", [3, 3], "tanh", 3, 9, zero_input=True),
    case("batch of one", [3], "relu", 1, 10),
    case("five hidden layers", [3, 3, 3, 3, 3], "tanh", 4, 11),
]
z = torch.tensor([-1000.0, -999.5, -40.0, -1.0, -1e-9, 0.0, 1e-9, 1.0, 40.0, 999.5, 1000.0])
scalar = []
for target in (0.0, 1.0):
    q = z.clone().requires_grad_(True)
    losses = torch.nn.functional.binary_cross_entropy_with_logits(q, torch.full_like(z, target), reduction="none")
    losses.sum().backward()
    scalar.append({"y": target, "z": z.tolist(), "loss": losses.tolist(), "grad": q.grad.tolist()})

out = pathlib.Path(__file__).with_name("reference.json")
out.write_text(json.dumps({"torch": torch.__version__, "dtype": "float64", "scalar": scalar, "cases": cases}))
print(out, out.stat().st_size, "bytes")
