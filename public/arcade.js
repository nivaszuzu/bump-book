import { button, card, dateKey, el, empty, select, uid } from './ui.js';

const groups = {
  'Little dates': [
    'Share a no-phone breakfast and ask each other one real question.',
    'Take a short evening walk and each point out three things you normally pass.',
    'Build a snack board from favourites you can both enjoy.',
    'Order from a place you both loved early in your relationship.',
    'Watch a childhood film from each of your families across two evenings.',
    'Have a living-room picnic with a blanket and your favourite playlist.',
    'Visit a familiar bakery and choose something for each other.',
    'Read different books side by side and trade one favourite sentence.',
    'Spend ten minutes on the balcony listening for the sounds of your street.',
    'Make a shared puzzle and leave it out for easy ten-minute sessions.',
    'Make a list of local places you can visit together after the baby arrives.',
    'Pick one room for an evening of music with soft lighting and no chores.',
    'Watch the sunset from somewhere with a comfortable place to sit.',
    'Make tea or a drink you both like and compare your answers to one question.',
    'Choose a Tamil song from each decade you remember and listen in order.',
    'Hold a two-person film festival with a short film chosen by each of you.',
    'Play a favourite childhood board game for one round.',
    'Bring inexpensive flowers home and arrange them together.',
    'Try a nearby library, bookshop, or market at a quiet hour.',
    'Plan a low-key celebration for getting through a tiring week.',
  ],
  'Stories for baby': [
    'Record each of you telling the story of how you met.',
    'Write down the first words you said after finding out about the pregnancy.',
    'Make a list of the family nicknames you heard growing up.',
    'Record a short lullaby from each side of the family.',
    'Pick one family recipe and write the story behind it on a keepsake card.',
    'Take a photo in the same spot and write one sentence about today.',
    'Write your baby a letter together by alternating sentences.',
    'Make a playlist of songs you want the baby to hear growing up.',
    'Create a short guide to the neighbourhood the baby will come home to.',
    'Collect three photos of places that shaped you as children.',
    'Make a family timeline using an old photo for each person.',
    'Record a grandparent sharing a short story with your permission.',
    'Write down one thing you hope your baby learns from each of you.',
    'Make a prediction card and save it for a future birthday.',
    'Photograph the weather outside on a day that feels special.',
    'Record the ordinary sounds of your home for a short audio keepsake.',
    'Start a list of the books you want to read aloud together.',
    'Choose the stories and photos that belong on your baby book’s first page.',
    'Write a note about the first movement you noticed and how you felt.',
    'Write one page about a tradition you want your baby to experience.',
  ],
  'Make something': [
    'Choose colours for a small baby corner and sketch them on paper.',
    'Create a private collage using photos you already have.',
    'Fold a paper card for your baby and sign it together.',
    'Design an easy, printable page for monthly family photos.',
    'Decorate a keepsake box for scans, tiny notes, and cards.',
    'Make a simple drawing of your home and mark favourite spots.',
    'Learn to draw a favourite animal together from a beginner tutorial.',
    'Make a postcard about what life was like while waiting for the baby.',
    'Create a thumbnail album of five little moments from the last month.',
    'Draw a fictional map for a bedtime story you can finish later.',
    'Paint matching bookmarks for the books you will read to the baby.',
    'Write a three-line poem about one thing you saw outside today.',
    'Create a tiny list of comforting ideas for a difficult evening.',
    'Put your favourite music into a ten-song playlist without repeating an artist.',
    'Decorate the envelope for a letter your baby can open later.',
    'Organise favourite family photos and write a caption for one you both love.',
    'Make a coupon for a quiet break that you can give each other.',
    'Put together a simple menu for a family meal you both enjoy making.',
    'Choose a blank wall photo and make a simple arrangement on paper.',
    'Create an illustrated list of your best baby-name discoveries so far.',
  ],
  'Prepare together': [
    'Choose one hospital-bag item each to check, find, or pack together.',
    'List your questions for the next appointment and choose the three most important.',
    'Choose two freezer meals that you already know and like.',
    'Make a practical list of people who could help with meals or errands.',
    'Plan one small task your partner can take over on a low-energy day.',
    'Write your first draft of a visitor plan and discuss what feels comfortable.',
    'Agree on who to update first after the birth and how to contact them.',
    'Pick one drawer for everyday baby items and decide what goes into it.',
    'Set a small budget and brainstorm three things you can borrow or reuse.',
    'Choose the comfort items you would both like for the hospital.',
    'Organise appointment notes, contact numbers, and hospital details in one place.',
    'List the late-night snacks or drinks you both like to have on hand.',
    'Sort hand-me-downs together by size and label the next size you need.',
    'Discuss how you want to update each other about feeds and sleep.',
    'Plan how you’ll make space for a quiet meal in the early newborn days.',
    'Pick one corner where you can keep feeding supplies within reach.',
    'Talk about which housework can wait during the first weeks.',
    'Save your favourite birth and newborn photos into a shared shortlist.',
    'Pick a practical signal for when either of you needs a break.',
    'Choose one small preparation that would make tomorrow easier.',
  ],
  'Slow moments': [
    'Take turns saying one thing you appreciate about each other today.',
    'Share one hope and one worry without trying to solve either right away.',
    'Tell each other about a time you felt especially supported.',
    'Choose a song that matches your mood and explain why.',
    'Watch the rain or clouds together for five quiet minutes.',
    'Talk about one family saying that still makes you laugh.',
    'Look at an old photo and describe what you each remember differently.',
    'Read a short story aloud to each other, one paragraph at a time.',
    'Tell each other what a restful Sunday looks like now.',
    'Name three small things you want to keep doing as a couple after birth.',
    'Share something funny you believed as a child.',
    'Describe your favourite room from the home you grew up in.',
    'Each choose a photo that captures how you felt this week.',
    'Say what kind of help feels easiest to accept when you’re tired.',
    'Listen to an album from start to finish while relaxing together.',
    'Take turns finishing the sentence “One ordinary thing I’ll remember is…”',
    'Look through your lists of baby names and tell the story behind one choice.',
    'Write one encouraging line for your partner to find tomorrow.',
    'Ask what made each of you laugh most this week.',
    'Name one thing you’re looking forward to that has nothing to do with chores.',
  ],
};

export const qualityIdeas = Object.entries(groups).flatMap(([category, items], groupIndex) =>
  items.map((text, index) => ({ id: `idea-${groupIndex + 1}-${index + 1}`, category, text })));

function shuffle(items) {
  const result = [...items];
  for (let index = result.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [result[index], result[other]] = [result[other], result[index]];
  }
  return result;
}

function matching() {
  const symbols = [['🌸', 'Flower'], ['🌙', 'Moon'], ['🧸', 'Teddy'], ['🌈', 'Rainbow'], ['⭐', 'Star'], ['🍓', 'Strawberry']];
  let deck = [];
  let open = [];
  let matched = new Set();
  let moves = 0;
  const board = el('div', { class: 'match-board', 'aria-label': 'Memory match cards' });
  const score = el('p', { class: 'muted', 'aria-live': 'polite' });
  function draw() {
    const focus = Array.from(board.children).indexOf(document.activeElement);
    score.textContent = matched.size === deck.length ? `All pairs found in ${moves} moves!` : `${matched.size / 2} of 6 pairs · ${moves} moves`;
    board.replaceChildren(...deck.map(([glyph, name], index) => {
      const visible = open.includes(index) || matched.has(index);
      return button(visible ? glyph : '?', () => reveal(index), {
        class: `match-tile${visible ? ' flipped' : ''}`,
        'aria-label': visible ? name : `Hidden card ${index + 1}`,
        'aria-pressed': visible,
      });
    }));
    if (focus >= 0) board.children[focus]?.focus();
  }
  function reveal(index) {
    if (matched.has(index) || open.includes(index)) return;
    if (open.length === 2) open = [];
    open.push(index);
    if (open.length === 2) {
      moves++;
      if (deck[open[0]] === deck[open[1]]) {
        for (const position of open) matched.add(position);
        open = [];
      }
    }
    draw();
  }
  function start() {
    deck = shuffle([...symbols, ...symbols]);
    open = [];
    matched = new Set();
    moves = 0;
    draw();
  }
  start();
  return card('Match the pairs', score, board, button('New game', start));
}

function couples() {
  const questions = [
    ['Your movie-night pick', 'Comedy', 'Mystery'], ['A relaxed date', 'Sunset walk', 'Picnic at home'],
    ['A keepsake you would make first', 'Photo album', 'Letters'], ['Your ideal playlist', 'Old favourites', 'New discoveries'],
    ['A weekend plan', 'Bookshop visit', 'Tabletop game'], ['An afternoon snack', 'Savoury bites', 'Fruit and yoghurt'],
    ['A bedtime story', 'A family favourite', 'A story you invent'], ['A small celebration', 'Make a meal', 'Spend time outside'],
  ];
  let question = 0;
  let first = null;
  let revealed = false;
  const slot = el('div', { class: 'stack' });
  function draw() {
    const [prompt, ...answers] = questions[question];
    slot.replaceChildren(el('strong', {}, prompt),
      el('p', { class: 'muted', 'aria-live': 'polite' }, revealed ? revealed : first === null ? 'Player 1, choose in secret.' : 'Pass the phone to Player 2. Guess Player 1’s answer.'),
      revealed ? button('Next question', () => {
        question = (question + 1) % questions.length;
        first = null;
        revealed = false;
        draw();
      }) : el('div', { class: 'actions' }, answers.map(answer => button(answer, () => {
        if (first === null) first = answer;
        else revealed = answer === first ? `You matched! You both chose ${answer.toLowerCase()}.` : `Player 1 chose ${first.toLowerCase()}. Tell each other why.`;
        draw();
      }, { class: 'primary' }))));
  }
  draw();
  return card('Guess my pick', slot);
}

let arcadeTab = 'games';
let ideaFilter = 'All ideas';
let pickedIdea;

function ideas(ctx) {
  const flags = new Map(ctx.state.records.filter(row => row.kind === 'quality-idea').map(row => [row.ideaId, row]));
  const choice = select('ideaFilter', ['All ideas', ...Object.keys(groups), 'Favourites', 'Completed'], ideaFilter, { 'aria-label': 'Filter quality-time ideas' });
  const list = el('div', { class: 'stack compact arcade-ideas' });
  const matches = () => qualityIdeas.filter(idea =>
    ideaFilter === 'All ideas' || ideaFilter === idea.category ||
    (ideaFilter === 'Favourites' && flags.get(idea.id)?.favorite) || (ideaFilter === 'Completed' && flags.get(idea.id)?.done));
  function mark(idea, fieldName) {
    return ctx.commit(draft => {
      let row = draft.records.find(item => item.kind === 'quality-idea' && item.ideaId === idea.id);
      if (!row) {
        row = { id: uid(), kind: 'quality-idea', date: dateKey(), ideaId: idea.id, done: false, favorite: false };
        draft.records.push(row);
      }
      row[fieldName] = !row[fieldName];
    });
  }
  function line(idea) {
    const flag = flags.get(idea.id);
    return el('div', { class: 'record idea-row stack compact' },
      el('strong', {}, idea.text), el('span', { class: 'muted' }, idea.category),
      el('div', { class: 'actions' },
        button(flag?.favorite ? '★ Saved' : '☆ Save', () => mark(idea, 'favorite'), { 'aria-pressed': !!flag?.favorite }),
        button(flag?.done ? '✓ Done' : 'Mark done', () => mark(idea, 'done'), { 'aria-pressed': !!flag?.done })));
  }
  function draw() {
    const filtered = matches();
    list.replaceChildren(pickedIdea ? card('Your pick', line(pickedIdea)) : '',
      filtered.length ? el('div', { class: 'stack compact' }, filtered.map(line)) : empty('No ideas in this view yet'));
  }
  choice.addEventListener('change', () => { ideaFilter = choice.value; pickedIdea = undefined; draw(); });
  draw();
  return card('100 quality-time ideas', el('div', { class: 'toolbar' }, choice, button('Pick an idea', () => {
    const pool = matches().filter(idea => idea.id !== pickedIdea?.id);
    if (pool.length) pickedIdea = pool[Math.floor(Math.random() * pool.length)];
    draw();
  }, { class: 'primary' })), list);
}

export function renderArcade(ctx) {
  ctx.root.append(el('div', { class: 'segmented', 'aria-label': 'Arcade sections' }, [
    ['games', 'Mini-Arcade'], ['ideas', '100 Quality-Time Ideas'],
  ].map(([id, label]) => button(label, () => { arcadeTab = id; ctx.rerender(); }, { class: arcadeTab === id ? 'active' : '', 'aria-pressed': arcadeTab === id }))),
  arcadeTab === 'games' ? el('div', { class: 'dashboard-columns' }, matching(), couples()) : ideas(ctx));
}
