// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

beforeEach(() => {
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

const { NumberField, Toaster } = await import('../../src/views/ui.tsx');
const { StepButtons, TrainButton } = await import('../../src/views/Run.tsx');
const { Dialogs } = await import('../../src/views/dialogs.tsx');
const { actions, useStore } = await import('../../src/state/store.ts');
const linear = { toSlider: (x: number) => x, fromSlider: (x: number) => x, min: 0, max: 10, step: 1 };

describe('NumberField', () => {
  const setup = (props = {}) => {
    const onCommit = vi.fn();
    render(<NumberField label="Points" value={5} limits={{ min: 1, max: 10 }} scale={linear as never} integer onCommit={onCommit} {...props} />);
    return { onCommit, input: screen.getByRole('textbox') as HTMLInputElement };
  };
  test('commits on Enter and on blur, not while typing', () => {
    const { onCommit, input } = setup();
    fireEvent.change(input, { target: { value: '7' } });
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onCommit).toHaveBeenLastCalledWith(7);
    fireEvent.change(input, { target: { value: '8' } });
    fireEvent.blur(input);
    expect(onCommit).toHaveBeenLastCalledWith(8);
  });
  test('Enter never reaches whatever the commit opens', () => {
    const { input } = setup();
    fireEvent.change(input, { target: { value: '7' } });
    expect(fireEvent.keyDown(input, { key: 'Enter' })).toBe(false); // default prevented
  });
  test('keeps invalid text, explains it, and Escape restores', () => {
    const { onCommit, input } = setup();
    for (const bad of ['0', '11', '2.5', 'x', '1e999']) {
      fireEvent.change(input, { target: { value: bad } });
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(input.getAttribute('aria-invalid')).toBe('true');
      expect(input.value).toBe(bad);
    }
    expect(onCommit).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Escape' });
    expect([input.value, input.getAttribute('aria-invalid')]).toEqual(['5', 'false']);
  });
});

describe('run buttons', () => {
  test.each([
    ['starting', { Train: true, 'One small step': true, 'One full round': true, 'Start over': true }],
    ['idle', { Train: false, 'One small step': false, 'One full round': false, 'Start over': true }],
    ['training', { Pause: false, 'One small step': true, 'One full round': true }],
    ['halted', { Train: true, 'One small step': true, 'One full round': true, 'Start over': false }],
    ['crashed', { Train: true, 'One small step': true, 'One full round': true, 'Start over': true }],
  ] as const)('%s', (phase, expected) => {
    useStore.setState({ phase, frame: null });
    render(<><TrainButton /><StepButtons /></>);
    for (const [name, disabled] of Object.entries(expected)) {
      expect(screen.getByRole('button', { name }).getAttribute('aria-disabled'), name).toBe(String(disabled));
    }
  });
  test('an unavailable button does nothing when clicked', () => {
    const step = vi.spyOn(actions, 'step').mockImplementation(() => {});
    useStore.setState({ phase: 'training' });
    render(<><TrainButton /><StepButtons /></>);
    fireEvent.click(screen.getByRole('button', { name: 'One small step' }));
    expect(step).not.toHaveBeenCalled();
    step.mockRestore();
  });
});

describe('Toaster', () => {
  const show = (toast: object | null) => act(() => useStore.setState({ toast: toast as never }));
  test('information leaves on its own, errors stay', () => {
    vi.useFakeTimers();
    render(<Toaster />);
    show({ id: 1, text: 'Copied.', tone: 'info' });
    act(() => vi.advanceTimersByTime(7000));
    expect(useStore.getState().toast).toBeNull();
    show({ id: 2, text: 'Broken.', tone: 'error' });
    act(() => vi.advanceTimersByTime(60_000));
    expect(useStore.getState().toast).not.toBeNull();
    show(null);
  });
});

describe('dialogs', () => {
  test('the new-run dialog lists each change and starts only once', () => {
    const { setup } = useStore.getState();
    const start = vi.spyOn(actions, 'startNew').mockReturnValue(new Promise(() => {}));
    useStore.setState({ proposal: { next: { ...setup, dataset: 'xor', seed: 7 }, changed: ['dataset', 'seed'] } });
    render(<Dialogs />);
    expect(screen.getAllByRole('listitem').map((l) => l.textContent)).toEqual(['PatternMoons → Corners', 'Shuffle number42 → 7']);
    const go = screen.getByRole('button', { name: 'Save it and start new' });
    fireEvent.click(go);
    fireEvent.click(go);
    expect(start).toHaveBeenCalledTimes(1);
    start.mockRestore();
    useStore.setState({ proposal: null });
  });
});
