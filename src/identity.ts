export const brandColors = {
  paper: '#f7f5ee',
  evergreen: '#173e30',
  lightInk: '#fbfbef',
  brass: '#98692e',
  aperture: '#e8b675',
  dark: '#141d18',
} as const;

// Closed fills on a 24-unit grid. The sloping leaf opens into the counter.
export const thresholdPaths = [
  [
    ['M', 2.75, 21.4], ['L', 2.75, 10.75],
    ['C', 2.75, 5.82, 6.7, 2.35, 11.74, 2.35],
    ['C', 15.62, 2.35, 18.92, 3.89, 21.25, 6.1],
    ['L', 21.25, 19.5], ['L', 17.5, 18.28], ['L', 17.5, 7.97],
    ['C', 16.03, 6.73, 13.93, 6.1, 11.76, 6.1],
    ['C', 8.84, 6.1, 6.5, 8.09, 6.5, 10.99],
    ['L', 6.5, 20.17], ['Z'],
  ],
  [
    ['M', 9.05, 10.37], ['L', 14.93, 8.64], ['L', 14.93, 19.26],
    ['L', 9.05, 21.67], ['Z'],
  ],
] as const;

// Larger counters and closer optical crop for 16–32 px uses.
const microPaths = [
  [
    ['M', 1.65, 21.75], ['L', 1.65, 10.6],
    ['C', 1.65, 5.2, 6.1, 1.7, 11.65, 1.7],
    ['C', 15.92, 1.7, 19.72, 3.28, 22.35, 5.85],
    ['L', 22.35, 20.1], ['L', 18.42, 18.82], ['L', 18.42, 7.91],
    ['C', 16.63, 6.34, 14.03, 5.62, 11.73, 5.62],
    ['C', 8.4, 5.62, 5.58, 7.57, 5.58, 10.85],
    ['L', 5.58, 20.46], ['Z'],
  ],
  [
    ['M', 9.05, 10.52], ['L', 14.95, 8.7], ['L', 14.95, 19.82],
    ['L', 9.05, 22.24], ['Z'],
  ],
] as const;

export function thresholdSvg(ink = 'currentColor', leaf = ink, micro = false) {
  return (micro ? microPaths : thresholdPaths).map((path, index) =>
    `<path fill="${index === 0 ? ink : leaf}" d="${path.map(command => command.join(' ')).join(' ')}"/>`).join('');
}
