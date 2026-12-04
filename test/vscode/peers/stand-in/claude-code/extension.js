// BSD 3-Clause License
// Copyright (c) 2026, Xnerv Wang
// All rights reserved.

'use strict';
/* The Claude Code stand-in of test/vscode/peers.js; ../source.js does the work. */
module.exports = { activate: (context) => require('../source').activateAs('claude-code', context), deactivate() {} };
