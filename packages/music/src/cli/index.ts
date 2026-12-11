// The commands of the command line, for another command line that hosts them as its own: `main(argv, cwd,
// 'vos music')` answers `vos music render` with the code behind `vos-music render`, its usage lines and
// help written in the host's words.
export { COMMANDS, main, NAME, overview } from './main.ts'
export { type Command, type Where } from './command.ts'
