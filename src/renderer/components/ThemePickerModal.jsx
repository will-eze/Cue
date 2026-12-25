import React from 'react';
import { PopupWindow } from '../ui/kit';
import ThemeBrowser from './ThemeBrowser';

// The list of themes in a window: from the rundown, or (with onPick) from the song and scripture editors.
export default function ThemePickerModal({ title = 'Themes', onClose, ...browser }) {
  return <PopupWindow full title={title} onClose={onClose}><ThemeBrowser {...browser} /></PopupWindow>;
}
