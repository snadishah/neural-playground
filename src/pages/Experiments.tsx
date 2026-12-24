import type { ReactNode } from 'react';
import { AttentionLab, Convolution } from '../labs/Labs.tsx';
import { LESSONS, type Lesson } from '../lessons/lessons.ts';
import { LessonView } from '../lessons/LessonPanel.tsx';
import { changedKeys } from '../setup/schema.ts';
import { actions, useStore } from '../state/store.ts';
import { Curves } from '../views/Curves.tsx';
import { DotsPreview } from '../views/DemoPictures.tsx';
import { NetworkView } from '../views/NetworkView.tsx';
import { PageHead } from '../views/Run.tsx';
import { Thumbnail } from '../views/SetupPanel.tsx';
import { SurfaceView } from '../views/SurfaceView.tsx';
import { Button } from '../views/ui.tsx';

const TOOLS = [
  { id: 'edges', title: 'How computers see edges', about: 'Draw a small picture and watch a filter find its outline.', View: Convolution },
  { id: 'words', title: 'Which words matter?', about: 'See how a language model decides which words to look at.', View: AttentionLab },
] as const;

const sketch = (inside: ReactNode) => <svg className="sketch" viewBox="0 0 44 44" width="44" height="44" aria-hidden="true">{inside}</svg>;

/** A small picture of what each experiment is about. */
const PICTURES: Record<string, ReactNode> = {
  xor: <Thumbnail dataset="xor" side={44} />,
  relu: sketch(<><path d="M5 30h17L38 8" /><circle cx="13" cy="30" r="4" className="solid" /></>),
  overfit: sketch(<><path d="M5 8c6 20 14 26 34 28" /><path d="M5 10c6 16 10 18 16 18s12-6 18-16" strokeDasharray="4 3" /></>),
  edges: sketch(<><path d="M6 6h32v32H6zM6 16.7h32M6 27.3h32M16.7 6v32M27.3 6v32" /><path d="M6 6h21.3v21.3H6z" className="thick" /></>),
  words: sketch(<><path d="M10 33C10 12 34 12 34 33M10 33c0-12 12-12 12 0" /><path d="M5 38h9M18 38h8M30 38h9" className="thick" /></>),
};

/** Until its first training starts, an experiment shows its own dots instead of an unrelated run. */
function LessonPicture({ lesson }: { lesson: Lesson }) {
  const first = lesson.steps.find((s) => s.kind === 'measure' && typeof s.run === 'object');
  const setup = first?.kind === 'measure' && typeof first.run === 'object' ? first.run.setup : null;
  const waiting = useStore((s) => setup !== null && ((s.prefs.lessons[lesson.id]?.step ?? 0) === 0 || changedKeys(s.setup, setup).some((k) => k === 'dataset' || k === 'n')));
  if (lesson.view === 'network') return <NetworkView bare />;
  return <div className="card">{waiting ? <><p className="scene-status">The dots of this experiment</p><DotsPreview setup={setup!} /></> : <SurfaceView legend />}</div>;
}

export function Experiments() {
  const id = useStore((s) => s.lesson);
  const progress = useStore((s) => s.prefs.lessons);
  const lesson = LESSONS.find((l) => l.id === id);
  const tool = TOOLS.find((t) => t.id === id);
  const leave = () => {
    actions.closeTrace();
    actions.set({ lesson: null });
    window.scrollTo(0, 0);
  };
  const open = (next: string) => {
    actions.set({ lesson: next, metric: next === 'overfit' ? 'loss' : 'accuracy' });
    window.scrollTo(0, 0);
  };
  const back = <Button icon="previous" onClick={leave}>All experiments</Button>;

  if (lesson) {
    return (
      <>
        <PageHead title={lesson.title} action={back}>{lesson.question}</PageHead>
        <div className="split">
          <LessonPicture lesson={lesson} />
          <LessonView key={lesson.id} lesson={lesson} />
        </div>
        {lesson.id === 'overfit' && <Curves />}
      </>
    );
  }
  if (tool) return <><PageHead title={tool.title} action={back}>{tool.about}</PageHead><tool.View /></>;

  return (
    <>
      <PageHead title="Experiments">Each one asks you a question. You make a guess, press a button, and see if you were right.</PageHead>
      <section className="group" aria-labelledby="group-guided">
        <h3 id="group-guided">Guess and test</h3>
        <p className="note">Every step is explained. The network you see is really being trained. Your current run is saved first.</p>
        <ul className="choices">
          {LESSONS.map((l) => {
            const p = progress[l.id];
            return (
              <li key={l.id}>
                <button type="button" onClick={() => open(l.id)}>
                  <span className="picture">{PICTURES[l.id]}</span>
                  <strong>{l.title}</strong>
                  <span>{l.question}</span>
                  <span className="note">{p?.done ? 'Finished' : p && p.step > 0 ? `Step ${p.step + 1} of ${l.steps.length}` : `About ${l.minutes} minutes`}</span>
                </button>
              </li>
            );
          })}
        </ul>
        {Object.keys(progress).length > 0 && <Button look="quiet" className="start" onClick={actions.resetLessons}>Clear my progress</Button>}
      </section>
      <section className="group" aria-labelledby="group-tools">
        <h3 id="group-tools">Try it by hand</h3>
        <p className="note">Two ideas behind photo apps and chatbots, small enough to check yourself.</p>
        <ul className="choices">
          {TOOLS.map((t) => (
            <li key={t.id}><button type="button" onClick={() => open(t.id)}><span className="picture">{PICTURES[t.id]}</span><strong>{t.title}</strong><span>{t.about}</span></button></li>
          ))}
        </ul>
      </section>
    </>
  );
}
