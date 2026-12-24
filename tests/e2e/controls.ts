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
  c('Every page', 'link', /^Skip to the page$/, 'Skip to the page', 'Page loaded', 'Tab, Enter', 'Link appears on focus', 'Focus moves to the main area', 'SKP1'),
  c('Every page', 'link', /^(Start here|Train|Look inside|Follow a dot|Change it|Experiments|Compare)$/, 'Tabs (all seven)', 'Any', 'Click, Back button', 'That page opens and says what it is for', 'Address and title follow', 'TAB1', 'SCR1'),
  c('Every page', 'button', /^Help$/, 'Help', 'Any', 'Click, ?', 'Help opens, focus returns on close', 'None', 'HLP1', 'KEY1'),
  c('Every page', 'button', /^Colors: /, 'Colors', 'Any', 'Click', 'Light, dark and automatic palettes', 'Choice survives reload', 'THM1', 'PER1'),

  c('Start here', 'button', /^(Back|Next)$/, 'Back and Next', 'Introduction, or following a dot', 'Click, comma and period', 'Previous or next idea, focus on its title', 'Weights and step untouched', 'INT1', 'TRC1', 'KEY1'),
  c('Start here', 'button', /^Part \d: /, 'Part 1 to 7', 'Any', 'Click', 'That part opens', 'None', 'INT1'),
  c('Start here', 'button', /^Skip the introduction$/, 'Skip the introduction', 'Parts 1 to 6', 'Click', 'Train page opens', 'Next visit starts on Train', 'INT2'),
  c('Start here', 'button', /^(Train|Train more|Pause)$/, 'Train in the introduction', 'Parts 3 to 6', 'Click', 'Colors and score move', 'Only the practice network learns', 'INT1'),
  c('Start here', 'button', /^(One small step|One full round|Start over)$/, 'The other three buttons, to try', 'Part 6', 'Click', 'Tally of small steps changes', 'Only the practice network changes', 'INT1'),
  c('Start here', 'link', /^(Train|Look inside|Follow a dot|Change it|Experiments|Compare) \S/, 'Page list (all six)', 'Part 7', 'Click', 'That page opens', 'None', 'INT1'),
  c('Start here', 'button', /^Start training$/, 'Start training', 'Part 7', 'Click', 'Train page opens', 'Next visit starts on Train', 'INT1'),

  c('Train', 'button', /^Train$/, 'Train', 'Idle or paused', 'Click, Space', 'Label becomes Pause, map and scores move', 'Worker steps increase', 'J1', 'KEY1', 'SCR1'),
  c('Train', 'button', /^Pause$/, 'Pause', 'Training', 'Click, Space', 'All numbers freeze', 'Step and weights stay identical', 'J1', 'J2', 'KEY1'),
  c('Train', 'button', /^One small step$/, 'One small step', 'Idle or paused', 'Click, double-click, S', 'Scores update', 'Exactly one update per click', 'RUN1', 'KEY1'),
  c('Train', 'button', /^One full round$/, 'One full round', 'Idle or paused', 'Click, E', 'Rounds finished goes up by one', 'Ends on the round boundary', 'RUN2', 'KEY1'),
  c('Train', 'button', /^Start over$/, 'Start over', 'Progress exists', 'Click', 'Rounds return to 0, Undo offered', 'Weights equal the first ones', 'RUN4', 'J3'),
  c('Train', 'combobox', /^Speed$/, 'Speed (all three)', 'Any', 'Select', 'Training visibly faster or slower', 'Measured rounds per second within bounds', 'SET9'),
  c('Train', 'button', /^See why$/, 'See why', 'A dot is chosen', 'Click', 'Follow a dot opens on that dot', 'Weights untouched', 'J1'),
  c('Train', 'button', /^More ways to look$/, 'More ways to look', 'Any', 'Click', 'Map shape, zoom and dot switches appear', 'None', 'SUR1', 'SUR2'),

  c('Map', 'application', /^The map\. /, 'Map (pointer)', 'Any', 'Click, drag, Ctrl+wheel, hover', 'Nearest dot chosen, map moves, guess shown', 'Dot matches after zoom, drag, resize, scroll', 'SUR4', 'SUR5'),
  c('Map', 'application', /^The map\. /, 'Map (keyboard)', 'Focused', 'Arrows, + − 0, Escape', 'Map pans, zooms, fits, choice clears', 'View state changes exactly', 'SUR3'),
  c('Map', 'checkbox', /^(Practice dots|Test dots)$/, 'Dots shown', 'More ways to look', 'Click', 'Dots hide', 'Hidden dots cannot be picked', 'SUR1'),
  c('Map', 'button', /^(Zoom in|Zoom out|Fit all dots)$/, 'Zoom and fit', 'More ways to look', 'Click', 'Map changes and sharpens', 'New area computed by the worker', 'SUR2'),
  c('Map', 'radio', /^(Flat|3D)$/, 'Flat and 3D', 'More ways to look', 'Click', 'The map rises into hills, or back', 'Same surface, height is how sure it is', 'REL1'),
  c('Map', 'application', /^The map as hills\./, 'Hills', '3D', 'Drag, click, arrows, + − 0, Escape', 'Hills turn, dot chosen', 'Clicked dot is the one under the pointer', 'REL1'),

  c('Chart', 'radio', /^(Dots right|Mistake score|Corrections)$/, 'Chart selector', 'Any', 'Click', 'Line, explanation and summary change', 'None', 'CRV1'),
  c('Chart', 'checkbox', /^(Practice dots|Test dots|Last small step|Kept run)\b/, 'Lines shown', 'Any', 'Click', 'Line disappears and returns', 'None', 'CRV1', 'CMP1'),
  c('Chart', 'checkbox', /^Zoom in on small values$/, 'Zoom in on small values', 'Mistake score or corrections', 'Click', 'Axis becomes logarithmic', 'None', 'CRV1'),
  c('Chart', 'pointer', /^Learning chart\./, 'Chart', 'Some history', 'Hover, arrows, Home, End, Escape', 'Exact values, drag goes back in time', 'None', 'CRV1', 'RWD2'),
  c('Chart', 'slider', /^Go back in time$/, 'Go back in time', 'Paused, or training', 'Drag, arrows, Home, End', 'Map, neurons and numbers from that step', 'Weights equal the ones recorded at that step', 'RWD1', 'RWD2'),
  c('Chart', 'button', /^(Play it back|Stop replay)$/, 'Play it back', 'Paused with progress', 'Click', 'Saved steps play from start to end', 'Run untouched', 'RWD3'),
  c('Chart', 'button', /^Back to now$/, 'Back to now', 'Earlier step on show', 'Click', 'Newest state returns', 'Weights equal the newest', 'RWD1'),

  c('Look inside', 'radio', /^(Picture|Numbers)$/, 'Picture and Numbers', 'Any', 'Click', 'Same neurons as a picture or a table', 'Choice kept', 'NET3'),
  c('Look inside', 'button', /^(Layer \d, neuron \d+|Last neuron)(, passes on|$)/, 'Neurons', 'Any', 'Hover, click, arrows, Enter', 'Map shows that neuron, its numbers appear', 'Neuron chosen or cleared', 'NET1', 'NET3', 'NET4'),
  c('Look inside', 'pointer', /^Line$/, 'Line', 'Picture', 'Hover, click', 'Exact strength shown', 'Line and its neuron chosen', 'NET2'),
  c('Look inside', 'combobox', /^Line coming from$/, 'Line coming from', 'Neuron chosen', 'Select', 'Exact strength', 'Matches the worker value', 'NET1', 'NET3'),
  c('Look inside', 'button', /^Follow this line$/, 'Follow this line', 'Neuron chosen', 'Click', 'Follow a dot opens on that line', 'Followed line is the chosen one', 'NET3'),
  c('Look inside', 'button', /^Show the whole network$/, 'Show the whole network', 'Neuron chosen', 'Click', 'The full answer returns', 'Choice cleared', 'NET1'),

  c('Follow a dot', 'combobox', /^Which dots to step through$/, 'Which dots', 'Any', 'Select', 'Count updates', 'Arrows use the filtered list', 'PNT1', 'PNT2'),
  c('Follow a dot', 'button', /^(Previous|Next) dot$/, 'Previous and next dot', 'Any', 'Click, [ and ]', 'Sentence about the dot updates', 'First, second and last dot, wraps', 'PNT1', 'KEY1'),
  c('Follow a dot', 'button', /^See them as a list$/, 'See them as a list', 'Any', 'Click', 'All dots opens', 'Focus returns on close', 'PNT2'),
  c('Follow a dot', 'button', /^(Pick one for me|Follow this dot)$/, 'Follow this dot', 'Not stopped', 'Click, T', 'Step 1 of 8', 'Weights untouched, training paused', 'TRC1', 'TRC3', 'KEY1'),
  c('Follow a dot', 'button', /^Choose another dot$/, 'Choose another dot', 'Following', 'Click, T', 'Chooser returns', 'Weights untouched', 'TRC2', 'MTH1'),
  c('Follow a dot', 'button', /^[1-8] /, 'Steps (all eight)', 'Following', 'Click', 'Plain sentence with this dot’s numbers', 'Weights and step untouched', 'TRC1'),
  c('Follow a dot', 'button', /^Make this change$/, 'Make this change', 'Step 8', 'Click', 'Done, and it matches', 'One update, weights equal the prediction', 'J1', 'TRC4', 'SCR1'),
  c('Follow a dot', 'button', /^Follow it again from here$/, 'Follow it again from here', 'The network moved on', 'Click', 'Story moves to the current step', 'New frozen state', 'TRC2'),
  c('Follow a dot', 'checkbox', /^Show the math$/, 'Show the math', 'Following', 'Click', 'Formula, numbers and ledger', 'Choice survives reload', 'MTH1', 'TRC1'),
  c('Follow a dot', 'combobox', /^(From|To neuron|In layer)$/, 'Follow a different line', 'Math shown', 'Select', 'Numbers and path change', 'New strength equals the engine prediction', 'TRC2'),
  c('All dots', 'button', /^(Previous|Next) page$/, 'List pages', 'List open', 'Click', 'Next 50 rows', 'Disabled at both ends', 'PNT2'),
  c('All dots', 'button', /^Choose dot \d+$/, 'Choose dot (rows 0, 75, 239, filtered)', 'List open', 'Click', 'List closes, dot shown', 'The clicked dot is chosen', 'PNT2'),
  c('All dots', 'button', /^Close All dots$/, 'Close', 'List open', 'Click, Escape', 'List closes', 'None', 'A11Y1'),

  c('Change it', 'radio', /^(The dots|The network|How it learns)$/, 'What to change', 'Any', 'Click', 'Those settings appear', 'None', 'SCR1'),
  c('Change it', 'button', /^Copy a link to this setup$/, 'Copy a link to this setup', 'Any', 'Click', 'Copied message, or a dialog with the link', 'Clipboard holds a link that rebuilds the setup', 'SHR1', 'SHR2'),
  c('Change it', 'radio', /^(Moons|Corners|Rings|Blobs|Spirals)$/, 'Pattern (all five)', 'No progress', 'Click', 'New dots and map', 'Worker reports the pattern', 'SET1'),
  c('Change it', 'textbox', /^Shuffle number$/, 'Shuffle number', 'No progress', 'Type, Enter', 'Dots change', 'Worker reports the number', 'SET2'),
  c('Change it', 'button', /^Shuffle$/, 'Shuffle', 'No progress', 'Click', 'New number shown', 'Worker reports a new number', 'SET2'),
  c('Change it', 'textbox', /^(Number of dots|Messiness|Dots for practice|Correction size|Dots per correction|Smoothing)$/, 'Number fields (all six)', 'Any', 'Type, Enter, Escape', 'Value applied, or an inline error', 'Worker reports the value, invalid input changes nothing', 'SET3', 'SET4'),
  c('Change it', 'slider', / slider$/, 'Sliders (all six)', 'Any', 'Arrow keys, Home', 'Field follows the slider', 'Worker reports the value', 'SET3'),
  c('Change it', 'button', /^(More|Fewer) neurons in layer \d$/, 'Neurons − and +', '1 to 32 neurons', 'Click', 'Count and picture change', 'Only that layer changes, limits hold', 'SET5', 'SET6'),
  c('Change it', 'button', /^Remove layer \d$/, 'Remove layer', '1 to 5 layers', 'Click', 'Layer disappears', 'That layer is removed, zero layers is valid', 'SET5'),
  c('Change it', 'button', /^Add a layer$/, 'Add a layer', 'Under 5 layers', 'Click', 'Layer appears, disabled at 5', 'Worker reports the new shape', 'SET5'),
  c('Change it', 'combobox', /^Bend$/, 'Bend (all four)', 'No progress', 'Select', 'Explanation, picture and map change', 'Worker reports the bend', 'SET7'),
  c('Change it', 'radio', /^(Simple \(SGD\)|Smart \(Adam\))$/, 'Method', 'Any', 'Click', 'Chart marks the change', 'Moments reset, run continues', 'SET8'),
  c('Change it', 'button', /^Use the usual settings$/, 'Use the usual settings', 'Settings differ, or training broke', 'Click', 'Usual values return', 'Worker reports them', 'SET12', 'FLT1'),
  c('Start a new run?', 'button', /^Keep this run$/, 'Keep this run', 'Structural change after progress', 'Click, Escape', 'Dialog closes, controls revert', 'Run untouched', 'SET10'),
  c('Start a new run?', 'button', /^Save it and start new$/, 'Save it and start new', 'Structural change after progress', 'Double-click', 'New run at round 0', 'Old run saved once at its step', 'SET10', 'RNS1'),
  c('Start a new run?', 'button', /^Close Start a new run\?$/, 'Close', 'Dialog open', 'Click, Escape', 'Same as Keep this run', 'Run untouched', 'SET10'),
  c('Copy this link', 'textbox', /^Setup link$/, 'Setup link', 'Clipboard refused', 'Focus', 'Link selected', 'Link holds the setup', 'SHR2'),
  c('Copy this link', 'button', /^Try copying again$/, 'Try copying again', 'Clipboard refused', 'Click', 'Copied message', 'Link copied', 'SHR2'),
  c('Copy this link', 'button', /^Close Copy this link$/, 'Close', 'Open', 'Click, Escape', 'Dialog closes', 'None', 'INV1'),

  c('Experiments', 'button', /^(One straight line|The neuron that|Learning by heart)/, 'Experiment (all three)', 'List', 'Click', 'Experiment opens where it was left', 'None', 'LSN1', 'LSN2'),
  c('Experiments', 'radio', /^(Never more than half|About three quarters|All of them|The next corrections pull it back|It gets no corrections and stays off|It starts passing on negative numbers|It keeps falling|It falls, then climbs|It stays flat)$/, 'Guess', 'Step 1', 'Click', 'Choice marked', 'Kept after reload', 'LSN1', 'LSN2'),
  c('Experiments', 'button', /^Test my guess$/, 'Test my guess', 'Choice made', 'Click', 'Step 2', 'Answer stored', 'LSN1'),
  c('Experiments', 'button', /^What (should I look at|else)\?$/, 'What should I look at?', 'Trying it', 'Click', 'Hint text', 'None', 'LSN1', 'LSN2'),
  c('Experiments', 'button', /^(Train without hidden neurons|Keep this run|Add 4 neurons and train|Train with (huge|small) corrections|Show me one|Train for \d+ rounds|Add smoothing and train)$/, 'Experiment action (all)', 'Trying it', 'Click', 'Real run and its measured result', 'Next step unlocks only when the check passes', 'LSN1'),
  c('Experiments', 'button', /^(Next step|Back)$/, 'Next step and Back', 'Experiment open', 'Click', 'Step changes', 'Progress stored', 'LSN1', 'LSN2'),
  c('Experiments', 'button', /^(All experiments|Choose another experiment)$/, 'Back to the list', 'Something open', 'Click', 'List with progress', 'None', 'LSN1', 'LSN2'),
  c('Experiments', 'button', /^Start this one again$/, 'Start this one again', 'Finished', 'Click', 'Step 1', 'Completion is not counted twice', 'LSN1'),
  c('Experiments', 'button', /^Clear my progress$/, 'Clear my progress', 'Some progress', 'Click', 'Experiments read as new', 'Progress cleared', 'LSN2'),
  c('How computers see edges', 'button', /^How computers see edges/, 'Open', 'List', 'Click', 'Tool opens', 'None', 'LAB1'),
  c('How computers see edges', 'button', /^Pixel row \d, column \d/, 'Squares of the picture (49)', 'Open', 'Click', 'Square flips, result updates', 'Working shows the new sum', 'LAB1'),
  c('How computers see edges', 'textbox', /^Filter row \d, column \d$/, 'Filter cells (9)', 'Open', 'Type', 'Result updates, invalid text flagged', 'Last valid value kept', 'LAB1'),
  c('How computers see edges', 'combobox', /^Looks for$/, 'Looks for', 'Open', 'Select', 'Filter changes', 'Result recomputed', 'LAB1'),
  c('How computers see edges', 'button', /^Result row \d, column \d/, 'Squares of the result (25)', 'Open', 'Click', 'Window moves, sum written out', 'Sum matches a hand calculation', 'LAB1'),
  c('Both tools', 'button', /^Start this again$/, 'Start this again', 'Open', 'Click', 'Original example', 'Values restored', 'LAB1', 'LAB2'),
  c('Which words matter?', 'button', /^Which words matter/, 'Open', 'List', 'Click', 'Tool opens', 'None', 'LAB2'),
  c('Which words matter?', 'textbox', /^[QKV], (the|cat|sat|down), component \d$/, 'Number cells (24)', 'Open', 'Type', 'Shares update', 'Rows still sum to 1', 'LAB2'),
  c('Which words matter?', 'checkbox', /^(Keep the scores small|Hide later words)/, 'Scale and hide', 'Open', 'Click', 'Shares update', 'Hidden words count 0, rows sum to 1', 'LAB2'),
  c('Which words matter?', 'button', /^(the|cat|sat|down)$/, 'Word', 'Open', 'Click', 'Working for that word', 'None', 'LAB2'),

  c('Compare', 'button', /^(Keep this run|Keep the newest instead)$/, 'Keep a run', 'Run has progress', 'Click', 'Both maps and a table of scores', 'Kept run stored as a copy', 'CMP1', 'PER1'),
  c('Compare', 'button', /^Go and train first$/, 'Go and train first', 'Nothing trained yet', 'Click', 'Train page opens', 'None', 'CMP1'),
  c('Compare', 'button', /^Change one thing$/, 'Change one thing', 'A run is kept', 'Click', 'Change it opens', 'None', 'CMP1'),
  c('Compare', 'button', /^Stop comparing$/, 'Stop comparing', 'A run is kept', 'Click', 'The three steps return', 'Kept run cleared', 'CMP1'),
  c('Saved runs', 'button', /^Open .*, step /, 'Open (first, middle, last)', 'Runs exist', 'Click', 'That run appears', 'Shuffle number and step of the clicked run', 'RNS1'),
  c('Saved runs', 'button', /^Compare .*, step /, 'Compare', 'Runs exist', 'Click', 'Kept tag', 'That run is the kept one', 'RNS1'),
  c('Saved runs', 'button', /^Save as file .*, step /, 'Save as file', 'Runs exist', 'Click', 'File downloads', 'JSON holds that run', 'RNS2'),
  c('Saved runs', 'button', /^Delete .*, step /, 'Delete', 'Runs exist', 'Click', 'Row leaves, Undo offered', 'Only that run is removed', 'RNS1'),
  c('Saved runs', 'button', /^Save this run as a file$/, 'Save this run as a file', 'Engine ready', 'Click', 'File downloads', 'Weights, moments, cursor and split match', 'RNS2'),
  c('Saved runs', 'button', /^Open a run from a file$/, 'Open a run from a file', 'Any', 'Choose a file', 'Run opens, or the reason it was refused', 'Continues bit for bit, bad files change nothing', 'RNS2', 'RNS3'),
  c('Saved runs', 'button', /^Run file$/, 'Run file (hidden input)', 'Any', 'File', 'Same as Open a run from a file', 'Same as Open a run from a file', 'RNS3'),

  c('Help', 'button', /^Show me the introduction again$/, 'Show me the introduction again', 'Any', 'Click', 'Introduction opens', 'None', 'INT2'),
  c('Help', 'checkbox', /^Use these keys$/, 'Use these keys', 'Any', 'Click', 'Unchecked', 'Keys do nothing', 'HLP1'),
  c('Help', 'button', /^Save totals as a file$/, 'Save totals as a file', 'Any', 'Click', 'File downloads', 'Four counts, nothing else', 'HLP1'),
  c('Help', 'button', /^Set totals to zero$/, 'Set totals to zero', 'Any', 'Click', 'Counts read 0', 'Counters cleared', 'HLP1'),
  c('Help', 'button', /^Delete all my data$/, 'Delete all my data', 'Any', 'Click', 'Confirmation appears', 'Nothing yet', 'HLP2'),
  c('Help', 'button', /^(Delete everything|Keep my data)$/, 'Confirm or keep', 'Confirming', 'Click', 'Fresh state, or unchanged', 'Runs erased and still gone after reload', 'HLP2'),
  c('Help', 'button', /^Close Help$/, 'Close', 'Open', 'Click, Escape', 'Help closes', 'Focus returns', 'HLP1'),

  c('Messages', 'button', /^Dismiss message$/, 'Dismiss message', 'Message shown', 'Click', 'Message leaves', 'None', 'MSG1', 'RNS3'),
  c('Messages', 'button', /^Undo$/, 'Undo', 'After Start over or Delete', 'Click', 'Previous state returns', 'Weights or record restored', 'RUN4', 'RNS1'),
  c('Messages', 'button', /^Open longer run$/, 'Open longer run', 'Trained on from an earlier step', 'Click', 'The longer run returns', 'Its step and record', 'RWD2', 'RWD5'),
  c('Fault', 'button', /^Go back to step \d+$/, 'Go back to step N', 'Training broke', 'Click', 'Working state shown', 'Mistake score is finite', 'FLT1'),
  c('Fault', 'button', /^Start it again$/, 'Start it again', 'Worker crashed', 'Click', 'Run continues', 'Weights equal the saved run', 'FLT2'),
];
