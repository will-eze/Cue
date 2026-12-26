import { createContext } from 'react';

// The themes behind the song and scripture editors, { name, style, bgPath } or null each: what a song in the open rundown
// follows, and the one behind the saved scripture look (used only when a rundown has no theme). OperatorView fills it in.
export const EditorTheme = createContext({ song: null, scripture: null });
