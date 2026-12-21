import { useState } from 'react';
import { DEFAULT_PREFS, type LessonProgress } from '../records/prefs.ts';
import { actions, useStore, type State } from '../state/store.ts';
import { Button, Icon } from '../views/ui.tsx';
import { inactiveUnits, LESSONS, type Lesson, type LessonStep } from './lessons.ts';

const FRESH: LessonProgress = { step: 0, answers: {}, done: false };

function untilPhase(phase: State['phase']): Promise<void> {
  if (useStore.getState().phase === phase && useStore.getState().frame) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = useStore.subscribe((s) => {
      if (s.phase !== phase || !s.frame) return;
      stop();
      resolve();
    });
  });
}

type Measure = Extract<LessonStep, { kind: 'measure' }>;

async function perform({ run }: Measure): Promise<void> {
  if (run === 'pin') return actions.pinBaseline();
  if (run === 'find-inactive') {
    const unit = inactiveUnits(useStore.getState())[0];
    if (!unit) return;
    actions.selectUnit(unit);
    actions.selectWeight({ ...unit, i: 0 });
    actions.openTrace();
    actions.goToFrame(6);
    return;
  }
  await actions.startNew(run.setup);
  await untilPhase('idle');
  actions.setPanel('curves');
  actions.train(run.until);
}

export function LessonPanel() {
  const id = useStore((s) => s.lesson);
  const lesson = LESSONS.find((l) => l.id === id);
  return lesson ? <LessonView key={lesson.id} lesson={lesson} /> : <LessonList />;
}

function LessonList() {
  const progress = useStore((s) => s.prefs.lessons);
  return (
    <div className="lessons">
      <h2>Experiments</h2>
      <p className="note">Make a prediction, then measure it. Every check reads the network you just trained.</p>
      <ul>
        {LESSONS.map((l) => {
          const p = progress[l.id];
          return (
            <li key={l.id}>
              <button type="button" className="lesson-card" onClick={() => actions.set({ lesson: l.id })}>
                <strong>{l.title}</strong>
                <span>{l.question}</span>
                <span className="note">{p?.done ? 'Completed' : p && p.step > 0 ? `Step ${p.step + 1} of ${l.steps.length}` : `About ${l.minutes} minutes`}</span>
              </button>
            </li>
          );
        })}
      </ul>
      <Button look="quiet" disabled={Object.keys(progress).length === 0} why="No progress to clear" onClick={actions.resetLessons}>Reset lesson progress</Button>
    </div>
  );
}

function LessonView({ lesson }: { lesson: Lesson }) {
  const progress = useStore((s) => s.prefs.lessons[lesson.id]) ?? DEFAULT_PREFS.lessons[lesson.id] ?? FRESH;
  const at = Math.min(progress.step, lesson.steps.length - 1);
  const step = lesson.steps[at]!;
  const save = (patch: Partial<LessonProgress>) => actions.setLesson(lesson.id, { ...progress, ...patch });
  const go = (next: number) => save({ step: next, done: progress.done || next === lesson.steps.length - 1 });
  return (
    <div className="lesson">
      <Button look="quiet" icon="previous" className="back" onClick={() => actions.set({ lesson: null })}>All experiments</Button>
      <h2>{lesson.title}</h2>
      <p className="note" data-testid="lesson-step">Step {at + 1} of {lesson.steps.length}</p>
      {step.kind === 'predict' && (
        <Predict step={step} chosen={progress.answers[at]} onChoose={(answer) => save({ answers: { ...progress.answers, [at]: answer } })} onNext={() => go(at + 1)} />
      )}
      {step.kind === 'measure' && <MeasureStep key={at} step={step} onNext={() => go(at + 1)} />}
      {step.kind === 'explain' && <Conclusion lesson={lesson} step={step} progress={progress} onRestart={() => save({ step: 0, answers: {} })} />}
      {at > 0 && step.kind !== 'explain' && <Button look="quiet" onClick={() => go(at - 1)}>Previous step</Button>}
    </div>
  );
}

function Predict({ step, chosen, onChoose, onNext }: {
  step: Extract<LessonStep, { kind: 'predict' }>; chosen: string | undefined; onChoose: (id: string) => void; onNext: () => void;
}) {
  return (
    <>
      <fieldset className="predict">
        <legend className="prose">{step.prompt}</legend>
        {step.options.map((o) => (
          <label key={o.id}><input type="radio" name="prediction" value={o.id} checked={chosen === o.id} onChange={() => onChoose(o.id)} /><span>{o.text}</span></label>
        ))}
      </fieldset>
      <Button look="primary" disabled={!chosen} why="Choose a prediction first" onClick={onNext}>Test my prediction</Button>
      {!chosen && <p className="note">Choose one. You will see how it holds up at the end.</p>}
    </>
  );
}

function MeasureStep({ step, onNext }: { step: Measure; onNext: () => void }) {
  const ok = useStore((s) => step.check(s).ok);
  const measured = useStore((s) => step.check(s).measured);
  const busy = useStore((s) => s.phase === 'training');
  const [hints, setHints] = useState(0);
  // Once measured, the step stays passed even if the learner explores afterward.
  const [passed, setPassed] = useState<string | null>(null);
  if (ok && passed === null) setPassed(measured);
  return (
    <>
      <p className="prose">{step.prompt}</p>
      <Button look={passed ? 'plain' : 'primary'} disabled={busy} why="Training is running" onClick={() => void perform(step)}>{step.action}</Button>
      <p className={`check-line ${passed ? 'ok' : ''}`} role="status" data-testid="lesson-check">
        {passed && <Icon name="check" />}<span>{passed ?? measured}</span>
      </p>
      {step.hints.slice(0, hints).map((h) => <p key={h} className="hint prose">{h}</p>)}
      {hints < step.hints.length && <Button look="quiet" icon="help" onClick={() => setHints(hints + 1)}>{hints === 0 ? 'Show a hint' : 'Another hint'}</Button>}
      <Button look={passed ? 'primary' : 'plain'} disabled={!passed} why="Finish the measurement first" onClick={onNext}>Next step</Button>
    </>
  );
}

function Conclusion({ lesson, step, progress, onRestart }: {
  lesson: Lesson; step: Extract<LessonStep, { kind: 'explain' }>; progress: LessonProgress; onRestart: () => void;
}) {
  const guess = lesson.steps[0]!;
  const right = guess.kind === 'predict' && progress.answers[0] === guess.answer;
  const text = guess.kind === 'predict' ? guess.options.find((o) => o.id === guess.answer)!.text : '';
  return (
    <>
      <p className={`check-line ${right ? 'ok' : ''}`}><Icon name={right ? 'check' : 'alert'} /><span>{right ? 'Your prediction held up.' : `The measurement went the other way. The answer was “${text}”.`}</span></p>
      {step.text.map((t) => <p key={t} className="prose">{t}</p>)}
      <Button look="primary" onClick={() => actions.set({ lesson: null })}>Choose another experiment</Button>
      <Button look="quiet" onClick={onRestart}>Start this one again</Button>
    </>
  );
}
