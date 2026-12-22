/** One row of docs/control-matrix.md. `name` is matched against the accessible name found in the running app. */
export interface Control {
  readonly surface: string;
  readonly role: string;
  readonly name: RegExp;
  readonly label: string;
  readonly given: string;
  readonly input: string;
  readonly visible: string;
  readonly consequence: string;
  readonly tests: readonly string[];
}

const c = (surface: string, role: string, name: RegExp, label: string, given: string, input: string, visible: string, consequence: string, ...tests: string[]): Control =>
  ({ surface, role, name, label, given, input, visible, consequence, tests });

export const CONTROLS: readonly Control[] = [
  c('Page', 'link', /^Skip to the experiment$/, 'Skip to the experiment', 'Page loaded', 'Tab, Enter', 'Link appears on focus', 'Focus moves to the main area', 'SKP1'),
  c('Top bar', 'button', /^Train$/, 'Train', 'Idle or paused', 'Click, Space', 'Label becomes Pause, loss and surface move', 'Worker steps increase', 'J1', 'KEY1', 'SCR1'),
  c('Top bar', 'button', /^Pause$/, 'Pause', 'Training', 'Click, Space', 'All numbers freeze', 'Step and weights stay identical', 'J1', 'J2', 'KEY1'),
  c('Top bar', 'button', /^Step batch$/, 'Step batch', 'Idle or paused', 'Click, double-click, S', 'Epoch and loss update', 'Exactly one update per click', 'RUN1', 'KEY1'),
  c('Top bar', 'button', /^Step epoch$/, 'Step epoch', 'Idle or paused', 'Click, E', 'Epoch reads a whole number', 'Ends on the epoch boundary', 'RUN2', 'KEY1'),
  c('Top bar', 'button', /^Reset$/, 'Reset', 'Progress exists', 'Click', 'Epoch returns to 0, Undo offered', 'Weights equal the seeded start', 'RUN4', 'J3'),
  c('Top bar', 'button', /^Share setup$/, 'Share setup', 'Any', 'Click', 'Copied message, or a dialog with the link', 'Clipboard holds a link that rebuilds the setup', 'SHR1', 'SHR2'),
  c('Top bar', 'button', /^Saved runs$/, 'Runs', 'Any', 'Click', 'Saved runs dialog opens', 'None', 'RNS1'),
  c('Top bar', 'button', /^Labs$/, 'Labs', 'Any', 'Click', 'Labs dialog opens', 'None', 'LAB1'),
  c('Top bar', 'button', /^Help and data$/, 'Help', 'Any', 'Click, ?', 'Help dialog opens, focus returns on close', 'None', 'HLP1', 'KEY1'),
  c('Top bar', 'button', /^Theme: /, 'Theme', 'Any', 'Click', 'Light, dark and automatic palettes', 'Choice survives reload', 'THM1', 'PER1'),
  c('Top bar', 'button', /^Menu$/, 'Menu', 'Under 760 px', 'Click', 'Menu sheet lists every tool', 'None', 'SCR2'),

  c('Top bar', 'button', /^Experiments$/, 'Experiments', 'Any', 'Click', 'Experiments open beside the stage, or in a drawer', 'None', 'LSN1', 'SCR4'),
  c('Experiments', 'button', /^Close Experiments$/, 'Close', 'Open', 'Click, Escape', 'Panel closes', 'None', 'INV1'),
  c('Top bar', 'button', /^Hide tips$/, 'Hide tips', 'A tip is shown', 'Click', 'Tips leave until Help turns them back on', 'Choice survives reload', 'TIP1'),
  c('Setup', 'button', /^(Data|Network|Learning) /, 'Data, Network, Learning', '760 px and wider', 'Click, Escape, click outside', 'A panel with its controls, and a one-line summary', 'Focus moves back to the button on Escape', 'POP1'),
  c('Setup', 'radio', /^(Moons|XOR|Circles|Blobs|Spirals)$/, 'Dataset (all five)', 'No progress', 'Click', 'New points and surface', 'Worker reports the dataset', 'SET1'),
  c('Setup', 'textbox', /^Seed$/, 'Seed', 'No progress', 'Type, Enter', 'Seed readout and points change', 'Worker reports the seed', 'SET2'),
  c('Setup', 'button', /^Random seed$/, 'Random seed', 'No progress', 'Click', 'New seed shown', 'Worker reports a new seed', 'SET2'),
  c('Setup', 'textbox', /^(Points|Noise|Training share|Learning rate|Batch size|L2 penalty)$/, 'Number fields (all six)', 'Any', 'Type, Enter, Escape', 'Value applied, or an inline error', 'Worker reports the value, invalid input changes nothing', 'SET3', 'SET4'),
  c('Setup', 'slider', / slider$/, 'Sliders (all six)', 'Any', 'Arrow keys, Home', 'Field follows the slider', 'Worker reports the value', 'SET3'),
  c('Setup', 'button', /^(More|Fewer) units in layer \d$/, 'Units − and +', '1 to 32 units', 'Click', 'Count and parameters change', 'Only that layer changes, limits hold', 'SET5', 'SET6'),
  c('Setup', 'button', /^Remove layer \d$/, 'Remove layer', '1 to 5 layers', 'Click', 'Layer disappears', 'That layer is removed, zero layers is valid', 'SET5'),
  c('Setup', 'button', /^Add layer$/, 'Add layer', 'Under 5 layers', 'Click', 'Layer appears, disabled at 5', 'Worker reports the new shape', 'SET5'),
  c('Setup', 'combobox', /^Activation$/, 'Activation (all four)', 'No progress', 'Select', 'Diagram and surface change', 'Worker reports the activation', 'SET7'),
  c('Setup', 'radio', /^(SGD|Adam)$/, 'Optimizer', 'Any', 'Click', 'Chart marks the change', 'Moments reset, run continues', 'SET8'),
  c('Setup', 'combobox', /^Speed$/, 'Speed (all three)', 'Any', 'Select', 'Training visibly faster or slower', 'Measured epochs per second within bounds', 'SET9'),
  c('Setup', 'button', /^Setup$/, 'Open setup', 'Under 760 px', 'Click', 'Sheet opens', 'Edits reach the worker', 'SCR1'),
  c('Setup', 'button', /^Close Setup$/, 'Close setup', 'Sheet open', 'Click', 'Sheet closes', 'None', 'SCR1'),
  c('New run dialog', 'button', /^Keep current run$/, 'Keep current run', 'Structural change after progress', 'Click, Escape', 'Dialog closes, controls revert', 'Run untouched', 'SET10'),
  c('New run dialog', 'button', /^Save and start new$/, 'Save and start new', 'Structural change after progress', 'Double-click', 'New run at epoch 0', 'Old run saved once at its step', 'SET10', 'RNS1'),
  c('New run dialog', 'button', /^Close Start a new run\?$/, 'Close', 'Dialog open', 'Click, Escape', 'Same as Keep current run', 'Run untouched', 'SET10'),

  c('Surface', 'application', /^Decision surface\./, 'Plot (pointer)', 'Any', 'Click, drag, Ctrl+wheel, hover', 'Nearest point selected, view moves, readout shown', 'Point index matches after zoom, drag, resize, scroll', 'SUR4', 'SUR5'),
  c('Surface', 'application', /^Decision surface\./, 'Plot (keyboard)', 'Focused', 'Arrows, + − 0, Escape', 'View pans, zooms, fits, selection clears', 'View state changes exactly', 'SUR3'),
  c('Surface', 'checkbox', /^(Training|Validation)$/, 'Point layers', 'Any', 'Click', 'Points hide', 'Hidden points cannot be picked', 'SUR1'),
  c('Surface', 'button', /^(Zoom in|Zoom out|Fit all points)$/, 'Zoom and fit', 'Any', 'Click', 'View changes, surface refines', 'New domain computed by the worker', 'SUR2'),
  c('Surface', 'radio', /^(Flat|3D)$/, 'Flat and 3D', 'Any', 'Click', 'The map tilts into a landscape, or back', 'Same surface, height is the probability', 'REL1'),
  c('Surface', 'application', /^3D probability landscape\./, 'Landscape', '3D', 'Drag, click, arrows, + − 0, Escape', 'Camera turns, point selected', 'Clicked point is the one under the pointer', 'REL1'),
  c('Timeline', 'slider', /^Rewind training$/, 'Rewind', 'Paused, or training', 'Drag, arrows, Home, End', 'Map, units, weights and numbers from that step', 'Weights equal the ones recorded at that step', 'RWD1', 'RWD2'),
  c('Timeline', 'button', /^(Replay training|Stop replay)$/, 'Replay', 'Paused with progress', 'Click', 'Saved steps play from start to end', 'Run untouched', 'RWD3'),
  c('Timeline', 'button', /^Back to newest$/, 'Back to newest', 'Earlier step on show', 'Click', 'Newest state returns', 'Weights equal the newest', 'RWD1'),
  c('Points', 'combobox', /^Which points to step through$/, 'Point filter', 'Any', 'Select', 'Match count updates', 'Arrows use the filtered list', 'PNT1', 'PNT2'),
  c('Points', 'button', /^(Previous|Next) point$/, 'Previous and next point', 'Any', 'Click, [ and ]', 'Point line updates', 'First, second and last index, wraps', 'PNT1', 'KEY1'),
  c('Points', 'button', /^List$/, 'List', 'Any', 'Click', 'All points dialog', 'Focus returns on close', 'PNT2'),
  c('Points', 'button', /^(Previous|Next) page$/, 'List pages', 'List open', 'Click', 'Next 50 rows', 'Disabled at both ends', 'PNT2'),
  c('Points', 'button', /^Select point \d+$/, 'Select point (rows 0, 75, 239, filtered)', 'List open', 'Click', 'Dialog closes, point shown', 'The clicked index is selected', 'PNT2'),
  c('Points', 'button', /^Close All points$/, 'Close', 'List open', 'Click, Escape', 'Dialog closes', 'None', 'A11Y1'),

  c('Network', 'radio', /^(Diagram|Table)$/, 'Network view', 'Any', 'Click', 'Same units as diagram or table', 'Selection kept', 'NET3'),
  c('Network', 'button', /^(Layer \d, unit \d+|Output unit)(, mean activation| activation|,|$)/, 'Units', 'Any', 'Hover, click, arrows, Enter', 'Map shows that unit, inspector shows exact values', 'Unit selected or cleared', 'NET1', 'NET3', 'NET4'),
  c('Network', 'pointer', /^Weight line$/, 'Weight line', 'Diagram', 'Hover, click', 'Exact weight shown', 'Weight and target unit selected', 'NET2'),
  c('Network', 'combobox', /^Weight from$/, 'Weight from', 'Unit selected', 'Select', 'Exact incoming weight', 'Matches the worker value', 'NET1', 'NET3'),
  c('Network', 'button', /^Done$/, 'Done', 'Unit selected', 'Click', 'Legend returns', 'Selection cleared', 'NET1'),
  c('Network', 'button', /^Trace this weight$/, 'Trace this weight', 'Unit selected', 'Click', 'Trace opens on that weight', 'Traced weight is the chosen one', 'NET3'),

  c('Results', 'radio', /^(Learning curve|Compare runs)$/, 'Results tabs', 'Any', 'Click', 'Panel changes', 'None', 'CMP1'),
  c('Curves', 'radio', /^(Loss|Accuracy|Gradient)$/, 'Chart selector', 'Any', 'Click', 'Curve, unit and summary change', 'None', 'CRV1'),
  c('Curves', 'checkbox', /^(Training|Validation|Baseline)( |$)/, 'Legend filters', 'Any', 'Click', 'Line disappears and returns', 'None', 'CRV1', 'CMP1'),
  c('Curves', 'checkbox', /^Log scale$/, 'Log scale', 'Loss or gradient', 'Click', 'Axis becomes logarithmic', 'None', 'CRV1'),
  c('Curves', 'pointer', /^Learning curves\./, 'Chart', 'Some history', 'Hover, arrows, Home, End, Escape', 'Tooltip with exact values, drag rewinds', 'None', 'CRV1', 'RWD2'),

  c('Trace', 'button', /^(Trace|Close trace)$/, 'Trace and Close trace', 'Not halted', 'Click, T', 'Frozen trace opens or closes', 'Weights untouched', 'J1', 'KEY1', 'TRC2', 'TRC5'),
  c('Trace', 'button', /^Close trace panel$/, 'Close', 'Trace open', 'Click', 'Trace closes', 'Weights untouched', 'MTH1'),
  c('Trace', 'checkbox', /^Show the math$/, 'Show the math', 'Trace open', 'Click', 'Formula, numbers and ledger', 'Choice survives reload', 'MTH1', 'TRC1'),
  c('Trace', 'button', /^[1-8] ?(Inputs|Weighted sum|Activation|Prediction|Loss|Backward|Batch gradient|Update)$/, 'Trace steps (all eight)', 'Trace open', 'Click', 'Formula with this state’s numbers', 'Weights and step untouched', 'TRC1'),
  c('Trace', 'button', /^(Back|Forward)$/, 'Back and Forward', 'Trace open', 'Click, comma and period', 'Previous or next step', 'Weights and step untouched', 'TRC1', 'KEY1'),
  c('Trace', 'combobox', /^(From|To unit|In layer)$/, 'Traced weight', 'Trace open', 'Select', 'Numbers and path change', 'New weight equals the engine prediction', 'TRC2'),
  c('Trace', 'button', /^Apply one batch$/, 'Apply one batch', 'Trace current', 'Click', 'Verified, all parameters match', 'One update, weights equal the prediction', 'J1', 'TRC4', 'SCR1'),
  c('Trace', 'button', /^Trace step \d+$/, 'Trace step N', 'Trace is stale', 'Click', 'Trace moves to the current step', 'New frozen state', 'TRC2'),

  c('Compare', 'button', /^(Pin this run as baseline|Pin current)$/, 'Pin', 'Run has progress', 'Click', 'Comparison table and boundaries', 'Baseline stored as a copy', 'CMP1', 'PER1'),
  c('Compare', 'button', /^Unpin$/, 'Unpin', 'Baseline pinned', 'Click', 'Empty state returns', 'Baseline cleared', 'CMP1'),
  c('Compare', 'button', /^Choose a saved run$/, 'Choose a saved run', 'No baseline', 'Click', 'Saved runs dialog', 'None', 'CMP1'),

  c('Saved runs', 'button', /^Open /, 'Open (first, middle, last)', 'Runs exist', 'Click', 'That run appears', 'Seed and step of the clicked run', 'RNS1'),
  c('Saved runs', 'button', /^Pin (?!this|current)/, 'Pin', 'Runs exist', 'Click', 'Baseline tag', 'That run is the baseline', 'RNS1'),
  c('Saved runs', 'button', /^Export (?!current|totals)/, 'Export row', 'Runs exist', 'Click', 'File downloads', 'JSON holds that run', 'RNS2'),
  c('Saved runs', 'button', /^Delete (?!all|every)/, 'Delete', 'Runs exist', 'Click', 'Row leaves, Undo offered', 'Only that run is removed', 'RNS1'),
  c('Saved runs', 'button', /^Export current$/, 'Export current', 'Engine ready', 'Click', 'File downloads', 'Weights, moments, cursor and split match', 'RNS2'),
  c('Saved runs', 'button', /^Import checkpoint$/, 'Import checkpoint', 'Any', 'Choose a file', 'Run opens, or the reason it was refused', 'Continues bit for bit, bad files change nothing', 'RNS2', 'RNS3'),
  c('Saved runs', 'button', /^Checkpoint file$/, 'Checkpoint file (hidden input)', 'Any', 'File', 'Same as Import checkpoint', 'Same as Import checkpoint', 'RNS3'),
  c('Saved runs', 'button', /^Close Saved runs$/, 'Close', 'Open', 'Click, Escape', 'Dialog closes', 'None', 'RNS1'),
  c('Share dialog', 'textbox', /^Setup link$/, 'Setup link', 'Clipboard refused', 'Focus', 'Link selected', 'Link holds the setup', 'SHR2'),
  c('Share dialog', 'button', /^Try copying again$/, 'Try copying again', 'Clipboard refused', 'Click', 'Copied message', 'Link copied', 'SHR2'),
  c('Share dialog', 'button', /^Close Share setup$/, 'Close', 'Open', 'Click, Escape', 'Dialog closes', 'None', 'INV1'),

  c('Help', 'checkbox', /^Use single-key shortcuts$/, 'Shortcut switch', 'Any', 'Click', 'Unchecked', 'Keys do nothing', 'HLP1'),
  c('Help', 'checkbox', /^Show tips along the top$/, 'Tips switch', 'Any', 'Click', 'Tips return', 'Choice survives reload', 'TIP1'),
  c('Help', 'button', /^Export totals$/, 'Export totals', 'Any', 'Click', 'File downloads', 'Four counts, nothing else', 'HLP1'),
  c('Help', 'button', /^Reset totals$/, 'Reset totals', 'Any', 'Click', 'Counts read 0', 'Counters cleared', 'HLP1'),
  c('Help', 'button', /^Delete all local data$/, 'Delete all local data', 'Any', 'Click', 'Confirmation appears', 'Nothing yet', 'HLP2'),
  c('Help', 'button', /^(Delete everything|Keep my data)$/, 'Confirm or keep', 'Confirming', 'Click', 'Fresh state, or unchanged', 'Runs erased and still gone after reload', 'HLP2'),
  c('Help', 'button', /^Close Help and data$/, 'Close', 'Open', 'Click, Escape', 'Dialog closes', 'Focus returns', 'HLP1'),

  c('Experiments', 'button', /^(One straight line|The unit that|Memorizing the)/, 'Experiment (all three)', 'List', 'Click', 'Experiment opens where it was left', 'None', 'LSN1', 'LSN2'),
  c('Experiments', 'radio', /^(Never more than half|About three quarters|All of them|The next batches pull it back|It gets no gradient and stays off|It starts sending negative values|Fall along with training loss|Fall, then climb|Stay flat)$/, 'Prediction', 'Step 1', 'Click', 'Choice marked', 'Kept after reload', 'LSN1', 'LSN2'),
  c('Experiments', 'button', /^Test my prediction$/, 'Test my prediction', 'Choice made', 'Click', 'Step 2', 'Answer stored', 'LSN1'),
  c('Experiments', 'button', /^(Show a hint|Another hint)$/, 'Hints', 'Measure step', 'Click', 'Hint text', 'None', 'LSN1', 'LSN2'),
  c('Experiments', 'button', /^(Train the linear model|Pin as baseline|Add 4 tanh units and train|Train with learning rate (3|0\.03)|Show me one|Train for 200 epochs|Add an L2 penalty and train)$/, 'Lesson action (all)', 'Measure step', 'Click', 'Real run and its measured result', 'Next unlocks only when the check passes', 'LSN1'),
  c('Experiments', 'button', /^(Next step|Previous step)$/, 'Next and Previous step', 'Lesson open', 'Click', 'Step changes', 'Progress stored', 'LSN1', 'LSN2'),
  c('Experiments', 'button', /^(All experiments|Choose another experiment)$/, 'Back to list', 'Lesson open', 'Click', 'List with progress', 'None', 'LSN1', 'LSN2'),
  c('Experiments', 'button', /^Start this one again$/, 'Start this one again', 'Lesson completed', 'Click', 'Step 1', 'Completion is not counted twice', 'LSN1'),
  c('Experiments', 'button', /^Reset lesson progress$/, 'Reset lesson progress', 'Some progress', 'Click', 'Lessons read as new', 'Progress cleared', 'LSN2'),

  c('Labs', 'radio', /^(Convolution|Attention)$/, 'Lab tabs', 'Labs open', 'Click', 'Lab changes', 'None', 'LAB2'),
  c('Labs', 'button', /^Pixel row \d, column \d/, 'Pixels (49)', 'Convolution', 'Click', 'Pixel flips, output updates', 'Working shows the new sum', 'LAB1'),
  c('Labs', 'textbox', /^Kernel row \d, column \d$/, 'Kernel cells (9)', 'Convolution', 'Type', 'Output updates, invalid text flagged', 'Last valid value kept', 'LAB1'),
  c('Labs', 'combobox', /^Preset$/, 'Kernel preset', 'Convolution', 'Select', 'Kernel changes', 'Output recomputed', 'LAB1'),
  c('Labs', 'button', /^Output row \d, column \d/, 'Output cells (25)', 'Convolution', 'Click', 'Window moves, sum written out', 'Sum matches a hand calculation', 'LAB1'),
  c('Labs', 'button', /^Restore example$/, 'Restore example', 'Either lab', 'Click', 'Original example', 'Values restored', 'LAB1', 'LAB2'),
  c('Labs', 'textbox', /^[QKV], (the|cat|sat|down), component \d$/, 'Vector cells (24)', 'Attention', 'Type', 'Weights update', 'Rows still sum to 1', 'LAB2'),
  c('Labs', 'checkbox', /^(Divide by √d|Hide later words)$/, 'Scale and mask', 'Attention', 'Click', 'Weights update', 'Masked weights are 0, rows sum to 1', 'LAB2'),
  c('Labs', 'button', /^(the|cat|sat|down)$/, 'Word row', 'Attention', 'Click', 'Working for that word', 'None', 'LAB2'),
  c('Labs', 'button', /^Close Labs$/, 'Close', 'Open', 'Click, Escape', 'Dialog closes', 'None', 'A11Y1'),

  c('Messages', 'button', /^Dismiss message$/, 'Dismiss message', 'Message shown', 'Click', 'Message leaves', 'Open dialog stays open', 'MSG1', 'RNS3'),
  c('Messages', 'button', /^Undo (reset|delete)$/, 'Undo', 'After Reset or Delete', 'Click', 'Previous state returns', 'Weights or record restored', 'RUN4', 'RNS1'),
  c('Fault', 'button', /^Restore step \d+$/, 'Restore step N', 'Training diverged', 'Click', 'Finite state shown', 'Loss is finite', 'FLT1'),
  c('Fault', 'button', /^Load the default setup$/, 'Load the default setup', 'Training diverged', 'Click', 'Default experiment', 'Setup replaced', 'FLT1'),
  c('Fault', 'button', /^Restart engine$/, 'Restart engine', 'Worker crashed', 'Click', 'Run continues', 'Weights equal the saved run', 'FLT2'),
  c('Menu', 'button', /^Close Menu$/, 'Close', 'Menu open', 'Click, Escape', 'Menu closes', 'None', 'INV1'),
];
