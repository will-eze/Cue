import React from 'react';
import Picture from './Picture';
import { BandFrame } from './LowerThirdBand';

// A small 16:9 picture of what a lower-third channel shows for ONE page of a presentation slide.
export default function LtBandPreview({ lines = [], title = '', style = null, fontScale = 1, bgPath = null, className = '' }) {
  const fill = { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' };
  return (
    <BandFrame className={`bg-black ${className}`} payload={{ type: 'content', elements: [], ltLines: lines, ltTitle: title, styleJson: style, ltFontScale: fontScale }}>
      {bgPath && !/\.(mp4|webm|mov|m4v|avi|mkv)$/i.test(bgPath) ? <Picture path={bgPath} style={fill} />
        : style?.bgCss ? <div style={{ ...fill, background: style.bgCss }} /> : null}
    </BandFrame>
  );
}
