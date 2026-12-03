import { button, card, el } from './ui.js';

const soloAndTogether = ['solo', 'together'];
const pictureSet = ([title, glyphs, labels]) => ({ title, glyphs: glyphs.split(' '), labels: labels.split('|') });
const themes = [
  ['Garden treasures', '🌸 🌿 🐝 🌈 ⭐ 🍓', 'flower|leaf|bee|rainbow|star|strawberry'],
  ['Fruit bowl', '🍎 🍐 🍋 🍉 🍇 🍊 🍒', 'apple|pear|lemon|watermelon|grapes|orange|cherries'],
  ['Woodland friends', '🦊 🐿️ 🐇 🦔 🦉 🐻', 'fox|squirrel|rabbit|hedgehog|owl|bear'],
  ['Ocean floor', '🐠 🐙 🦀 🐚 🐬 🐳 🪼', 'fish|octopus|crab|shell|dolphin|whale|jellyfish'],
  ['Kitchen drawer', '🥄 🍴 🥣 🧂 🍽️ 🍵', 'spoon|fork and knife|bowl|salt|plate|tea'],
  ['Night sky', '🌙 🪐 ☄️ 🛰️ 🌌 🌟', 'moon|planet|comet|satellite|galaxy|bright star'],
  ['Tiny toes', '🧸 🪁 🎈 🪀 🧩 🎨 🥁', 'teddy|kite|balloon|yo-yo|puzzle|palette|drum'],
  ['A day out', '🚲 🚌 🛴 🚃 🚂 🚕', 'bike|bus|scooter|tram|train|taxi'],
  ['Rainy afternoon', '☂️ ☕ 📚 🧦 🪟 🌦️', 'umbrella|mug|books|socks|window|rain shower'],
  ['Beach evening', '🐚 🐢 🦩 🌴 🏖️ 🛟 🌅 🪸', 'shell|turtle|flamingo|palm|beach|life ring|sunset|coral'],
].map(pictureSet);

const pictureGroups = [
  ['Vehicles', '🚗 🚌 🚜 🚲 🚂', 'car|bus|tractor|bike|train'],
  ['Wild mammals', '🦁 🦒 🐘 🦓 🐻', 'lion|giraffe|elephant|zebra|bear'],
  ['Fruit', '🍎 🍐 🍓 🍋 🍇', 'apple|pear|strawberry|lemon|grapes'],
  ['Sports equipment', '⚽ 🏀 🎾 🥊 🏓', 'football|basketball|tennis ball|boxing glove|table tennis paddle'],
  ['Musical instruments', '🎸 🎹 🎺 🥁 🎻', 'guitar|piano|trumpet|drum|violin'],
  ['Weather', '☀️ 🌧️ 🌩️ 🌨️ 🌪️', 'sunshine|rain|thunderstorm|snow|tornado'],
  ['Sea animals', '🐙 🦈 🐬 🐳 🦞', 'octopus|shark|dolphin|whale|lobster'],
  ['Building tools', '🔨 🪚 🪛 🔧 🗜️', 'hammer|saw|screwdriver|spanner|clamp'],
  ['Plants', '🌵 🌻 🌴 🌹 🌷', 'cactus|sunflower|palm|rose|tulip'],
  ['Kitchenware', '🥄 🍽️ 🥣 🍴 🫖', 'spoon|plate|bowl|cutlery|teapot'],
].map(pictureSet);

const words = [
  ['Around the house', 'PILLOW CURTAIN KETTLE CARPET MIRROR'],
  ['In the garden', 'DAISY PETAL VIOLET SHOVEL SEEDLING'],
  ['Fruit stall', 'MANGO GUAVA PAPAYA LEMON POMEGRANATE'],
  ['At the beach', 'SANDCASTLE SHELL TOWEL PEBBLE SUNSET'],
  ['Quiet evening', 'CANDLE STORY BLANKET TEACUP PUZZLE'],
  ['Night sky', 'COMET PLANET MOONLIGHT GALAXY ORBIT'],
  ['Kitchen shelf', 'GINGER PEPPER CINNAMON CUMIN TURMERIC'],
  ['Travel bag', 'TICKET CAMERA NOTEBOOK BOTTLE SUITCASE'],
  ['Rainy day', 'DRIZZLE PUDDLE RAINCOAT THUNDER UMBRELLA'],
  ['Animals', 'DOLPHIN RABBIT FLAMINGO PENGUIN TORTOISE'],
];

const sums = [
  ['First steps', [1, 2, 4, 8], 7], ['Bright steps', [2, 3, 7, 9], 11],
  ['Double take', [3, 3, 5, 10], 15], ['Corner shop', [1, 5, 6, 11], 1],
  ['Tidy basket', [3, 5, 7, 12], 17], ['A small twist', [2, 4, 6, 10, 12], 18],
  ['Up and down', [1, 4, 5, 9, 11], 10], ['Big jumble', [3, 6, 8, 10, 13], 14],
  ['Even evening', [2, 4, 8, 14, 16], 24], ['Last light', [1, 4, 7, 9, 12, 15], 22],
];

const switches = [
  ['Windowsill', 3, [4]], ['Front step', 3, [0, 8]], ['Small flowerpot', 3, [0, 3, 5]],
  ['Two paths', 3, [1, 3, 5, 7]], ['Terrace', 4, [5, 10]], ['Back garden', 4, [0, 6, 13]],
  ['Four corners', 4, [0, 3, 12, 15]], ['Market square', 4, [1, 5, 7, 9, 15]],
  ['Greenhouse', 5, [0, 6, 12, 18, 24]], ['Courtyard', 5, [2, 4, 5, 8, 12, 16, 20, 22]],
];

const boards = [
  ['Blank board', ['', '', '', '', '', '', '', '', '']],
  ['A quiet centre', ['', '', '', '', 'X', '', '', '', 'O']],
  ['Corner meeting', ['X', '', '', '', 'O', '', '', '', 'X']],
  ['Along the edge', ['', 'X', '', 'O', '', 'X', '', '', 'O']],
  ['Opposite corners', ['X', '', 'O', '', 'X', '', '', '', 'O']],
  ['Two lanes', ['X', 'O', '', '', 'X', 'O', '', '', '']],
  ['Hold the centre', ['O', '', 'X', '', 'X', '', '', 'O', '']],
  ['A crowded corner', ['X', 'O', 'X', 'O', '', '', '', '', '']],
  ['Find the opening', ['X', '', 'O', 'O', 'X', '', '', '', 'O']],
  ['Last three spaces', ['X', 'O', 'X', '', 'O', '', 'O', 'X', '']],
];

const piles = [
  ['Small basket', 8, 2, false], ['A few more', 13, 3, false], ['Four at a time', 16, 4, false],
  ['Long trail', 22, 3, false], ['Last five', 27, 5, false], ['Leave the last', 9, 2, true],
  ['River stones', 14, 3, true], ['Stepping stones', 18, 4, true], ['Hill path', 23, 5, true], ['Big bowl', 32, 6, true],
];

const preferences = [
  ['A cosy evening', 'Pick a movie|Comedy|Mystery; Pick a light|Candle|Fairy lights; Pick a soundtrack|Piano|Acoustic; Pick a treat|Popcorn|Hot chocolate; Pick a seat|Floor cushions|Sofa corner'],
  ['Day off', 'First stop|Bakery|Library; First activity|An easy walk|A slow breakfast; Afternoon plan|Paint together|Watch a film; Small treat|Ice cream|Fresh juice; Evening plan|Listen to music|Play cards'],
  ['A day outdoors', 'Favorite view|Lake|Hills; Pick a time|Sunrise|Sunset; Pack a snack|Fruit|Crackers; Look out for|Birds|Flowers; Bring along|Camera|Sketchbook'],
  ['Family stories', 'Save first|A photo|A handwritten letter; Tale to tell|How we met|A childhood adventure; First lullaby|Family favourite|A song we invent; Keepsake box|Wooden|Colourful; First page|Our hopes|Our funniest memory'],
  ['Music hour', 'Choose a decade|1990s|2010s; Start with|A slow song|An upbeat song; Music at home|Speakers|Shared headphones; Try a duet|Hum a tune|Sing along; Save the playlist|By mood|By memory'],
  ['In the kitchen', 'Weekend dish|Homemade pizza|Rice and curry; Breakfast|Pancakes|Idli; Fruit plate|Mango|Grapes; Baking project|Biscuits|Cake; Shared drink|Tea|Lemonade'],
  ['Bookshop date', 'First shelf|Fiction|Poetry; Reading spot|Window seat|Garden bench; Pick a book|Funny|Adventurous; Book gift|Picture book|Keepsake journal; Bookmark|Pressed flower|Old photo'],
  ['Tiny adventures', 'Visit somewhere|Familiar|New; Find a souvenir|Postcard|Small plant; Travel plan|Train|Road trip; Stop for|Lunch|Dessert; Evening memory|A shared photo|A short note'],
  ['Dream day at home', 'Move furniture|A book corner|A reading nook; Decor|Warm colours|Cool colours; Bring indoors|Flowers|A tiny tree; Put on a record|Old favourite|New discovery; Build something|Photo wall|Memory box'],
  ['Just because', 'Surprise note|In a book|Under a mug; Kind gesture|Make a drink|Handle a chore; Surprise gift|A snack|A small flower; Send a message|A funny photo|A favourite song; Finish with|A hug|A shared laugh'],
];

const clues = [
  ['Around the house', 'DOORBELL PILLOW MIRROR APPLIQUE BROOM'],
  ['A little outdoors', 'KITE BEEHIVE PUDDLE HILL SUNFLOWER'],
  ['From the kitchen', 'TEAPOT GRATER CHILLI POMELO LADLE'],
  ['Travel day', 'PASSPORT TRAIN PLATFORM SUITCASE MAP'],
  ['Rain or shine', 'UMBRELLA RAINBOW LIGHTNING SUNSCREEN DRIZZLE'],
  ['Craft night', 'SCISSORS RIBBON GLITTER POSTCARD STICKER'],
  ['In the sky', 'COMET MOON CLOUD SATELLITE AEROPLANE'],
  ['Underwater', 'OCTOPUS TURTLE SEAWEED ANCHOR CORAL'],
  ['At the market', 'BASKET TOMATO PRICE FRAGRANCE CHANGE'],
  ['Lazy weekend', 'PICNIC BOOKMARK SLIPPERS CARTOON NAP'],
];

export const arcadeTypes = [
  { id: 'memory', title: 'Match the pairs', modes: soloAndTogether, description: 'Turn over cards and find all the matching pairs.', entries: themes, create: memory },
  { id: 'odd', title: 'Odd one out', modes: soloAndTogether, description: 'Find the picture that belongs to a different theme.', entries: pictureGroups, create: oddOneOut },
  { id: 'echo', title: 'Pattern echo', modes: soloAndTogether, description: 'Study a sequence and tap the same pictures in order.', entries: themes, create: echo },
  { id: 'words', title: 'Letter jumble', modes: soloAndTogether, description: 'Use the letters to make a word that fits each set.', entries: words, create: jumble },
  { id: 'sums', title: 'Reach the total', modes: soloAndTogether, description: 'Add or subtract every tile to reach the target.', entries: sums, create: numberTarget },
  { id: 'switches', title: 'Garden switches', modes: soloAndTogether, description: 'Tap a tile to flip its neighbours and close every flower.', entries: switches, create: gardenSwitches },
  { id: 'boards', title: 'Three in a row', modes: soloAndTogether, description: 'Play X or O and put three marks on a line.', entries: boards, create: threeInRow },
  { id: 'piles', title: 'Pebble picks', modes: soloAndTogether, description: 'Take turns removing pebbles and plan for the last one.', entries: piles, create: pebblePicks },
  { id: 'preferences', title: 'Guess my pick', modes: ['together'], description: 'Pick an answer in secret and see how well your partner knows you.', entries: preferences, create: guessPick },
  { id: 'clues', title: 'Clue courier', modes: ['together'], description: 'Pass the phone and describe a secret word for your partner to guess.', entries: clues, create: clueCourier },
];

export const arcadeGames = arcadeTypes.flatMap(type => type.entries.map((entry, index) => ({
  id: `${type.id}-${index + 1}`,
  title: entry.title || entry[0],
  type, entry, index,
})));

function shuffled(items) {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[other]] = [copy[other], copy[index]];
  }
  return copy;
}

function gameScreen() {
  const status = el('p', { class: 'muted', role: 'status' });
  const body = el('div', { class: 'stack' });
  return { status, body, view: el('div', { class: 'stack arcade-play-body' }, status, body) };
}

function replaceBoard(board, ...children) {
  const focused = document.activeElement?.getAttribute('data-game-key');
  const hadFocus = board.contains(document.activeElement);
  board.replaceChildren(...children);
  if (hadFocus && focused != null) {
    const available = [...board.querySelectorAll('[data-game-key]:not(:disabled)')];
    (available.find(control => control.getAttribute('data-game-key') === focused) || available[0])?.focus();
  }
}

function tile(label, onClick, key, { visible = false, disabled = false, text = label } = {}) {
  return button(text, onClick, { class: `match-tile${visible ? ' flipped' : ''}`, 'aria-label': label, 'data-game-key': key, disabled });
}

function results(message, restart) {
  return el('div', { class: 'record stack', 'data-game-result': 'true' }, el('strong', {}, message), button('Play again', restart));
}

function memory({ entry: theme, index }) {
  const pairCount = [6, 4, 5, 7, 4, 6, 7, 5, 6, 8][index];
  const symbols = theme.glyphs.slice(0, pairCount).map((glyph, i) => ({ glyph, label: theme.labels[i] }));
  const screen = gameScreen();
  const board = el('div', { class: 'match-board', 'aria-label': 'Memory match cards' });
  let deck, revealed, matches, moves;
  function render() {
    const won = matches.size === deck.length;
    screen.status.textContent = won ? `All pairs found in ${moves} moves.` : `${matches.size / 2} of ${pairCount} pairs · ${moves} moves`;
    replaceBoard(board, ...deck.map(({ glyph, label }, position) => {
      const visible = revealed.includes(position) || matches.has(position);
      return tile(matches.has(position) ? `${label}, matched` : visible ? label : `Hidden card ${position + 1}`,
        () => reveal(position), position, { visible, disabled: matches.has(position), text: visible ? glyph : '?' });
    }));
  }
  function reveal(position) {
    if (matches.has(position) || revealed.includes(position)) return;
    if (revealed.length === 2) revealed = [];
    revealed.push(position);
    if (revealed.length === 2) {
      moves++;
      if (deck[revealed[0]] === deck[revealed[1]]) {
        revealed.forEach(key => matches.add(key));
        revealed = [];
      }
    }
    render();
  }
  function start() {
    deck = shuffled([...symbols, ...symbols]);
    revealed = [];
    matches = new Set();
    moves = 0;
    render();
  }
  screen.body.append(board, button('New game', start));
  start();
  return screen.view;
}

function oddOneOut({ entry: theme, index }) {
  const screen = gameScreen();
  let round, score;
  function draw() {
    if (round === 5) {
      screen.status.textContent = 'Challenge finished.';
      screen.body.replaceChildren(results(`${score} of 5 correct.`, start));
      return;
    }
    screen.status.textContent = `Picture ${round + 1} of 5 · ${score} correct`;
    const read = (source, position, odd = false) => ({ glyph: source.glyphs[position], label: source.labels[position], odd });
    const outsider = pictureGroups[(index + round + 1) % pictureGroups.length];
    const position = round % outsider.glyphs.length;
    const options = shuffled([
      ...shuffled(theme.glyphs.map((_, i) => read(theme, i))).filter(option => option.glyph !== outsider.glyphs[position]).slice(0, 3),
      read(outsider, position, true),
    ]);
    const feedback = el('p', { role: 'status' });
    const next = button('Next picture', () => { round++; draw(); });
    next.hidden = true;
    const board = el('div', { class: 'match-board' }, options.map((option, i) => tile(option.label, () => {
      if (option.odd) score++;
      const answer = options.find(item => item.odd);
      feedback.textContent = option.odd ? 'You found it.' : `The odd picture is ${answer.label}.`;
      for (const control of board.children) control.disabled = true;
      next.hidden = false;
      next.focus();
    }, i, { text: option.glyph, visible: true })));
    screen.body.replaceChildren(el('p', {}, `Three pictures fit “${theme.title}”. Which one is the visitor?`), board, feedback, next);
  }
  function start() { round = 0; score = 0; draw(); }
  start();
  return screen.view;
}

function echo({ entry: theme, index }) {
  const screen = gameScreen();
  const size = 3 + index % 4;
  const maxLength = 3 + Math.floor(index / 2);
  let sequence, taps, shown, done;
  const pictures = values => values.map(position => theme.glyphs[position]).join(' ');
  const names = values => values.map(position => theme.labels[position]).join(', ');
  function render() {
    if (done) {
      screen.status.textContent = 'Sequence complete.';
      screen.body.replaceChildren(results(`You echoed all ${maxLength} pictures.`, start));
      return;
    }
    screen.status.textContent = `${sequence.length} of ${maxLength} pictures in this round`;
    if (shown) {
      screen.body.replaceChildren(el('p', {}, 'Look at the pictures in order. Start when you are ready.'),
        el('p', { class: 'arcade-sequence', 'aria-label': names(sequence) }, pictures(sequence)),
        button('Ready to echo', () => { shown = false; taps = []; render(); }, { class: 'primary' }));
      return;
    }
    screen.body.replaceChildren(el('p', {}, taps.length ? `Your picks: ${names(taps)}` : 'Tap the pictures in that order.'),
      el('div', { class: 'match-board' }, theme.glyphs.slice(0, size).map((glyph, pos) => tile(theme.labels[pos], () => {
        if (sequence[taps.length] !== pos) {
          shown = true;
          render();
          screen.status.textContent = 'Try the same pattern again.';
          return;
        }
        taps.push(pos);
        if (taps.length === sequence.length) {
          done = sequence.length === maxLength;
          if (!done) { sequence.push(Math.floor(Math.random() * size)); shown = true; }
        }
        render();
      }, pos, { text: glyph, visible: true }))), button('See the pattern again', () => { shown = true; render(); }));
  }
  function start() { sequence = [0, 1].map(() => Math.floor(Math.random() * size)); taps = []; shown = true; done = false; render(); }
  start();
  return screen.view;
}

function jumble({ entry: [, set] }) {
  const screen = gameScreen();
  const answers = set.split(' ');
  let round, tiles, selected, score, feedback, answered;
  function draw() {
    if (round === answers.length) {
      screen.status.textContent = 'All words finished.';
      screen.body.replaceChildren(results(`${score} of ${answers.length} solved.`, start));
      return;
    }
    screen.status.textContent = `Word ${round + 1} of ${answers.length} · ${score} solved`;
    screen.body.replaceChildren(el('p', { class: 'arcade-sequence' }, selected.map(pos => tiles[pos]).join('') || 'Pick your letters'),
      el('div', { class: 'match-board' }, tiles.map((letter, pos) => tile(`Letter ${letter} at position ${pos + 1}`, () => {
        selected.push(pos); feedback = ''; draw();
      }, pos, { text: letter, visible: true, disabled: selected.includes(pos) || answered }))),
      feedback ? el('p', { role: 'status' }, feedback) : null,
      el('div', { class: 'actions' }, answered ? button('Next word', () => { round++; if (round < answers.length) prepare(); draw(); }, { class: 'primary' }) : [
        button('Check word', () => {
          if (selected.map(pos => tiles[pos]).join('') === answers[round]) { score++; answered = true; feedback = 'Correct.'; }
          else feedback = 'Try another order.';
          draw();
        }, { class: 'primary', disabled: selected.length !== tiles.length }),
        button('Undo letter', () => { selected.pop(); feedback = ''; draw(); }, { disabled: selected.length === 0 }),
        button('Show answer', () => { feedback = answers[round]; answered = true; draw(); }),
      ]));
  }
  function prepare() {
    const answer = answers[round];
    tiles = shuffled([...answer]);
    if (tiles.join('') === answer) tiles.push(tiles.shift());
    selected = []; feedback = ''; answered = false;
  }
  function start() { round = 0; score = 0; prepare(); draw(); }
  start();
  return screen.view;
}

function numberTarget({ entry: [, numbers, target] }) {
  const screen = gameScreen();
  let picks, sign;
  function draw() {
    const sum = picks.reduce((total, [pos, multiplier]) => total + numbers[pos] * multiplier, 0);
    const finished = picks.length === numbers.length;
    const won = finished && sum === target;
    screen.status.textContent = won ? `You made ${target}.` : finished ? `You made ${sum}. Undo a choice or start again.` : `Target ${target} · Current total ${sum}`;
    screen.body.replaceChildren(el('p', { class: 'arcade-sequence' }, picks.map(([pos, min]) => `${min > 0 ? '+' : '−'}${numbers[pos]}`).join(' ') || 'Start at 0'),
      el('div', { class: 'segmented', 'aria-label': 'Choose addition or subtraction' },
        button('Add', () => { sign = 1; draw(); }, { class: sign === 1 ? 'active' : '', 'aria-pressed': sign === 1 }),
        button('Subtract', () => { sign = -1; draw(); }, { class: sign === -1 ? 'active' : '', 'aria-pressed': sign === -1 })),
      el('div', { class: 'match-board' }, numbers.map((number, pos) => tile(String(number), () => { picks.push([pos, sign]); draw(); }, pos,
        { visible: true, disabled: picks.some(([i]) => i === pos) }))),
      won ? results('Challenge complete.', start) : el('div', { class: 'actions' },
        button('Undo choice', () => { picks.pop(); draw(); }, { disabled: picks.length < 1 }), button('Reset total', start)));
  }
  function start() { picks = []; sign = 1; draw(); }
  start();
  return screen.view;
}

function neighbours(index, size) {
  const row = Math.floor(index / size), column = index % size;
  return [index, row > 0 ? index - size : null, row < size - 1 ? index + size : null,
    column > 0 ? index - 1 : null, column < size - 1 ? index + 1 : null].filter(position => position !== null);
}

function gardenSwitches({ entry: [, size, startingMoves] }) {
  const screen = gameScreen();
  const grid = el('div', { class: `match-board arcade-grid-${size}`, 'aria-label': 'Garden switchboard' });
  const controls = el('div', { class: 'actions' });
  let board, moves;
  function flip(index) { neighbours(index, size).forEach(pos => { board[pos] = !board[pos]; }); }
  function draw() {
    const open = board.filter(Boolean).length;
    screen.status.textContent = open ? `${open} flowers open · ${moves.length} moves` : `Every flower closed in ${moves.length} moves.`;
    replaceBoard(grid, ...board.map((bloom, pos) => tile(`Tile ${pos + 1}, ${bloom ? 'flower open' : 'flower closed'}`,
      () => { moves.push(pos); flip(pos); draw(); }, pos, { visible: bloom, disabled: !open, text: bloom ? '🌸' : '·' })));
    controls.replaceChildren(button('Undo switch', () => { flip(moves.pop()); draw(); }, { disabled: moves.length === 0 }), button('Reset garden', start));
  }
  function start() { board = Array(size * size).fill(false); startingMoves.forEach(flip); moves = []; draw(); }
  screen.body.append(grid, controls);
  start();
  return screen.view;
}

const lines = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
const wonBoard = board => lines.find(([a, b, c]) => board[a] && board[a] === board[b] && board[a] === board[c]);
const nextMark = board => board.filter(mark => mark === 'X').length === board.filter(mark => mark === 'O').length ? 'X' : 'O';

function threeInRow({ entry: [, opening], mode }) {
  const screen = gameScreen();
  let board, player;
  const grid = el('div', { class: 'match-board arcade-grid-3', 'aria-label': 'Three in a row board' });
  function computer(mark) {
    const spots = shuffled(board.flatMap((item, pos) => item ? [] : [pos]));
    const threat = choice => spots.find(pos => {
      const copy = [...board];
      copy[pos] = choice;
      return wonBoard(copy);
    });
    const best = threat(mark) ?? threat(player) ?? (spots.includes(4) ? 4 : spots[0]);
    board[Math.random() < .75 ? best : spots[0]] = mark;
  }
  function draw() {
    const winning = wonBoard(board);
    const full = board.every(Boolean);
    const mark = nextMark(board);
    screen.status.textContent = winning ? `${board[winning[0]]} wins.` : full ? 'Draw.' :
      mode === 'solo' ? `You play ${player}. Pick an empty square.` : `${mark} to play.`;
    replaceBoard(grid, ...board.map((value, pos) => tile(`Square ${pos + 1}, ${value || 'empty'}`, () => {
      board[pos] = mark;
      if (mode === 'solo' && !wonBoard(board) && board.some(item => !item)) computer(nextMark(board));
      draw();
    }, pos, { visible: !!value, disabled: !!value || !!winning || full, text: value || '·' })));
  }
  function start() { board = [...opening]; player = nextMark(board); draw(); }
  screen.body.append(grid, button('New round', start));
  start();
  return screen.view;
}

function pebblePicks({ entry: [, initial, limit, leaveLast], mode }) {
  const screen = gameScreen();
  let stones, player, result;
  function pick(amount) {
    stones -= amount;
    if (stones === 0) { result = leaveLast ? 3 - player : player; return; }
    player = 3 - player;
  }
  function computer() {
    const preferred = (stones - Number(leaveLast)) % (limit + 1);
    const max = Math.min(stones, limit);
    const choice = preferred > 0 && Math.random() < .7 ? preferred : 1 + Math.floor(Math.random() * max);
    pick(choice);
    return choice;
  }
  function draw(lastMove) {
    const name = who => mode === 'solo' ? who === 1 ? 'You' : 'Bump Book' : `Player ${who}`;
    screen.status.textContent = result ? `${name(result)} ${mode === 'solo' && result === 1 ? 'win' : 'wins'}.` :
      `${stones} pebbles left · ${mode === 'solo' ? 'Your turn' : `${name(player)} to play`}`;
    screen.body.replaceChildren(el('p', {}, leaveLast ? 'The player who takes the last pebble loses.' : 'The player who takes the last pebble wins.'),
      lastMove ? el('p', { class: 'muted' }, `Bump Book took ${lastMove}.`) : null,
      result ? results('Round complete.', start) : el('div', { class: 'actions' },
        Array.from({ length: Math.min(stones, limit) }, (_, index) => button(`Take ${index + 1}`, () => {
          pick(index + 1);
          draw(mode === 'solo' && !result ? computer() : undefined);
        }))));
  }
  function start() { stones = initial; player = 1; result = 0; draw(); }
  start();
  return screen.view;
}

function guessPick({ entry: [, pack] }) {
  const screen = gameScreen();
  const rounds = pack.split('; ').map(item => item.split('|'));
  let round, choice, revealed, score;
  function draw() {
    if (round === rounds.length) {
      screen.status.textContent = 'Choices complete.';
      screen.body.replaceChildren(results(`You matched ${score} of ${rounds.length} choices.`, start));
      return;
    }
    const first = round % 2 === 0 ? 1 : 2;
    const [prompt, ...answers] = rounds[round];
    screen.status.textContent = `Choice ${round + 1} of ${rounds.length}`;
    screen.body.replaceChildren(el('strong', {}, prompt), el('p', {}, revealed || (choice === null ?
      `Player ${first}, choose without showing your partner.` : `Pass the phone. Player ${3 - first}, guess your partner’s choice.`)),
      revealed ? button('Next choice', () => { round++; choice = null; revealed = ''; draw(); }, { class: 'primary' }) :
        el('div', { class: 'actions' }, answers.map(answer => button(answer, () => {
          if (choice === null) choice = answer;
          else if (choice === answer) { score++; revealed = `You matched on “${choice}”.`; }
          else revealed = `Player ${first} picked “${choice}”. Tell each other what you liked about your choices.`;
          draw();
        }))));
  }
  function start() { round = 0; choice = null; revealed = ''; score = 0; draw(); }
  start();
  return screen.view;
}

function clueCourier({ entry: [, set] }) {
  const screen = gameScreen();
  const answers = set.split(' ');
  let round, score, visible;
  function draw() {
    if (round === answers.length) {
      screen.status.textContent = 'Clues complete.';
      screen.body.replaceChildren(results(`You guessed ${score} of ${answers.length} words together.`, start));
      return;
    }
    const giver = round % 2 === 0 ? 1 : 2;
    screen.status.textContent = `Word ${round + 1} of ${answers.length} · ${score} guessed`;
    screen.body.replaceChildren(...(visible ? [el('p', {}, `Player ${giver}, describe the word aloud without saying any part of it.`),
      el('strong', { class: 'arcade-sequence' }, answers[round]), el('div', { class: 'actions' }, [true, false].map(guessed =>
        button(guessed ? 'Partner guessed it' : 'Pass this word', () => { if (guessed) score++; round++; visible = false; draw(); })))] : [
      el('p', {}, `Pass the phone to Player ${giver}. Your partner looks away before you reveal the word.`),
      button('Reveal secret word', () => { visible = true; draw(); }, { class: 'primary' })]));
  }
  function start() { round = 0; score = 0; visible = false; draw(); }
  start();
  return screen.view;
}

export function arcadeGameView(game, mode) {
  return card(`${game.type.title} · ${game.title}`, el('p', { class: 'muted' }, game.type.description), game.type.create({ ...game, mode }));
}
