// Codes de formatage Minecraft (§a, §l, §r...) pour les noms de packs
export const CODES = ['000000', '0000aa', '00aa00', '00aaaa', 'aa0000', 'aa00aa', 'ffaa00', 'aaaaaa',
                '555555', '5555ff', '55ff55', '55ffff', 'ff5555', 'ff55ff', 'ffff55', 'ffffff'];

export const strip = text => text.replace(/§./g, '');

export function formatted(text) {
  const out = document.createElement('span');
  out.className = 'mcfmt';
  let style = {};
  for (const [i, chunk] of text.split(/§(.)/).entries()) {
    if (i % 2) {   // un code
      const code = chunk.toLowerCase(), color = '0123456789abcdef'.indexOf(code);
      if (color >= 0) style = { color };            // une couleur annule les styles
      else if (code === 'r') style = {};
      else style = { ...style, [code]: true };
    } else if (chunk) {
      const span = document.createElement('span');
      span.textContent = chunk;
      if (style.color !== undefined) {
        const hex = CODES[style.color];
        span.style.color = '#' + hex;
        const shadow = [0, 2, 4].map(n => parseInt(hex.slice(n, n + 2), 16) >> 2).join(' ');
        span.style.textShadow = `2px 2px rgb(${shadow})`;
      }
      if (style.l) span.style.fontWeight = 'bold';
      if (style.o) span.style.fontStyle = 'italic';
      span.style.textDecoration = [style.n && 'underline', style.m && 'line-through'].filter(Boolean).join(' ');
      if (style.k) { span.className = 'obfuscated'; span.dataset.length = chunk.length; }
      out.append(span);
    }
  }
  return out;
}

// §k : caractères qui changent sans arrêt
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789#$%&?';
setInterval(() => {
  for (const span of document.querySelectorAll('.obfuscated')) {
    span.textContent = Array.from({ length: span.dataset.length },
      () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)]).join('');
  }
}, 80);
