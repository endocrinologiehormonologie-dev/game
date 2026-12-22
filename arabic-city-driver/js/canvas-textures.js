'use strict';
// Textures drawn at load time: storefronts, shop signs, billboards, the taxi
// details and a few noise surfaces. Everything is 512x512 (one array layer).

const CanvasTex = (() => {
  const S = 512;

  function make(draw) {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d');
    draw(g);
    return c;
  }

  function noise(g, base, amount, rnd, cell) {
    g.fillStyle = base;
    g.fillRect(0, 0, S, S);
    cell = cell || 2;
    for (let y = 0; y < S; y += cell) {
      for (let x = 0; x < S; x += cell) {
        const v = (rnd() - 0.5) * amount;
        g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
        g.fillRect(x, y, cell, cell);
      }
    }
  }

  // Draw in a virtual w x h coordinate space stretched onto the square layer.
  function virtual(g, w, h, draw) {
    g.save();
    g.scale(S / w, S / h);
    draw();
    g.restore();
  }

  function text(g, str, x, y, size, color, opts) {
    opts = opts || {};
    g.font = `${opts.weight || 700} ${size}px ${opts.font || '"Arial Narrow", "Roboto Condensed", Arial, sans-serif'}`;
    g.textAlign = opts.align || 'center';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(str, x, y, opts.max);
  }

  // Three shopfronts, 12 m x 4.4 m.
  function storefront(rnd) {
    return make(g => virtual(g, 1200, 440, () => {
      g.fillStyle = '#b9a58a';
      g.fillRect(0, 0, 1200, 440);
      const frames = ['#1f6f6b', '#e9dcc0', '#7d2a24'];
      const names = [['CAFÉ PALMIER', 'مقهى النخيل'], ['SAHRA MARKET', 'سوق الصحراء'], ['ORAN OPTIC', 'بصريات وهران']];
      for (let s = 0; s < 3; s++) {
        const x = s * 400, col = frames[s];
        const ink = s === 1 ? '#3a2a18' : '#f3e7c9';
        g.fillStyle = col;
        g.fillRect(x + 8, 0, 384, 440);
        // Signboard. It stays above the awnings, and where world.js adds a
        // shop sign the sign covers it completely.
        g.fillStyle = 'rgba(0,0,0,.18)';
        g.fillRect(x + 24, 4, 352, 72);
        text(g, names[s][0], x + 200, 27, 32, ink, { max: 330 });
        text(g, names[s][1], x + 200, 58, 26, ink, { max: 330 });
        // display window and door
        const glass = (gx, gy, gw, gh) => {
          const grd = g.createLinearGradient(gx, gy, gx + gw * 0.4, gy + gh);
          grd.addColorStop(0, '#31404a');
          grd.addColorStop(0.45, '#172026');
          grd.addColorStop(1, '#0d1114');
          g.fillStyle = grd;
          g.fillRect(gx, gy, gw, gh);
        };
        glass(x + 26, 118, 230, 270);
        glass(x + 272, 118, 100, 322);
        // goods on shelves, warm ceiling light
        for (let shelf = 0; shelf < 3; shelf++) {
          const y = 210 + shelf * 62;
          g.fillStyle = 'rgba(150,120,90,.55)';
          g.fillRect(x + 34, y, 214, 4);
          for (let i = 0; i < 9; i++) {
            const h = 14 + rnd() * 28;
            g.fillStyle = `hsla(${rnd() * 360},35%,${28 + rnd() * 28}%,.75)`;
            g.fillRect(x + 38 + i * 23 + rnd() * 4, y - h, 14 + rnd() * 6, h);
          }
        }
        g.fillStyle = 'rgba(255,205,130,.55)';
        for (let i = 0; i < 3; i++) g.fillRect(x + 50 + i * 72, 132, 40, 8);
        // glare streaks
        g.fillStyle = 'rgba(190,215,235,.12)';
        g.beginPath();
        g.moveTo(x + 60, 118); g.lineTo(x + 130, 118); g.lineTo(x + 46, 388); g.lineTo(x + 26, 388); g.lineTo(x + 26, 230);
        g.fill();
        g.strokeStyle = 'rgba(0,0,0,.5)';
        g.lineWidth = 6;
        g.strokeRect(x + 26, 118, 230, 270);
        g.strokeRect(x + 272, 118, 100, 322);
        g.fillStyle = '#d6c49a';
        g.fillRect(x + 284, 270, 8, 46);
        g.fillStyle = '#6f6253';
        g.fillRect(x + 26, 392, 230, 48);
      }
    }));
  }

  // White office block with ribbon windows: 2 floors, 8 m x 7.2 m.
  function facadeModern(rnd) {
    return make(g => {
      noise(g, '#e8e4da', 0.07, rnd, 3);
      for (let f = 0; f < 2; f++) {
        const y = f * 256;
        const grd = g.createLinearGradient(0, y + 56, 0, y + 196);
        grd.addColorStop(0, '#3c4f60');
        grd.addColorStop(1, '#161d24');
        g.fillStyle = grd;
        g.fillRect(0, y + 56, S, 140);
        g.fillStyle = 'rgba(200,225,245,.10)';
        for (let i = 0; i < 4; i++) g.fillRect(i * 128 + 10 + rnd() * 30, y + 56, 30 + rnd() * 40, 140);
        g.fillStyle = '#b9bec2';
        for (let i = 0; i <= 4; i++) g.fillRect(i * 128 - 3, y + 56, 6, 140);
        g.fillStyle = 'rgba(0,0,0,.28)';
        g.fillRect(0, y + 196, S, 7);
        g.fillStyle = '#fbf8f0';
        g.fillRect(0, y + 44, S, 12);
      }
    });
  }

  function roofGravel(rnd) { return make(g => noise(g, '#8d867b', 0.45, rnd, 4)); }
  function sand(rnd) { return make(g => noise(g, '#cdb488', 0.2, rnd, 3)); }
  function stucco(rnd) { return make(g => noise(g, '#f1ede4', 0.09, rnd, 2)); }

  function roofTile(rnd) {
    return make(g => {
      g.fillStyle = '#8f4a30';
      g.fillRect(0, 0, S, S);
      for (let row = 0; row < 16; row++) {
        for (let col = 0; col < 16; col++) {
          const x = col * 32, y = row * 32;
          g.fillStyle = `hsl(${12 + rnd() * 10},${40 + rnd() * 10}%,${31 + rnd() * 12}%)`;
          g.fillRect(x + 2, y, 28, 30);
          g.fillStyle = 'rgba(255,220,180,.25)';
          g.fillRect(x + 9, y, 8, 30);
        }
        g.fillStyle = 'rgba(0,0,0,.35)';
        g.fillRect(0, row * 32 + 29, S, 3);
      }
    });
  }

  function awning() {
    return make(g => {
      for (let i = 0; i < 8; i++) {
        g.fillStyle = i % 2 ? '#8f8a80' : '#ffffff';
        g.fillRect(i * 64, 0, 64, S);
      }
    });
  }

  // 2 x 8 painted shop signs, each 256 x 64.
  function signs() {
    const list = [
      ['PHARMACY · صيدلية', '#0f7a4a', '#fff'], ['PIZZA ROMA', '#a8231c', '#ffe7a8'], ['BOOKS · مكتبة', '#17324f', '#f4ead2'],
      ['PHONE FIX', '#111', '#4fe3ff'], ['DONUTS', '#f2a7b8', '#5a1830'], ['BARBER · حلاق', '#f1ead8', '#1c2b5c'],
      ['BURGER 31', '#f2b51d', '#4a1c05'], ['LAUNDRY', '#2d86c9', '#fff'], ['ATELIER NOUR', '#efe7d6', '#2a2a2a'],
      ['HOTEL SAHRA', '#4b1d4f', '#ffd27a'], ['LIQUOR-FREE DELI', '#20443a', '#e8f7d8'], ['GYM · رياضة', '#1b1b1b', '#ff6a3d'],
      ['TRAVEL · سفر', '#c4572b', '#fff5e0'], ['BANK OF SAHRA', '#0d2b52', '#e7c66a'], ['FRESH JUICE · عصير', '#e8661f', '#fff'],
      ['AUTO PARTS', '#d8d3c8', '#b01f1f'],
    ];
    return make(g => list.forEach(([label, bg, fg], i) => {
      const x = (i % 2) * 256, y = Math.floor(i / 2) * 64;
      g.fillStyle = bg;
      g.fillRect(x, y, 256, 64);
      g.strokeStyle = fg;
      g.lineWidth = 3;
      g.strokeRect(x + 5, y + 5, 246, 54);
      text(g, label, x + 128, y + 34, 30, fg, { max: 232 });
    }));
  }

  // Four billboards, each 512 x 128.
  function billboards() {
    return make(g => {
      const panel = (i, c0, c1) => {
        const y = i * 128, grd = g.createLinearGradient(0, y, 512, y + 128);
        grd.addColorStop(0, c0);
        grd.addColorStop(1, c1);
        g.fillStyle = grd;
        g.fillRect(0, y, 512, 128);
        return y;
      };
      let y = panel(0, '#1a0b2e', '#c2367a');
      text(g, 'SAHRA FM 101.5', 256, y + 50, 58, '#ffe9a6', { max: 470 });
      text(g, 'إذاعة الصحراء — الإيقاع لا يتوقف', 256, y + 100, 28, '#fff', { max: 470 });
      y = panel(1, '#c81f25', '#ff7a2f');
      text(g, 'PALM COLA', 256, y + 56, 72, '#fff', { max: 470 });
      text(g, 'ICE COLD · منعش', 256, y + 106, 26, '#ffe8c9', { max: 470 });
      y = panel(2, '#e9dcb8', '#c99d55');
      text(g, 'DEGLET NOUR DATES', 256, y + 50, 54, '#4a2607', { max: 480 });
      text(g, 'تمور دقلة نور', 256, y + 100, 34, '#6b3a0c', { max: 470 });
      y = panel(3, '#f7c21a', '#f59a00');
      text(g, 'SAHRA TAXI', 256, y + 52, 68, '#111', { max: 470 });
      text(g, 'اتصل بنا · CALL ANY TIME', 256, y + 102, 28, '#222', { max: 470 });
    });
  }

  // Taxi decals. Regions (in texture pixels):
  //   roof sign  0..512 x 0..128
  //   checker    0..512 x 128..192
  //   plate      0..256 x 192..320
  //   grille     256..512 x 192..320
  //   dial/white 0..512 x 320..512
  function carDecals() {
    return make(g => {
      g.fillStyle = '#fff3c4';
      g.fillRect(0, 0, 512, 128);
      g.strokeStyle = '#d99a00';
      g.lineWidth = 10;
      g.strokeRect(5, 5, 502, 118);
      text(g, 'T A X I', 256, 68, 96, '#141414', { weight: 900, font: 'Arial, sans-serif', max: 470 });
      for (let i = 0; i < 16; i++) {
        for (let j = 0; j < 2; j++) {
          g.fillStyle = (i + j) % 2 ? '#111111' : '#f7b500';
          g.fillRect(i * 32, 128 + j * 32, 32, 32);
        }
      }
      g.fillStyle = '#f2f2ec';
      g.fillRect(0, 192, 256, 128);
      g.fillStyle = '#1f4f9a';
      g.fillRect(0, 192, 256, 30);
      text(g, 'SAHRA', 128, 208, 24, '#fff');
      text(g, '5SHR·901', 128, 272, 56, '#16181d', { max: 236 });
      g.fillStyle = '#0c0d0f';
      g.fillRect(256, 192, 256, 128);
      g.fillStyle = '#4d545c';
      for (let y = 204; y < 318; y += 18) g.fillRect(266, y, 236, 5);
      g.fillStyle = '#ffffff';
      g.fillRect(0, 320, 512, 192);
    });
  }

  return { storefront, facadeModern, roofGravel, sand, stucco, roofTile, awning, signs, billboards, carDecals };
})();
