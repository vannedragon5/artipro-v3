import React from 'react';
import { imgUrl } from '../util';

export default function LecteurAudio({ url }) {
  if (!url) return null;
  return <audio controls preload="none" src={imgUrl(url)} className="w-full h-10" />;
}
