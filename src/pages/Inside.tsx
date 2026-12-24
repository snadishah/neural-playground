import { useStore } from '../state/store.ts';
import { Inspector, NetworkView } from '../views/NetworkView.tsx';
import { PageHead, TrainButton } from '../views/Run.tsx';
import { SurfaceView } from '../views/SurfaceView.tsx';

export function Inside() {
  const unit = useStore((s) => s.unit);
  return (
    <>
      <PageHead title="Look inside" action={<TrainButton />}>
        Each square is a neuron, and its picture shows what that neuron has learned to look for. Press Train and watch the pictures take shape.
      </PageHead>
      <div className="split wide-left">
        <NetworkView />
        <aside className="card" aria-label="The chosen neuron">
          <SurfaceView title="What the chosen neuron says" />
          {unit
            ? <Inspector />
            : <p className="ask note">This is the answer of the whole network. Press a square to see what that one neuron says.</p>}
        </aside>
      </div>
    </>
  );
}
