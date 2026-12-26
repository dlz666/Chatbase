import type { StaticFigure } from './bridge.ts';

export const MAX_SNAPSHOTS = 256;

// Capture and replay must agree on the CSS longhands. Reading style[i] after
// parsing "border" or "padding" returns individual sides, never the shorthand.
export const snapshotTags = new Set((
  'div section article header main aside figure figcaption p span strong b em i u s small sub sup mark ' +
  'h1 h2 h3 h4 h5 h6 hr br pre code kbd ul ol li dl dt dd blockquote table thead tbody tfoot tr th td ' +
  'caption colgroup col label button input select option optgroup progress meter output img a details summary ' +
  'time abbr del ins ruby rt rp bdi bdo wbr'
).split(' '));
export const snapshotControls = 'button,select,input,[role=slider],[role=button],[role=option],[role=radio],[role=tab],[role=switch],[role=checkbox]';
export const snapshotImage = /^data:image\/(?:png|gif|jpe?g|webp|avif|svg\+xml)[;,]/i;
export const typography = (
  'color font-family font-weight font-size font-style font-variant-numeric line-height letter-spacing word-spacing ' +
  'text-align text-indent text-transform text-shadow white-space word-break overflow-wrap direction tab-size ' +
  'color-scheme list-style-type list-style-position'
).split(' ');
const sides = ['top', 'right', 'bottom', 'left'];
export const layout = [
  ...('display box-sizing width height min-width min-height max-width max-height aspect-ratio ' +
    'border-collapse border-spacing table-layout caption-side background-color background-image ' +
    'background-size background-position-x background-position-y background-repeat background-clip background-origin ' +
    'box-shadow opacity overflow-x overflow-y object-fit object-position vertical-align accent-color position z-index ' +
    'transform transform-origin translate rotate scale flex-grow flex-shrink flex-basis flex-direction flex-wrap ' +
    'align-items align-self align-content justify-items justify-self justify-content order row-gap column-gap ' +
    'grid-template-columns grid-template-rows grid-template-areas grid-auto-flow grid-auto-columns grid-auto-rows ' +
    'grid-row-start grid-row-end grid-column-start grid-column-end text-decoration-line text-decoration-color ' +
    'text-decoration-style text-decoration-thickness text-overflow -webkit-line-clamp -webkit-box-orient ' +
    'clip-path float clear appearance').split(' '),
  ...sides.flatMap(s => [s, 'padding-' + s, 'margin-' + s, 'border-' + s + '-width',
    'border-' + s + '-style', 'border-' + s + '-color']),
  ...['top-left', 'top-right', 'bottom-left', 'bottom-right'].map(corner => 'border-' + corner + '-radius'),
];
export const snapshotProperties = new Set([...layout, ...typography]);

export function safeStyle(property: string, value: string) {
  if (!snapshotProperties.has(property) || !value || value.length > 4096 ||
      /[{}<>\\]|\/\*|(?:url|image|image-set|cross-fade|element|var|attr|paint|expression)\s*\(|javascript:|@import|!important/i.test(value)) return false;
  if (property === 'position') return /^(static|relative|absolute)$/.test(value);
  if (property === 'background-image') return /^(?:repeating-)?(?:linear|radial|conic)-gradient\(/i.test(value);
  return true;
}

export function snapshotLink(url: string) {
  return /^https?:\/\//i.test(url) && url.length <= 8192;
}

// Older captures saved unstyled list rows and standalone KaTeX as figures.
// They can use the original Markdown without breaking numbering or losing ink.
export function plainSnapshot(figure: StaticFigure, content: string, offset: number) {
  if (figure.staticControls || /data-tex=|<img|background-image:/.test(figure.html)) return false;
  if (/^\$\$[^$]+\$\$$/.test(figure.anchor)) return true;
  return /(?:^|\n)[ \t]*(?:[-*]|\d+\.)[ \t]+$/.test(content.slice(0, offset)) &&
    !/background-color.*background-color/s.test(figure.html.replace(/<code\b[^>]*>/g, ''));
}

export function oldDivider(figure: StaticFigure) {
  return figure.anchor === '［图示］' && figure.height <= 24 && figure.width > 120 &&
    /height: 1px;/.test(figure.html) && !/<img|background-clip:/.test(figure.html);
}
