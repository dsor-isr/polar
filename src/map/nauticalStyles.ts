import { Fill, Icon, Stroke, Style, Text } from 'ol/style.js';
import type { NauticalMarker } from './overpass';

const colours: Record<string, string> = { red: '#f15a55', green: '#53d38c', yellow: '#ffdf58', black: '#25282e', white: '#f6f3df', blue: '#6ebeff', orange: '#f89e49', grey: '#a9afb7', brown: '#ae7952' };

// Deliberately simplified comparison symbols, not a complete nautical chart renderer.
export function nauticalSymbol(marker: NauticalMarker): string {
  const type = marker.type;
  const colourTag = marker.tags[`seamark:${type}:colour`] || marker.tags['seamark:light:colour'] || '';
  const category = marker.tags[`seamark:${type}:category`];
  const palette = colourTag.split(';').map((colour) => colours[colour]).filter(Boolean).slice(0, 4);
  const colour = palette[0] || (category === 'port' ? colours.red : category === 'starboard' ? colours.green : colours.yellow);
  let drawing: string;
  if (type.startsWith('buoy') || type === 'light_float') {
    const bands = (palette.length ? palette : [colour]).map((fill, index, all) => `<rect x="7" y="${15 + index * 15 / all.length}" width="22" height="${15 / all.length}" fill="${fill}"/>`).join('');
    drawing = `<defs><clipPath id="body"><path d="M18 13L28 28H8Z"/></clipPath></defs><path d="M18 7V15M11 31Q18 35 25 31" stroke="#e8eff0" stroke-width="2"/><g clip-path="url(#body)">${bands}</g><path d="M18 13L28 28H8Z" fill="none" stroke="#101c22" stroke-width="2"/><circle cx="18" cy="7" r="3" fill="${colour}" stroke="#101c22"/>`;
  } else if (type.includes('harbour') || type === 'marina' || type === 'anchorage' || type === 'berth') {
    drawing = '<circle cx="18" cy="19" r="14" fill="#19394b" stroke="#9bcfff" stroke-width="1.5"/><path d="M18 13V29M11 19H25M8 23Q18 36 28 23M8 23V28M28 23V28" fill="none" stroke="#e8eff0" stroke-width="2"/><circle cx="18" cy="10" r="3" fill="none" stroke="#e8eff0" stroke-width="2"/>';
  } else if (type.includes('light') || type === 'landmark' && marker.tags['seamark:landmark:category'] === 'lighthouse') {
    drawing = `<path d="M9 31L13 13H23L27 31Z" fill="#f6f3df" stroke="#101c22" stroke-width="2"/><path d="M12 22H24M12 15H24" stroke="#f15a55" stroke-width="3"/><path d="M18 2V6M4 10L9 12M32 10L27 12" stroke="#ffdf58" stroke-width="2"/><circle cx="18" cy="10" r="4" fill="${colour}" stroke="#101c22"/>`;
  } else if (type.startsWith('beacon')) {
    drawing = `<path d="M18 12V31M10 32H26" stroke="#101c22" stroke-width="5"/><path d="M18 12V31M10 32H26" stroke="#e8eff0" stroke-width="2"/><path d="M18 3L25 15H11Z" fill="${colour}" stroke="#101c22" stroke-width="2"/>`;
  } else if (type.includes('wreck') || type.includes('rock') || type === 'obstruction') {
    drawing = '<path d="M18 3L33 30H3Z" fill="#ffdf58" stroke="#101c22" stroke-width="2"/><path d="M18 11V21" stroke="#101c22" stroke-width="3"/><circle cx="18" cy="26" r="1.5" fill="#101c22"/>';
  } else {
    drawing = `<path d="M18 5L31 19L18 33L5 19Z" fill="${colour}" stroke="#101c22" stroke-width="2"/><circle cx="18" cy="19" r="3" fill="#101c22"/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="40" viewBox="0 0 36 40">${drawing}</svg>`;
}

export function nauticalStyle(marker: NauticalMarker): Style {
  return new Style({
    image: new Icon({ src: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(nauticalSymbol(marker))}`, anchor: [0.5, 0.8] }),
    text: marker.name ? new Text({ text: marker.name, offsetY: 17, font: '11px sans-serif', fill: new Fill({ color: '#f4f6f7' }), stroke: new Stroke({ color: '#102028', width: 3 }) }) : undefined,
  });
}
