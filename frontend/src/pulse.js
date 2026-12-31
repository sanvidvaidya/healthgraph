// The heartbeat line behind the scroll story. It is a drawing, not a reading from Eleanor's record.

const bump = (p, centre, width) => Math.exp(-((p - centre) ** 2) / (2 * width * width));

/** Height of one heartbeat at phase p; every whole number starts a new beat. */
export function beat(p) {
  p -= Math.floor(p);
  return 0.12 * bump(p, 0.18, 0.03) - 0.16 * bump(p, 0.355, 0.012) + bump(p, 0.4, 0.015)
    - 0.3 * bump(p, 0.445, 0.014) + 0.22 * bump(p, 0.66, 0.045);
}

const ease = (t, from, to) => {
  const s = Math.max(0, Math.min(1, (t - from) / (to - from)));
  return s * s * (3 - 2 * s);
};

/** 1 is a full beat, 0 is flat: it goes flat as the order comes in and returns when the order is stopped. */
export const strength = (t) => 1 - ease(t, 6.3, 6.7) * (1 - ease(t, 7.75, 7.95));

const HEAD = 0.94; // where the bright dot sits, as a share of the width
const DELAY = 0.7; // how much story time the line shows from edge to dot

/** t is the story's own clock, so scrolling is what makes it beat. */
export function drawPulse(canvas, t, drawn, still) {
  paintLine(canvas, drawn, still ? 0 : t * 1.9, (share) => strength(t - (HEAD - share) * DELAY));
}

/** `drawn` (0 to 1) is how much of the line has appeared; level(share of the width) is how strong the beat is there. */
export function paintLine(canvas, drawn, shift, level) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;
  const scale = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
  }
  const c = canvas.getContext('2d');
  c.setTransform(scale, 0, 0, scale, 0, 0);
  c.clearRect(0, 0, width, height);
  if (drawn <= 0) return;

  const head = width * HEAD * drawn;
  const gap = Math.max(150, Math.min(250, width / 5));
  const y = (x) => height * 0.72 - height * 0.58 * beat(x / gap + shift) * level(x / width);

  c.beginPath();
  c.moveTo(0, y(0));
  for (let x = 1.5; x < head; x += 1.5) c.lineTo(x, y(x));
  c.lineTo(head, y(head));
  c.strokeStyle = '#86F2DE';
  c.lineJoin = 'round';
  c.lineCap = 'round';
  for (const [thick, alpha] of [[12, 0.07], [6, 0.14], [2, 0.95]]) {
    c.lineWidth = thick;
    c.globalAlpha = alpha;
    c.stroke();
  }
  c.fillStyle = '#FFFFFF';
  for (const [radius, alpha] of [[11, 0.16], [4, 1]]) {
    c.globalAlpha = alpha;
    c.beginPath();
    c.arc(head, y(head), radius, 0, Math.PI * 2);
    c.fill();
  }
  c.globalAlpha = 1;
}
