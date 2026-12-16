// Generates the bundled Food QR demo dish artwork as lightweight, original SVGs.
// Run with: node scripts/generate-dish-art.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.resolve(__dirname, '../apps/web/public/demo-images');
fs.mkdirSync(outDir, { recursive: true });

const esc = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function leaf(x, y, rotate = 0, scale = 1, fill = '#3F7A52', opacity = 0.9) {
  return `<g transform="translate(${x} ${y}) rotate(${rotate}) scale(${scale})" opacity="${opacity}"><path d="M0 0 C14 -18 40 -20 58 -4 C42 14 16 16 0 0Z" fill="${fill}"/><path d="M4 -1 C20 -3 36 -3 52 -4" stroke="#ffffff" stroke-opacity=".35" stroke-width="1.6" fill="none"/></g>`;
}

function steam(x, y, opacity = 0.35) {
  return `<g stroke="#fff" stroke-width="5" stroke-linecap="round" fill="none" opacity="${opacity}">
    <path d="M${x} ${y} C${x - 14} ${y - 26} ${x + 14} ${y - 44} ${x} ${y - 72}"/>
    <path d="M${x + 34} ${y + 6} C${x + 20} ${y - 20} ${x + 48} ${y - 40} ${x + 34} ${y - 66}"/>
    <path d="M${x - 34} ${y + 8} C${x - 46} ${y - 14} ${x - 22} ${y - 28} ${x - 34} ${y - 52}"/>
  </g>`;
}

function plateBase(rim = '#F8F1E4', inner = '#EFE5D3') {
  return `
    <ellipse cx="320" cy="286" rx="212" ry="146" fill="rgba(20,16,10,.16)" filter="url(#blur)"/>
    <ellipse cx="320" cy="264" rx="216" ry="170" fill="${rim}"/>
    <ellipse cx="320" cy="264" rx="186" ry="143" fill="${inner}"/>
    <ellipse cx="320" cy="264" rx="196" ry="153" fill="none" stroke="#fff" stroke-opacity=".7" stroke-width="2"/>
    <path d="M142 222 A200 152 0 0 1 236 132" stroke="#fff" stroke-opacity=".85" stroke-width="6" fill="none" stroke-linecap="round"/>
  `;
}

function chutneyBowl(cx = 462, cy = 330, fill = '#3E6B45') {
  return `<g><ellipse cx="${cx}" cy="${cy + 5}" rx="42" ry="26" fill="rgba(20,16,10,.18)"/><ellipse cx="${cx}" cy="${cy}" rx="40" ry="25" fill="#F4EBDD"/><ellipse cx="${cx}" cy="${cy}" rx="31" ry="18" fill="${fill}"/><ellipse cx="${cx - 8}" cy="${cy - 5}" rx="12" ry="5" fill="#fff" opacity=".16"/></g>`;
}

const archetypes = {
  curry({ food = '#C4622D', foodDark = '#8F3E1C', light = '#F2B05E', pieces = '#F6E3C2', piecesCount = 4, green = false }) {
    const cubes = Array.from({ length: piecesCount }, (_, i) => {
      const x = 262 + (i % 2) * 86 + (i > 1 ? 22 : 0);
      const y = 236 + Math.floor(i / 2) * 50 + (i % 2) * 8;
      return `<rect x="${x}" y="${y}" width="58" height="44" rx="12" fill="${pieces}" transform="rotate(${i % 2 ? -8 : 7} ${x + 29} ${y + 22})"/><rect x="${x + 6}" y="${y + 6}" width="46" height="10" rx="5" fill="#fff" opacity=".3" transform="rotate(${i % 2 ? -8 : 7} ${x + 29} ${y + 22})"/>`;
    }).join('');
    return `
      ${plateBase('#F7EFE1', '#EFE3D0')}
      <ellipse cx="322" cy="292" rx="148" ry="96" fill="rgba(20,16,10,.2)"/>
      <path d="M186 268 C186 344 240 382 322 382 C404 382 458 344 458 268 Z" fill="#F6EDDD"/>
      <path d="M200 280 C206 336 252 366 322 366 C392 366 438 336 444 280 Z" fill="#263A32"/>
      <ellipse cx="322" cy="268" rx="132" ry="78" fill="url(#food)"/>
      <ellipse cx="322" cy="264" rx="116" ry="64" fill="${foodDark}" opacity=".28"/>
      <path d="M236 270 C260 232 384 228 412 266 C420 300 360 322 300 318 C248 314 226 294 236 270Z" fill="${food}"/>
      ${cubes}
      <path d="M278 268 C300 246 352 252 366 274 C346 286 302 284 278 268Z" fill="${light}" opacity=".9"/>
      <path d="M300 262 C318 254 336 256 348 268" stroke="#fff" stroke-width="7" stroke-linecap="round" fill="none" opacity=".8"/>
      ${green ? leaf(352, 246, -28, 0.62, '#2F6B45') + leaf(300, 300, 150, 0.5, '#3A7A4F') : ''}
      <g fill="#2F6B45">${Array.from({ length: 9 }, (_, i) => `<circle cx="${262 + i * 14 + (i % 3) * 5}" cy="${286 + Math.sin(i) * 12}" r="2.6" opacity=".85"/>`).join('')}</g>
    `;
  },

  grill({ char = 'rgba(30,14,8,.55)', garnish = '#F2E7D5', lemon = true, skewer = false }) {
    const pieces = Array.from({ length: 6 }, (_, i) => {
      const x = 242 + (i % 3) * 62 + (i > 2 ? 20 : 0);
      const y = 204 + Math.floor(i / 3) * 66 + (i % 3) * 6;
      return `<g transform="rotate(${i % 2 ? 12 : -10} ${x + 36} ${y + 28})">
        <rect x="${x}" y="${y}" width="72" height="56" rx="20" fill="url(#food)"/>
        <path d="M${x + 12} ${y + 18} C${x + 28} ${y + 10} ${x + 46} ${y + 16} ${x + 58} ${y + 22}" stroke="${char}" stroke-width="6" stroke-linecap="round" fill="none"/>
        <path d="M${x + 10} ${y + 36} C${x + 28} ${y + 30} ${x + 44} ${y + 40} ${x + 60} ${y + 34}" stroke="${char}" stroke-width="4" stroke-linecap="round" fill="none" opacity=".7"/>
        <ellipse cx="${x + 22}" cy="${y + 12}" rx="16" ry="5" fill="#fff" opacity=".22"/>
      </g>`;
    }).join('');
    return `
      ${plateBase()}
      <ellipse cx="322" cy="282" rx="168" ry="104" fill="#E9DCC6"/>
      ${skewer ? `<g stroke="#C9B28D" stroke-width="6" stroke-linecap="round"><path d="M170 236 L470 340"/><path d="M190 330 L462 214"/></g>` : ''}
      ${pieces}
      ${!skewer ? `<g><ellipse cx="232" cy="336" rx="52" ry="26" fill="none" stroke="#C7A6D6" stroke-width="7"/><ellipse cx="232" cy="330" rx="45" ry="20" fill="none" stroke="#E8D6F0" stroke-width="5"/><ellipse cx="414" cy="348" rx="42" ry="21" fill="none" stroke="#C7A6D6" stroke-width="6"/></g>` : ''}
      ${lemon ? `<g transform="translate(406 206) rotate(-18)"><path d="M0 0 C26 -20 66 -20 92 0 C66 20 26 20 0 0Z" fill="#F4D24E"/><path d="M8 0 C30 -11 62 -11 84 0 C62 11 30 11 8 0Z" fill="#FBEA9E"/><path d="M46 0 L84 0 M46 0 L72 -8 M46 0 L72 8" stroke="#E7C447" stroke-width="2"/></g>` : ''}
      ${chutneyBowl(476, 326, '#4C7A45')}
      ${garnish === 'mint' ? leaf(290, 312, 18, 0.55, '#2F6B45') + leaf(318, 320, -30, 0.42, '#3A7A4F') : ''}
      <g fill="#fff" opacity=".8">${Array.from({ length: 7 }, (_, i) => `<circle cx="${236 + i * 8}" cy="${306 + (i % 2) * 6}" r="2.2"/>`).join('')}</g>
    `;
  },

  bread({ bread = '#E9BE78', breadDark = '#B77B3A', butter = '#F8E3A1', count = 3 }) {
    const naans = Array.from({ length: count }, (_, i) => {
      const cx = 300 + i * 14;
      const cy = 300 - i * 32;
      return `<g transform="rotate(${-14 + i * 9} ${cx} ${cy})">
        <ellipse cx="${cx}" cy="${cy + 8}" rx="142" ry="66" fill="rgba(20,16,10,.18)"/>
        <path d="M${cx - 140} ${cy} C${cx - 128} ${cy - 58} ${cx - 40} ${cy - 72} ${cx + 26} ${cy - 60} C${cx + 104} ${cy - 54} ${cx + 146} ${cy - 16} ${cx + 136} ${cy + 14} C${cx + 120} ${cy + 52} ${cx + 30} ${cy + 62} ${cx - 34} ${cy + 54} C${cx - 100} ${cy + 50} ${cx - 148} ${cy + 26} ${cx - 140} ${cy}Z" fill="${bread}"/>
        <path d="M${cx - 114} ${cy - 8} C${cx - 84} ${cy - 46} ${cx - 20} ${cy - 50} ${cx + 34} ${cy - 44}" stroke="#fff" stroke-opacity=".35" stroke-width="7" fill="none" stroke-linecap="round"/>
        <g fill="${breadDark}" opacity=".65"><ellipse cx="${cx - 64}" cy="${cy - 12}" rx="22" ry="12"/><ellipse cx="${cx + 28}" cy="${cy + 16}" rx="18" ry="10"/><ellipse cx="${cx + 74}" cy="${cy - 14}" rx="16" ry="9"/><ellipse cx="${cx - 16}" cy="${cy + 26}" rx="14" ry="8"/></g>
        <g fill="#2F6B45" opacity=".8"><circle cx="${cx + 10}" cy="${cy - 20}" r="3.4"/><circle cx="${cx - 36}" cy="${cy + 12}" r="3"/><circle cx="${cx + 62}" cy="${cy + 8}" r="3"/><circle cx="${cx - 86}" cy="${cy + 14}" r="2.6"/></g>
      </g>`;
    }).join('');
    return `${plateBase('#F6EFE2', '#EADDC6')}${naans}
      <g transform="translate(322 196) rotate(-8)"><rect x="-34" y="-20" width="68" height="40" rx="10" fill="${butter}"/><rect x="-34" y="-20" width="68" height="12" rx="6" fill="#fff" opacity=".45"/></g>
      ${leaf(442, 344, -18, 0.5, '#2F6B45')}`;
  },

  rice({ rice = '#F5E7C6', spice = '#E79A2E', dark = '#6B3F24', leafColor = '#2F6B45', bowl = '#A65B34' }) {
    const grains = Array.from({ length: 34 }, (_, i) => {
      const angle = (i / 34) * Math.PI * 2;
      const rx = 92 + (i % 4) * 14;
      const ry = 56 + (i % 3) * 12;
      const x = 306 + Math.cos(angle) * rx;
      const y = 268 + Math.sin(angle) * ry * 0.62 - (i % 2) * 8;
      return `<rect x="${x}" y="${y}" width="14" height="5" rx="2.5" fill="${i % 5 === 0 ? spice : i % 3 === 0 ? '#fff' : rice}" transform="rotate(${(i * 53) % 180} ${x} ${y})" opacity=".95"/>`;
    }).join('');
    return `
      ${plateBase('#F6EEE0', '#EADBC2')}
      <ellipse cx="306" cy="318" rx="168" ry="62" fill="rgba(20,16,10,.22)"/>
      <path d="M176 250 C176 338 226 356 306 356 C386 356 440 336 440 250 Z" fill="${bowl}"/>
      <path d="M190 258 C198 322 240 340 306 340 C372 340 416 322 424 258 Z" fill="#2A3A32"/>
      <ellipse cx="306" cy="252" rx="126" ry="78" fill="url(#food)"/>
      <path d="M214 262 C222 200 264 170 308 170 C356 170 398 202 402 262 C372 294 246 296 214 262Z" fill="${rice}"/>
      <path d="M238 246 C258 206 300 188 346 202 C364 214 374 236 372 252 C342 274 268 272 238 246Z" fill="${spice}" opacity=".55"/>
      <path d="M252 214 C270 196 300 186 326 190" stroke="#fff" stroke-opacity=".5" stroke-width="7" fill="none" stroke-linecap="round"/>
      ${grains}
      <g fill="${dark}"><ellipse cx="272" cy="228" rx="15" ry="5" transform="rotate(24 272 228)"/><ellipse cx="332" cy="240" rx="14" ry="5" transform="rotate(-32 332 240)"/><ellipse cx="306" cy="204" rx="13" ry="4" transform="rotate(8 306 204)"/></g>
      ${leaf(300, 196, -24, 0.5, leafColor) + leaf(340, 206, 20, 0.42, leafColor)}
      ${chutneyBowl(478, 330, '#F1EADF')}
      ${steam(298, 168, 0.28)}
    `;
  },

  drink({ top = '#FFF8EC', glass = 'rgba(255,255,255,.35)', garnish = 'pistachio' }) {
    const bits = garnish === 'chaas'
      ? `<g fill="#7C6A4A" opacity=".75">${Array.from({ length: 16 }, (_, i) => `<circle cx="${276 + (i * 37) % 90}" cy="${202 + (i * 23) % 120}" r="2.4"/>`).join('')}</g>`
      : `<g fill="#7BA05B">${Array.from({ length: 9 }, (_, i) => `<rect x="${274 + (i * 31) % 84}" y="${170 + (i * 17) % 30}" width="8" height="4" rx="2" transform="rotate(${i * 24} ${278 + (i * 31) % 84} ${172 + (i * 17) % 30})"/>`).join('')}</g>`;
    return `
      ${plateBase('#F4ECDF', '#E8DBC4')}
      <ellipse cx="322" cy="374" rx="96" ry="22" fill="rgba(20,16,10,.22)"/>
      <path d="M254 140 L394 140 L376 356 C374 372 356 380 324 380 C292 380 274 372 272 356 Z" fill="${glass}" stroke="#fff" stroke-opacity=".55" stroke-width="4"/>
      <path d="M266 200 L382 200 L368 350 C366 362 350 368 324 368 C298 368 282 362 280 350 Z" fill="url(#food)"/>
      <path d="M262 176 L386 176 L382 214 L266 214 Z" fill="${top}" opacity=".95"/>
      <ellipse cx="324" cy="178" rx="62" ry="15" fill="${top}"/>
      ${bits}
      <path d="M286 152 L294 338" stroke="#fff" stroke-opacity=".5" stroke-width="8" stroke-linecap="round"/>
      ${garnish === 'mint' || garnish === 'pistachio' ? leaf(330, 168, -20, 0.62, '#2F6B45') + leaf(306, 164, 200, 0.48, '#3A7A4F') : ''}
      <g transform="translate(350 122) rotate(18)"><rect x="0" y="0" width="12" height="150" rx="6" fill="#D9A05B"/><rect x="0" y="0" width="12" height="150" rx="6" fill="#fff" opacity=".25"/></g>
    `;
  },

  dessert({ kind = 'jamun' }) {
    if (kind === 'phirni') {
      return `${plateBase('#F6EFE3', '#EADDC8')}
        <ellipse cx="320" cy="300" rx="150" ry="92" fill="rgba(20,16,10,.18)"/>
        <path d="M188 262 C188 340 242 372 320 372 C398 372 452 340 452 262 Z" fill="#D9B78D"/>
        <ellipse cx="320" cy="258" rx="134" ry="84" fill="#F7EEDC"/>
        <ellipse cx="320" cy="262" rx="112" ry="64" fill="#FBF4E6"/>
        <path d="M268 262 C286 246 356 246 374 264 C350 282 290 282 268 262Z" fill="#F0D9AF" opacity=".8"/>
        <g stroke="#E08A2B" stroke-width="4" stroke-linecap="round" fill="none"><path d="M282 250 C300 238 318 256 336 242"/><path d="M310 274 C330 262 350 276 366 262"/><path d="M262 270 C276 264 288 272 296 264"/></g>
        <g fill="#7BA05B"><rect x="300" y="236" width="11" height="5" rx="2.5" transform="rotate(-24 305 238)"/><rect x="340" y="268" width="11" height="5" rx="2.5" transform="rotate(30 345 270)"/><rect x="276" y="282" width="10" height="5" rx="2.5" transform="rotate(12 281 284)"/></g>
        <g fill="#fff" opacity=".8"><circle cx="292" cy="262" r="3"/><circle cx="346" cy="246" r="3.4"/><circle cx="326" cy="282" r="2.6"/></g>
      `;
    }
    const jamuns = [[284, 262, 44], [356, 252, 46], [322, 304, 42]].map(([cx, cy, r]) => `
      <circle cx="${cx}" cy="${cy + 6}" r="${r}" fill="rgba(40,16,8,.25)"/>
      <circle cx="${cx}" cy="${cy}" r="${r}" fill="#7C3B1D"/>
      <circle cx="${cx}" cy="${cy}" r="${r - 8}" fill="url(#food)"/>
      <ellipse cx="${cx - 12}" cy="${cy - 14}" rx="12" ry="7" fill="#fff" opacity=".28" transform="rotate(-28 ${cx - 12} ${cy - 14})"/>`).join('');
    return `${plateBase('#F6EEE2', '#EADBC6')}
      <ellipse cx="320" cy="306" rx="156" ry="88" fill="rgba(20,16,10,.18)"/>
      <path d="M176 272 C176 344 240 374 322 374 C404 374 466 344 466 272 Z" fill="#EFE2CD"/>
      <ellipse cx="321" cy="272" rx="142" ry="82" fill="#C98A3E"/>
      <ellipse cx="321" cy="270" rx="126" ry="70" fill="#B4762F"/>
      ${jamuns}
      <g transform="translate(240 318) rotate(-12)"><ellipse cx="0" cy="0" rx="15" ry="9" fill="#E9A6A6"/><ellipse cx="8" cy="-6" rx="13" ry="8" fill="#F3C1C1"/></g>
      <g fill="#7BA05B"><rect x="380" y="316" width="11" height="5" rx="2.5" transform="rotate(24 385 318)"/><rect x="352" y="334" width="10" height="5" rx="2.5" transform="rotate(-16 357 336)"/></g>
    `;
  },

  kebab() {
    const kebabs = [0, 1, 2].map((i) => {
      const cx = 282 + i * 26;
      const cy = 296 - i * 34;
      return `<g transform="rotate(${-18 + i * 4} ${cx} ${cy})">
        <ellipse cx="${cx}" cy="${cy + 6}" rx="108" ry="44" fill="rgba(40,24,10,.25)"/>
        <ellipse cx="${cx}" cy="${cy}" rx="108" ry="42" fill="#D9A45F"/>
        <ellipse cx="${cx}" cy="${cy - 4}" rx="102" ry="37" fill="#EFCB8F"/>
        <g fill="#B9762F" opacity=".7"><ellipse cx="${cx - 50}" cy="${cy - 4}" rx="15" ry="8"/><ellipse cx="${cx + 18}" cy="${cy + 4}" rx="17" ry="9"/><ellipse cx="${cx + 58}" cy="${cy - 10}" rx="12" ry="7"/></g>
        <path d="M${cx - 84} ${cy - 12} C${cx - 40} ${cy - 30} ${cx + 40} ${cy - 28} ${cx + 84} ${cy - 12}" stroke="#fff" stroke-opacity=".35" stroke-width="6" fill="none" stroke-linecap="round"/>
      </g>`;
    }).join('');
    return `${plateBase()}${kebabs}
      <ellipse cx="440" cy="304" rx="76" ry="50" fill="#B64E58"/><ellipse cx="440" cy="300" rx="64" ry="40" fill="#D06B72"/><ellipse cx="426" cy="292" rx="22" ry="10" fill="#fff" opacity=".2"/>
      ${leaf(292, 190, -18, 0.55, '#2F6B45')}
      <g fill="#fff" opacity=".85">${Array.from({ length: 7 }, (_, i) => `<circle cx="${230 + i * 10}" cy="${326 + (i % 2) * 5}" r="2.2"/>`).join('')}</g>`;
  },

  chaap() {
    return archetypes.grill({ food: '#E3B16A', foodDark: '#B67C3A', char: 'rgba(120,66,20,.55)', garnish: 'mint', skewer: true });
  },
};

const palettes = {
  terracotta: ['#D98B61', '#9C4E2E', '#F2C894', '#7A3520'],
  olive: ['#8E9C5B', '#566331', '#D7D4A2', '#39431F'],
  saffron: ['#E9B45C', '#B7742A', '#FBE3B3', '#83501B'],
  forest: ['#4C7A63', '#264B3B', '#B7D2B8', '#193328'],
  cream: ['#E6D5BC', '#B9A282', '#FBF4E7', '#8A7457'],
  plum: ['#8F5B70', '#5B3347', '#D9B5C5', '#3D2130'],
  teal: ['#5B8D89', '#2F5B59', '#BFDAD5', '#214342'],
  rose: ['#D18E85', '#974E47', '#F4CDC4', '#6B332E'],
};

const DISHES = [
  { slug: 'paneer-tikka', label: 'Paneer Tikka', palette: 'terracotta', archetype: 'grill', food: '#D78343', foodDark: '#93481F', char: '#5E2A12', garnish: 'mint' },
  { slug: 'malai-tikka', label: 'Chicken Malai Tikka', palette: 'cream', archetype: 'grill', food: '#F0D6A4', foodDark: '#C8A16C', char: '#B08144', garnish: 'mint' },
  { slug: 'dahi-kebab', label: 'Dahi Ke Kebab', palette: 'rose', archetype: 'kebab', food: '#E2A85B' },
  { slug: 'tandoori-chicken', label: 'Tandoori Chicken', palette: 'terracotta', archetype: 'grill', food: '#B8512A', foodDark: '#7A2F15', char: '#35160A' },
  { slug: 'tandoori-mushroom', label: 'Tandoori Mushroom', palette: 'olive', archetype: 'chaap', food: '#B58B5D', foodDark: '#8A623B', char: '#4E341C', garnish: 'mint' },
  { slug: 'soya-chaap', label: 'Soya Chaap Tikka', palette: 'olive', archetype: 'chaap', food: '#E2B878', foodDark: '#B4823F', char: '#7B4E1E', garnish: 'mint' },
  { slug: 'dal-makhani', label: 'Dal Makhani', palette: 'plum', archetype: 'curry', food: '#5C362B', foodDark: '#2E1712', light: '#B8774C', pieces: '#F4E8D5', piecesCount: 0, green: true },
  { slug: 'butter-chicken', label: 'Butter Chicken', palette: 'saffron', archetype: 'curry', food: '#D9692C', foodDark: '#9A3F16', light: '#F6B066', pieces: '#F3D9B5', piecesCount: 4 },
  { slug: 'paneer-lababdar', label: 'Paneer Lababdar', palette: 'terracotta', archetype: 'curry', food: '#CB5A2F', foodDark: '#8B3417', light: '#F2A25E', pieces: '#FBF0DD', piecesCount: 4 },
  { slug: 'laal-maas', label: 'Laal Maas', palette: 'plum', archetype: 'curry', food: '#9E2F24', foodDark: '#5C140F', light: '#E2774E', pieces: '#6E3A22', piecesCount: 4, green: true },
  { slug: 'chole', label: 'Amritsari Chole', palette: 'saffron', archetype: 'curry', food: '#8C5630', foodDark: '#4F2B14', light: '#D99A5D', pieces: '#E9C27F', piecesCount: 4, green: true },
  { slug: 'butter-naan', label: 'Butter Naan', palette: 'cream', archetype: 'bread', bread: '#EBC084', breadDark: '#B57635' },
  { slug: 'garlic-naan', label: 'Garlic Naan', palette: 'olive', archetype: 'bread', bread: '#E6B676', breadDark: '#A76A2E' },
  { slug: 'veg-biryani', label: 'Subz Dum Biryani', palette: 'forest', archetype: 'rice', rice: '#F5E7C6', spice: '#E39A35', leafColor: '#2F6B45' },
  { slug: 'chicken-biryani', label: 'Murgh Dum Biryani', palette: 'saffron', archetype: 'rice', rice: '#F6E1B6', spice: '#E0902A', leafColor: '#2F6B45' },
  { slug: 'lassi', label: 'Sweet Lassi', palette: 'saffron', archetype: 'drink', food: '#F1E1C0', foodDark: '#D9C094', top: '#FFF9EE', tint: '#E8C88E', garnish: 'pistachio' },
  { slug: 'chaas', label: 'Masala Chaas', palette: 'teal', archetype: 'drink', food: '#EEF2E4', foodDark: '#D5DDC2', top: '#FBFFF4', garnish: 'chaas' },
  { slug: 'gulab-jamun', label: 'Gulab Jamun', palette: 'rose', archetype: 'dessert', kind: 'jamun', food: '#A55A25' },
  { slug: 'phirni', label: 'Kesar Phirni', palette: 'forest', archetype: 'dessert', kind: 'phirni' },
];

function renderSvg(dish) {
  const [c1, c2, light, deep] = palettes[dish.palette];
  const art = archetypes[dish.archetype]({
    ...dish,
    food: dish.food || c1,
    foodDark: dish.foodDark || c2,
    light: dish.light || light,
    dark: dish.char || deep,
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 480" role="img" aria-label="${esc(dish.label)} — stylised illustration">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light}"/><stop offset=".55" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
    <linearGradient id="food" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${dish.archetype === 'dessert' ? '#B96A2B' : c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
    <radialGradient id="glow" cx=".28" cy=".2" r=".85"><stop offset="0" stop-color="#fff" stop-opacity=".34"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <filter id="blur" x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="18"/></filter>
  </defs>
  <rect width="640" height="480" fill="url(#bg)"/>
  <rect width="640" height="480" fill="url(#glow)"/>
  <circle cx="560" cy="54" r="150" fill="#fff" opacity=".08"/>
  <circle cx="62" cy="420" r="120" fill="${deep}" opacity=".16"/>
  <g opacity=".9">${leaf(40, 70, -28, 0.72, deep, 0.55)}${leaf(60, 110, 24, 0.5, deep, 0.4)}${leaf(560, 420, 160, 0.66, deep, 0.5)}</g>
  <g fill="#fff" opacity=".22">${Array.from({ length: 12 }, (_, i) => `<circle cx="${60 + ((i * 97) % 540)}" cy="${40 + ((i * 61) % 400)}" r="${i % 3 === 0 ? 3 : 2}"/>`).join('')}</g>
  ${art}
  <rect x="18" y="18" width="604" height="444" rx="26" fill="none" stroke="#fff" stroke-opacity=".22" stroke-width="2"/>
</svg>
`;
}

for (const dish of DISHES) {
  fs.writeFileSync(path.join(outDir, `${dish.slug}.svg`), renderSvg(dish), 'utf8');
}
console.log(`Generated ${DISHES.length} dish illustrations in ${outDir}`);
