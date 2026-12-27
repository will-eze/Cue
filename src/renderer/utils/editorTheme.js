import { createContext } from 'react';

// The themes behind the song and scripture editors, { name, style, bgPath, bgId } or null each. OperatorView fills it in.
//   song       what a song in the open rundown follows
//   scripture  the default theme behind the saved scripture look, used only when a rundown has no theme
//   rundown    the open rundown's theme, which verses follow instead of that look
//   of(item)   what one rundown item follows, its own theme first
export const EditorTheme = createContext({ song: null, scripture: null, rundown: null, of: () => null });
