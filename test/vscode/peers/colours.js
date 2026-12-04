// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/*
 * The bar of a message from another conversation is drawn in the sender's title colour, the one the user gave it in a
 * session list (allConversations() names it), with the theme colour the session list paints that title with
 * (THEME_COLOR in src/session-list.js), and in the description colour when the sender has none.
 */
const THEME_COLOR = { red: 'charts.red', blue: 'charts.blue', green: 'charts.green', yellow: 'charts.yellow', purple: 'charts.purple',
  orange: 'charts.orange', pink: 'terminal.ansiBrightMagenta', cyan: 'terminal.ansiCyan' };
const NO_COLOUR = 'descriptionForeground';

/* The CSS of the bar for a sender with title colour `name`, or with none. */
const barCss = (name) => `var(--vscode-${(THEME_COLOR[name] || NO_COLOUR).replace(/\./g, '-')})`;

/* A message a supervisor sends in its own name has a fixed purple bar, whatever the supervisor's title colour: the
   purple of a message the supervisor passes on for the user, which all three agents' pages use. */
const SUPERVISOR_BAR = { dark: '#c084fc', light: '#7c3aed' };

module.exports = { THEME_COLOR, NO_COLOUR, SUPERVISOR_BAR, barCss };
